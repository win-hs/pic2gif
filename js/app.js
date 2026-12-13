// pic2gif: photos in, GIF out. Everything stays in the browser.
import { t, setLang, detectLang, saveTheme } from './i18n.js';
import { readPhoto, sourceFor, sortBatch, isHeic } from './photos.js';
import { FULL, timeline, loopMs, outSize, drawEntry, makeGif } from './make.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const S = { photos: [], hold: 0.5, mode: 'loop', fade: false, fadeSec: 0.3, width: 720, fit: 'contain', crop: null, ratio: 'free' };

let tl = [];          // GIF frames, see make.js timeline()
let pos = 0;          // frame shown in the preview
let playing = true;
let timer = 0;
let cropEdit = false; // crop box on screen
let cur = 0;          // photo shown while cropping
let box = { ...FULL };
let result = null;    // finished GIF: { url, name, size }
let busy = false;

const stage = $('#stage'), frame = $('#frame'), pv = $('#pv'), pctx = pv.getContext('2d');
const spare = document.createElement('canvas');
const strip = $('#strip');

// ---------- toast ----------
let toastTimer = 0;
function toast(msg, ms = 4000) {
  const el = $('#toast');
  clearTimeout(toastTimer);
  el.textContent = msg;
  el.hidden = !msg;
  if (msg && ms) toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

// ---------- adding and removing photos ----------
async function addFiles(list) {
  const files = [...list];
  if (!files.length || busy) return;
  const batch = [], errors = [];
  for (const [i, f] of files.entries()) {
    toast(t('loading', { i: i + 1, n: files.length }), 0);
    try { batch.push(await readPhoto(f)); } catch (e) { errors.push(t(isHeic(f) ? 'err.heic' : 'err.read', { name: f.name })); }
  }
  sortBatch(batch);
  S.photos.push(...batch);
  toast(errors.join('\n'), 6000);
  changed({ strip: true });
}

function removePhoto(i) {
  S.photos[i].bmp.close();
  S.photos.splice(i, 1);
  if (cur >= S.photos.length) cur = 0;
  changed({ strip: true });
}

function movePhoto(from, to) {
  if (to > from) to--;
  if (to === from) return;
  const [p] = S.photos.splice(from, 1);
  S.photos.splice(to, 0, p);
  changed({ strip: true, restart: true });
}

// ---------- anything changed: rebuild timeline, preview, labels; drop an old GIF ----------
function changed({ strip: redoStrip = false, restart = false } = {}) {
  const has = S.photos.length > 0;
  $('#start').hidden = has;
  frame.hidden = !has;
  $('#bar').hidden = !has;
  $('#stripWrap').hidden = !has;
  if (!has && cropEdit) endCrop();
  const keep = tl[pos]?.a ?? 0;
  tl = has ? timeline(S.photos.length, S) : [];
  pos = restart ? 0 : Math.max(0, tl.findIndex((e) => e.a === keep && e.b == null));
  if (redoStrip) renderStrip();
  labels();
  dropResult();
  layout();
  schedule();
}

function labels() {
  $('#holdOut').textContent = t('sec', { n: S.hold.toFixed(1) });
  $('#fadeOut').textContent = t('sec', { n: S.fadeSec.toFixed(1) });
  $('#fadeSub').hidden = !S.fade;
  $('#total').textContent = S.photos.length ? t('total', { n: S.photos.length, s: (loopMs(tl) / 1000).toFixed(1) }) : '';
  if (S.photos.length) { const { W, H } = outSize(S.photos[0], S); $('#outSize').textContent = t('outSize', { w: W, h: H }); } else $('#outSize').textContent = '';
  $$('#modeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.v === S.mode));
  $$('#fitSeg button').forEach((b) => b.classList.toggle('on', b.dataset.v === S.fit));
  $$('#ratioSeg button').forEach((b) => b.classList.toggle('on', b.dataset.v === S.ratio));
  const pb = $('#playBtn');
  pb.classList.toggle('paused', !playing);
  pb.setAttribute('aria-label', t(playing ? 'pause' : 'play'));
  pb.title = t(playing ? 'pause' : 'play');
}

// ---------- preview ----------
// Fit the frame into the stage at the output's shape (or the photo's while cropping); canvas pixels no more than shown.
function layout() {
  if (!S.photos.length) return;
  const p = S.photos[cropEdit ? cur : 0];
  const out = outSize(S.photos[0], S);
  const ar = cropEdit ? p.ow / p.oh : out.W / out.H;
  const r = stage.getBoundingClientRect();
  const aw = Math.max(40, r.width - 32), ah = Math.max(40, r.height - 32);
  let w = aw, h = w / ar;
  if (h > ah) { h = ah; w = h * ar; }
  frame.style.width = `${w}px`;
  frame.style.height = `${h}px`;
  const cw = Math.max(1, Math.round(Math.min(cropEdit ? p.bmp.width : out.W, w * (devicePixelRatio || 1))));
  pv.width = cw;
  pv.height = Math.max(1, Math.round(cw / ar));
  draw();
  if (cropEdit) placeBox();
}

function draw() {
  if (!S.photos.length) return;
  if (cropEdit) {
    pctx.imageSmoothingQuality = 'high';
    pctx.drawImage(S.photos[cur].bmp, 0, 0, pv.width, pv.height);
    $('#count').textContent = `${cur + 1} / ${S.photos.length}`;
    markThumb(cur);
    return;
  }
  const e = tl[pos];
  drawEntry(pctx, spare, e, S.photos, S, pv.width, pv.height);
  $('#count').textContent = `${e.a + 1} / ${S.photos.length}`;
  markThumb(e.a);
}

function markThumb(i) { [...strip.querySelectorAll('.th')].forEach((el, k) => el.classList.toggle('on', k === i)); }

function schedule() {
  clearTimeout(timer);
  if (playing && !cropEdit && tl.length > 1) timer = setTimeout(step, tl[pos].ms);
}

function step() {
  if (pos + 1 < tl.length) pos++;
  else if (S.mode === 'once') { setPlaying(false); return; }
  else pos = 0;
  draw();
  schedule();
}

function setPlaying(on) {
  playing = on;
  if (on && S.mode === 'once' && pos === tl.length - 1) { pos = 0; draw(); }
  labels();
  schedule();
}

function jumpTo(i) {
  if (cropEdit) { cur = i; layout(); return; }
  pos = Math.max(0, tl.findIndex((e) => e.a === i && e.b == null));
  draw();
  schedule();
}

// ---------- frame strip ----------
let dragFrom = -1;
function renderStrip() {
  const tiles = S.photos.map((p, i) => {
    const el = document.createElement('div');
    el.className = 'th';
    el.draggable = true;
    el.tabIndex = 0;
    el.title = p.name;
    const num = document.createElement('span');
    num.className = 'num';
    num.textContent = i + 1;
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'x';
    x.setAttribute('aria-label', `${t('remove')} ${p.name}`);
    x.title = t('remove');
    x.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    x.addEventListener('click', (ev) => { ev.stopPropagation(); removePhoto(i); });
    el.append(p.thumb, num, x);
    el.addEventListener('click', () => jumpTo(i));
    el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); jumpTo(i); } });
    el.addEventListener('dragstart', (ev) => {
      dragFrom = i;
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', String(i));
      el.classList.add('dragging');
    });
    el.addEventListener('dragend', () => { dragFrom = -1; clearMarks(); el.classList.remove('dragging'); });
    el.addEventListener('dragover', (ev) => {
      if (dragFrom < 0) return;
      ev.preventDefault();
      const r = el.getBoundingClientRect();
      const after = ev.clientX > r.left + r.width / 2;
      clearMarks();
      el.classList.add(after ? 'after' : 'before');
    });
    el.addEventListener('drop', (ev) => {
      if (dragFrom < 0) return;
      ev.preventDefault();
      ev.stopPropagation();
      const after = el.classList.contains('after');
      const from = dragFrom;
      dragFrom = -1;
      clearMarks();
      movePhoto(from, i + (after ? 1 : 0));
    });
    return el;
  });
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'add-tile';
  add.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  add.append(t('add'));
  add.addEventListener('click', () => $('#fileInput').click());
  strip.replaceChildren(...tiles, add);
}

function clearMarks() { strip.querySelectorAll('.before, .after').forEach((el) => el.classList.remove('before', 'after')); }

// ---------- crop ----------
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const MIN = 0.03;

// The chosen ratio in box units (fractions of the photo's width and height).
function ratioN() {
  if (S.ratio === 'free') return 0;
  const [a, b] = S.ratio.split(':').map(Number);
  const p = S.photos[cur];
  return (a / b) * (p.oh / p.ow);
}

function fitRatio() {
  const r = ratioN();
  if (!r) return;
  let { x, y, w, h } = box;
  if (w / h > r) { const nw = h * r; x += (w - nw) / 2; w = nw; } else { const nh = w / r; y += (h - nh) / 2; h = nh; }
  box = { x, y, w, h };
}

function storeCrop() {
  S.crop = box.w > 0.999 && box.h > 0.999 ? null : { ...box };
  labels();
  dropResult();
}

function placeBox() {
  for (const el of [$('#cbox'), $('#hbox')]) {
    el.style.left = `${box.x * 100}%`;
    el.style.top = `${box.y * 100}%`;
    el.style.width = `${box.w * 100}%`;
    el.style.height = `${box.h * 100}%`;
  }
}

// Box from a fixed corner a to the pointer p, kept to the ratio and inside the photo.
function fromCorners(a, p) {
  const r = ratioN();
  const sx = p.x >= a.x ? 1 : -1, sy = p.y >= a.y ? 1 : -1;
  const maxW = sx > 0 ? 1 - a.x : a.x, maxH = sy > 0 ? 1 - a.y : a.y;
  let w = Math.abs(p.x - a.x), h = Math.abs(p.y - a.y);
  if (r) { if (w / Math.max(h, 1e-6) > r) w = h * r; else h = w / r; }
  if (w > maxW) { w = maxW; if (r) h = w / r; }
  if (h > maxH) { h = maxH; if (r) w = h * r; }
  return { x: sx > 0 ? a.x : a.x - w, y: sy > 0 ? a.y : a.y - h, w, h };
}

function startCrop() {
  cropEdit = true;
  cur = tl[pos]?.a ?? 0;
  box = S.crop ? { ...S.crop } : { ...FULL };
  $('#overlay').hidden = false;
  $('#barPlay').hidden = true;
  $('#barCrop').hidden = false;
  clearTimeout(timer);
  layout();
}

function endCrop() {
  cropEdit = false;
  $('#overlay').hidden = true;
  $('#barPlay').hidden = false;
  $('#barCrop').hidden = true;
  changed();
}

$('#overlay').addEventListener('pointerdown', (ev) => {
  if (ev.button !== 0) return;
  const ov = ev.currentTarget;
  const r = frame.getBoundingClientRect();
  const P = (e) => ({ x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) });
  const p0 = P(ev), b0 = { ...box };
  const h = ev.target.dataset.h;
  const whole = b0.w > 0.999 && b0.h > 0.999; // nothing to move yet: a drag draws a new box
  const mode = h ? 'resize' : ev.target.closest('#hbox') && !whole ? 'move' : 'draw';
  const anchor = mode === 'resize'
    ? { x: h.includes('w') ? b0.x + b0.w : b0.x, y: h.includes('n') ? b0.y + b0.h : b0.y }
    : p0;
  ov.setPointerCapture(ev.pointerId);
  const move = (e) => {
    const p = P(e);
    if (mode === 'move') box = { ...b0, x: clamp(b0.x + p.x - p0.x, 0, 1 - b0.w), y: clamp(b0.y + p.y - p0.y, 0, 1 - b0.h) };
    else box = fromCorners(anchor, p);
    placeBox();
  };
  const up = () => {
    ov.removeEventListener('pointermove', move);
    ov.removeEventListener('pointerup', up);
    ov.removeEventListener('pointercancel', up);
    if (box.w < MIN || box.h < MIN) box = b0; // a click, not a drag
    placeBox();
    storeCrop();
  };
  ov.addEventListener('pointermove', move);
  ov.addEventListener('pointerup', up);
  ov.addEventListener('pointercancel', up);
});

$('#cropBtn').addEventListener('click', startCrop);
$('#cropDone').addEventListener('click', endCrop);
$('#cropClear').addEventListener('click', () => { box = { ...FULL }; fitRatio(); placeBox(); storeCrop(); });
$$('#ratioSeg button').forEach((b) => b.addEventListener('click', () => {
  S.ratio = b.dataset.v;
  fitRatio();
  placeBox();
  storeCrop();
}));

// ---------- making the GIF ----------
function dropResult() {
  if (!result) return;
  URL.revokeObjectURL(result.url);
  result = null;
  $('#dlBtn').hidden = true;
  $('#status').textContent = '';
}

function sizeText(n) { return n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`; }

async function make() {
  if (busy) return;
  if (cropEdit) endCrop();
  if (S.photos.length < 2) { toast(t('err.need2')); return; }
  busy = true;
  document.body.classList.add('busy');
  $('#settings').disabled = true;
  $('#makeBtn').disabled = true;
  dropResult();
  const s = { ...S, crop: S.crop && { ...S.crop } };
  const { W, H } = outSize(S.photos[0], s);
  try {
    const blob = await makeGif({
      photos: S.photos, tl, s, W, H,
      sourceOf: (p) => sourceFor(p, s.crop || FULL, W),
      onProgress: (i, n) => { $('#status').textContent = t('making', { i, n }); },
    });
    const base = S.photos[0].name.replace(/\.[^.]+$/, '') || 'pic2gif';
    result = { url: URL.createObjectURL(blob), name: `${base}.gif`, size: blob.size };
    const a = $('#dlBtn');
    a.href = result.url;
    a.download = result.name;
    $('#dlText').textContent = t('download', { size: sizeText(blob.size) });
    a.hidden = false;
    $('#status').textContent = `${W} × ${H}`;
  } catch (err) {
    $('#status').textContent = '';
    toast(t('err.make', { msg: err.message || err }), 8000);
  } finally {
    busy = false;
    document.body.classList.remove('busy');
    $('#settings').disabled = false;
    $('#makeBtn').disabled = false;
  }
}

// ---------- settings ----------
$('#hold').addEventListener('input', (e) => { S.hold = Number(e.target.value); changed(); });
$('#fade').addEventListener('change', (e) => { S.fade = e.target.checked; changed(); });
$('#fadeSec').addEventListener('input', (e) => { S.fadeSec = Number(e.target.value); changed(); });
$('#width').addEventListener('change', (e) => { S.width = Number(e.target.value); changed(); });
$$('#modeSeg button').forEach((b) => b.addEventListener('click', () => { S.mode = b.dataset.v; playing = true; changed({ restart: true }); }));
$$('#fitSeg button').forEach((b) => b.addEventListener('click', () => { S.fit = b.dataset.v; changed(); }));
$('#playBtn').addEventListener('click', () => setPlaying(!playing));
$('#makeBtn').addEventListener('click', make);

// ---------- opening files: click, keyboard, drop anywhere ----------
const fileInput = $('#fileInput');
fileInput.addEventListener('change', () => { addFiles(fileInput.files); fileInput.value = ''; });
$('#dropBox').addEventListener('click', () => fileInput.click());
$('#dropBox').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
document.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); if (!busy) stage.classList.add('over'); });
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) stage.classList.remove('over'); });
document.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  stage.classList.remove('over');
  addFiles(e.dataTransfer.files);
});

// ---------- header ----------
$$('[data-lang]').forEach((b) => b.addEventListener('click', () => {
  setLang(b.dataset.lang);
  labels();
  if (S.photos.length) renderStrip();
  markThumb(cropEdit ? cur : tl[pos]?.a ?? 0);
  if (result) $('#dlText').textContent = t('download', { size: sizeText(result.size) });
}));
$('#themeBtn').addEventListener('click', () => {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.theme = dark ? 'light' : 'dark';
  saveTheme(root.dataset.theme);
});

new ResizeObserver(() => layout()).observe(stage);
setLang(detectLang());
labels();
