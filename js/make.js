// Frame order, drawing and GIF encoding. The preview and the GIF share the same
// timeline and the same drawing, so the preview plays exactly like the file.
import { GIFEncoder, quantize, nearestColorIndex } from 'https://cdn.jsdelivr.net/npm/gifenc@1.0.3/dist/gifenc.esm.js';

export const FULL = { x: 0, y: 0, w: 1, h: 1 };

// GIF delays are stored in 1/100 s, so round the same way the file will.
const ms10 = (ms) => Math.max(20, Math.round(ms / 10) * 10);

// One entry per GIF frame: photo a, or a fade from a to b at mix t.
export function timeline(n, s) {
  const order = [...Array(n).keys()];
  if (s.mode === 'pong') for (let i = n - 2; i >= 1; i--) order.push(i);
  const hold = ms10(s.hold * 1000);
  const steps = Math.max(1, Math.round(s.fadeSec * 10)); // about 10 fade frames a second
  const step = ms10((s.fadeSec * 1000) / steps);
  const out = [];
  order.forEach((a, i) => {
    out.push({ a, b: null, t: 0, ms: hold });
    const last = i === order.length - 1;
    if (!s.fade || n < 2 || (last && s.mode === 'once')) return;
    const b = order[(i + 1) % order.length];
    for (let k = 1; k <= steps; k++) out.push({ a, b, t: k / (steps + 1), ms: step });
  });
  return out;
}

export const loopMs = (tl) => tl.reduce((sum, e) => sum + e.ms, 0);

// Output size: the chosen width, height from the crop on the first photo.
export function outSize(p, s) {
  const c = s.crop || FULL;
  const cw = c.w * p.ow, ch = c.h * p.oh;
  const W = s.width ? s.width : Math.round(cw);
  return { W, H: Math.max(1, Math.round((W * ch) / cw)) };
}

// One photo, cropped, fitted into W×H on black.
export function drawPhoto(ctx, src, s, W, H) {
  const c = s.crop || FULL;
  const sw = c.w * src.width, sh = c.h * src.height;
  const k = s.fit === 'cover' ? Math.max(W / sw, H / sh) : Math.min(W / sw, H / sh);
  const dw = sw * k, dh = sh * k;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, c.x * src.width, c.y * src.height, sw, sh, (W - dw) / 2, (H - dh) / 2, dw, dh);
}

// One timeline entry; a fade draws photo b on a spare canvas and lays it over a.
export function drawEntry(ctx, spare, e, photos, s, W, H) {
  drawPhoto(ctx, photos[e.a].bmp, s, W, H);
  if (e.b == null) return;
  if (spare.width !== W || spare.height !== H) { spare.width = W; spare.height = H; }
  drawPhoto(spare.getContext('2d'), photos[e.b].bmp, s, W, H);
  ctx.globalAlpha = e.t;
  ctx.drawImage(spare, 0, 0);
  ctx.globalAlpha = 1;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

// Floyd–Steinberg: map each pixel to the palette and pass the leftover colour on to its
// neighbours, so smooth gradients (sky, blurred leaves) don't turn into bands.
// Nearest-colour answers are cached by 7-bit RGB and shared across frames.
function dither(d, W, H, palette, cache) {
  const out = new Uint8Array(W * H);
  let e0 = new Float32Array((W + 2) * 3), e1 = new Float32Array((W + 2) * 3);
  const px = [0, 0, 0];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x, q = i * 4, k = (x + 1) * 3;
      const r = Math.min(255, Math.max(0, d[q] + e0[k]));
      const g = Math.min(255, Math.max(0, d[q + 1] + e0[k + 1]));
      const b = Math.min(255, Math.max(0, d[q + 2] + e0[k + 2]));
      const key = ((r >> 1) << 14) | ((g >> 1) << 7) | (b >> 1);
      let p = cache[key];
      if (p < 0) { px[0] = r; px[1] = g; px[2] = b; p = nearestColorIndex(palette, px); cache[key] = p; }
      out[i] = p;
      const c = palette[p], er = r - c[0], eg = g - c[1], eb = b - c[2];
      e0[k + 3] += er * 0.4375; e0[k + 4] += eg * 0.4375; e0[k + 5] += eb * 0.4375;
      e1[k - 3] += er * 0.1875; e1[k - 2] += eg * 0.1875; e1[k - 1] += eb * 0.1875;
      e1[k] += er * 0.3125; e1[k + 1] += eg * 0.3125; e1[k + 2] += eb * 0.3125;
      e1[k + 3] += er * 0.0625; e1[k + 4] += eg * 0.0625; e1[k + 5] += eb * 0.0625;
    }
    [e0, e1] = [e1, e0];
    e1.fill(0);
  }
  return out;
}

// Render each photo once, build one 256-colour palette from all of them
// (same scene, so no colour flicker between frames), then write the frames.
export async function makeGif({ photos, tl, s, W, H, sourceOf, onProgress }) {
  const used = [...new Set(tl.map((e) => e.a))];
  const total = used.length + tl.length;
  let done = 0;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = new Map();
  for (const i of used) {
    const src = await sourceOf(photos[i]);
    drawPhoto(ctx, src, s, W, H);
    if (src !== photos[i].bmp) src.close();
    rgba.set(i, ctx.getImageData(0, 0, W, H).data);
    onProgress(++done, total);
    await tick();
  }

  const px = W * H;
  const stride = Math.max(1, Math.round((px * used.length) / 500000));
  const sample = new Uint8ClampedArray(Math.ceil(px / stride) * used.length * 4);
  let o = 0;
  for (const d of rgba.values()) {
    for (let p = 0; p < px; p += stride) { const q = p * 4; sample[o++] = d[q]; sample[o++] = d[q + 1]; sample[o++] = d[q + 2]; sample[o++] = 255; }
  }
  const palette = quantize(sample.subarray(0, o), 256);

  const gif = GIFEncoder();
  const indexed = new Map();
  const cache = new Int16Array(1 << 21).fill(-1);
  const mix = new Uint8ClampedArray(px * 4);
  for (let f = 0; f < tl.length; f++) {
    const e = tl[f];
    const key = e.b == null ? `${e.a}` : `${e.a}>${e.b}@${e.t}`;
    let idx = indexed.get(key);
    if (!idx) {
      let d = rgba.get(e.a);
      if (e.b != null) {
        const a = d, b = rgba.get(e.b), t = e.t, u = 1 - t;
        for (let q = 0; q < a.length; q++) mix[q] = a[q] * u + b[q] * t;
        d = mix;
      }
      idx = dither(d, W, H, palette, cache);
      indexed.set(key, idx);
    }
    gif.writeFrame(idx, W, H, f === 0 ? { palette, delay: e.ms, repeat: s.mode === 'once' ? -1 : 0 } : { delay: e.ms });
    onProgress(++done, total);
    await tick();
  }
  gif.finish();
  return new Blob([gif.bytes()], { type: 'image/gif' });
}
