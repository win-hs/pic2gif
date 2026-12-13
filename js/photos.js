// Reading photos: decode, shooting time from EXIF, thumbnail.

const MAX = 2560; // longest side kept in memory; the full photo is decoded again only when the GIF needs it

export async function readPhoto(file) {
  const time = await exifTime(file).catch(() => null);
  const full = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const ow = full.width, oh = full.height;
  const k = Math.min(1, MAX / Math.max(ow, oh));
  let bmp = full;
  if (k < 1) {
    bmp = await createImageBitmap(full, { resizeWidth: Math.round(ow * k), resizeHeight: Math.round(oh * k), resizeQuality: 'high' });
    full.close();
  }
  const th = document.createElement('canvas');
  th.height = 128;
  th.width = Math.min(228, Math.max(48, Math.round(128 * ow / oh)));
  const c = th.getContext('2d');
  c.imageSmoothingQuality = 'high';
  const s = Math.max(th.width / ow, th.height / oh); // fill the tile, centred
  c.drawImage(bmp, (th.width - ow * s) / 2, (th.height - oh * s) / 2, ow * s, oh * s);
  return { file, name: file.name, time, bmp, ow, oh, thumb: th };
}

// The photo at the resolution the GIF needs: the kept copy when it is sharp enough, otherwise the original.
export async function sourceFor(p, crop, outW) {
  if (p.bmp.width >= p.ow || crop.w * p.bmp.width >= outW) return p.bmp;
  return createImageBitmap(p.file, { imageOrientation: 'from-image' });
}

// Shooting time first (photos without one go last), then file name with numbers in order.
export function sortBatch(list) {
  const key = (p) => p.time || '~';
  list.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0)
    || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

export function isHeic(file) { return /\.(heic|heif)$/i.test(file.name) || /hei[cf]/i.test(file.type); }

// DateTimeOriginal ("YYYY:MM:DD HH:MM:SS", sorts as text), falling back to DateTime.
async function exifTime(file) {
  const v = new DataView(await file.slice(0, 131072).arrayBuffer());
  if (v.byteLength < 4 || v.getUint16(0) !== 0xFFD8) return null;
  let o = 2;
  while (o + 10 < v.byteLength) {
    const marker = v.getUint16(o), len = v.getUint16(o + 2);
    if (marker === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) return tiffTime(v, o + 10);
    if ((marker & 0xFF00) !== 0xFF00 || marker === 0xFFDA) return null;
    o += 2 + len;
  }
  return null;
}

function tiffTime(v, t) {
  const le = v.getUint16(t) === 0x4949;
  const u16 = (p) => v.getUint16(t + p, le);
  const u32 = (p) => v.getUint32(t + p, le);
  const find = (ifd, tag) => {
    const n = u16(ifd);
    for (let i = 0; i < n; i++) { const e = ifd + 2 + i * 12; if (u16(e) === tag) return e; }
    return -1;
  };
  const str = (e) => {
    const n = u32(e + 4), off = n > 4 ? u32(e + 8) : e + 8;
    let s = '';
    for (let i = 0; i < n; i++) { const ch = v.getUint8(t + off + i); if (!ch) break; s += String.fromCharCode(ch); }
    return /^\d{4}:\d\d:\d\d \d\d:\d\d:\d\d/.test(s) ? s : null;
  };
  const ifd0 = u32(4);
  const exif = find(ifd0, 0x8769);
  if (exif >= 0) {
    const e = find(u32(exif + 8), 0x9003);
    if (e >= 0) { const s = str(e); if (s) return s; }
  }
  const e = find(ifd0, 0x0132);
  return e >= 0 ? str(e) : null;
}
