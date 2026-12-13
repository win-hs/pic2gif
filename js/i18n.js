// UI strings (繁中 / English) and helpers to apply them.

const STR = {
  zh: {
    'home': '返回 Field-Box 首頁',
    'lang': '語言',
    'theme': '切換深色模式',
    'drop.title': '把照片拖進來',
    'drop.sub': '或按這裡選擇照片（JPG、PNG、WebP）',
    'notice': '照片只會在您的瀏覽器處理，不會上傳',
    'play': '播放',
    'pause': '暫停',
    'crop': '裁切範圍',
    'crop.ratio': '比例',
    'ratio.free': '自由',
    'crop.clear': '清除裁切',
    'crop.done': '完成',
    'hold': '每張停留',
    'sec': '{n} 秒',
    'total': '{n} 張，一輪 {s} 秒',
    'mode': '播放方式',
    'mode.loop': '一直重複',
    'mode.once': '播一次',
    'mode.pong': '來回',
    'fade': '淡入淡出過場',
    'fadeSec': '過場時間',
    'fade.note': '檔案會變大',
    'width': '寬度',
    'width.orig': '原尺寸',
    'outSize': '輸出 {w} × {h}',
    'fit': '照片大小不一時',
    'fit.contain': '留黑邊',
    'fit.cover': '裁切填滿',
    'make': '製作 GIF',
    'making': '製作中… {i} / {n}',
    'download': '下載 GIF（{size}）',
    'add': '加入照片',
    'reorder': '拖曳調整順序',
    'remove': '移除',
    'loading': '讀取中… {i} / {n}',
    'err.heic': '{name}：HEIC 不支援，請先轉成 JPG',
    'err.read': '{name} 無法讀取',
    'err.need2': '至少要 2 張照片',
    'err.make': '製作失敗：{msg}',
  },
  en: {
    'home': 'Back to Field-Box',
    'lang': 'Language',
    'theme': 'Toggle dark mode',
    'drop.title': 'Drop photos here',
    'drop.sub': 'or click to choose photos (JPG, PNG, WebP)',
    'notice': 'Photos stay in your browser and are never uploaded',
    'play': 'Play',
    'pause': 'Pause',
    'crop': 'Crop',
    'crop.ratio': 'Ratio',
    'ratio.free': 'Free',
    'crop.clear': 'Clear crop',
    'crop.done': 'Done',
    'hold': 'Time per photo',
    'sec': '{n} s',
    'total': '{n} photos, {s} s per loop',
    'mode': 'Playback',
    'mode.loop': 'Loop',
    'mode.once': 'Once',
    'mode.pong': 'Back and forth',
    'fade': 'Fade between photos',
    'fadeSec': 'Fade length',
    'fade.note': 'Makes the file bigger',
    'width': 'Width',
    'width.orig': 'Original',
    'outSize': 'Output {w} × {h}',
    'fit': 'When photo sizes differ',
    'fit.contain': 'Black bars',
    'fit.cover': 'Crop to fill',
    'make': 'Make GIF',
    'making': 'Making… {i} / {n}',
    'download': 'Download GIF ({size})',
    'add': 'Add photos',
    'reorder': 'Drag to reorder',
    'remove': 'Remove',
    'loading': 'Loading… {i} / {n}',
    'err.heic': "{name}: HEIC isn't supported. Convert it to JPG first.",
    'err.read': "Couldn't read {name}",
    'err.need2': 'Add at least 2 photos',
    'err.make': "Couldn't make the GIF: {msg}",
  },
};

let lang = 'zh';

function store(key, val) {
  try { if (val === undefined) return localStorage.getItem(key); localStorage.setItem(key, val); } catch (e) { /* private mode */ }
  return null;
}

export function detectLang() { return store('pic2gif-lang') === 'en' ? 'en' : 'zh'; }

export function setLang(l) {
  lang = l === 'en' ? 'en' : 'zh';
  store('pic2gif-lang', lang);
  document.documentElement.lang = lang === 'zh' ? 'zh-Hant' : 'en';
  document.querySelectorAll('[data-lang]').forEach((b) => b.classList.toggle('on', b.dataset.lang === lang));
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-label]').forEach((el) => {
    const s = t(el.dataset.i18nLabel);
    el.setAttribute('aria-label', s);
    el.title = s;
  });
}

export function t(key, vars = {}) {
  const s = STR[lang][key] ?? STR.zh[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
}

export function saveTheme(th) { store('pic2gif-theme', th); }
