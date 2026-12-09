import { $, $$, h, download, pickFiles, debounce, fmtBytes } from './core/util.js';
import { t, setLang, getLang, translateDom } from './core/i18n.js';
import { initTheme, toggleTheme, getTheme } from './core/theme.js';
import { state, on, getTab, setStatus, emit } from './core/store.js';
import { openPdfFile, openPdfBytes, persistTab } from './pdf/session.js';
import * as db from './core/db.js';
import { toast, toastOk, toastErr, toastWarn } from './ui/toast.js';
import { openModal, confirmDialog } from './ui/dialog.js';

const NAV = [
  { group: 'nav.group.workspace' },
  { id: 'home', icon: 'home' },
  { id: 'reader', icon: 'book' },
  { id: 'creator', icon: 'pen' },
  { id: 'designer', icon: 'layout' },
  { id: 'editor', icon: 'edit' },
  { id: 'ink', icon: 'draw' },
  { id: 'pages', icon: 'pages' },
  { group: 'nav.group.tools' },
  { id: 'ocr', icon: 'scan' },
  { id: 'convert', icon: 'swap' },
  { id: 'compress', icon: 'compress' },
  { id: 'analysis', icon: 'chart' },
  { id: 'chat', icon: 'spark' },
  { id: 'text', icon: 'type' },
  { id: 'tables', icon: 'table' },
  { id: 'images', icon: 'image' },
  { id: 'annotate', icon: 'comment' },
  { id: 'forms', icon: 'form' },
  { id: 'security', icon: 'shield' },
  { id: 'print', icon: 'print' },
  { group: 'nav.group.manage' },
  { id: 'files', icon: 'folder' },
  { id: 'settings', icon: 'gear' },
];

const ICONS = {
  home: '<path d="M4 11.5 12 5l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
  book: '<path d="M5 4h6a3 3 0 0 1 3 3v13a2.5 2.5 0 0 0-2.5-2.5H5Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M19 4h-5a3 3 0 0 0-3 3v13a2.5 2.5 0 0 1 2.5-2.5H19Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
  pen: '<path d="M4 20l4-1 10-10-3-3L5 16Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M14 5l3 3" stroke="currentColor" stroke-width="1.6"/>',
  layout: '<rect x="3.5" y="4" width="17" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3.5 9h17M9 9v11" stroke="currentColor" stroke-width="1.6"/>',
  edit: '<path d="M4 17V7a2 2 0 0 1 2-2h8l4 4v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 12h6M8 15h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  pages: '<rect x="3" y="5" width="8" height="14" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="13" y="5" width="8" height="14" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  scan: '<path d="M4 8V5h3M20 8V5h-3M4 16v3h3M20 16v3h-3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M7 12h10" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  swap: '<path d="M4 8h13l-3-3M20 16H7l3 3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  compress: '<path d="M12 3v6M9 6l3 3 3-3M12 21v-6M9 18l3-3 3 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  chart: '<path d="M4 20V6M4 20h16" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M8 20v-6M12 20V9M16 20v-4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
  type: '<path d="M5 6h14M12 6v13" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  table: '<rect x="3.5" y="4.5" width="17" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3.5 10h17M3.5 15h17M10 4.5v15M15 4.5v15" stroke="currentColor" stroke-width="1.4"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="9" cy="10" r="1.6" fill="currentColor"/><path d="M4 17l5-4 4 3 3-2 4 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
  comment: '<path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-5 4Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
  form: '<rect x="4" y="3.5" width="16" height="17" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 9h8M8 13h5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><rect x="14" y="12.5" width="3" height="3" rx=".5" fill="none" stroke="currentColor" stroke-width="1.3"/>',
  shield: '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
  print: '<path d="M7 8V3.5h10V8" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="4" y="8" width="16" height="8" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M7 14h10v6.5H7z" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  folder: '<path d="M3.5 7a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
  draw: '<path d="M4 20l1-4L15 6l3 3L8 19Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M13 5l3 3" stroke="currentColor" stroke-width="1.6"/>',
  gear: '<circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 3v2.2M12 18.8V21M4.2 7.8l1.9 1.1M17.9 15.1l1.9 1.1M4.2 16.2l1.9-1.1M17.9 8.9l1.9-1.1" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
};
const icon = (name) => `<svg viewBox="0 0 24 24" width="18" height="18">${ICONS[name] || ICONS.home}</svg>`;

/* ---------- views (lazy) ---------- */
const VIEW_LOADERS = {
  home: () => import('./views/home.js'),
  reader: () => import('./views/reader.js'),
  pages: () => import('./views/pages.js'),
  files: () => import('./views/files.js'),
  settings: () => import('./views/settings.js'),
  creator: () => import('./views/creator.js'),
  ocr: () => import('./views/ocr.js'),
  convert: () => import('./views/convert.js'),
  compress: () => import('./views/compress.js'),
  annotate: () => import('./views/annotate.js'),
  forms: () => import('./views/forms.js'),
  designer: () => import('./views/designer.js'),
  analysis: () => import('./views/analysis.js'),
  images: () => import('./views/images.js'),
  text: () => import('./views/text.js'),
  tables: () => import('./views/tables.js'),
  editor: () => import('./views/editor.js'),
  ink: () => import('./views/ink.js'),
  security: () => import('./views/security.js'),
  print: () => import('./views/print.js'),
};

let currentView = null;
let currentCleanup = null;

function buildNav() {
  const nav = $('#navList');
  nav.innerHTML = '';
  for (const item of NAV) {
    if (item.group) { nav.append(h('div', { class: 'nav-group-label', text: t(item.group) })); continue; }
    const btn = h('button', {
      class: 'nav-item', dataset: { route: item.id },
      onclick: () => { location.hash = '#/' + item.id; closeSidebar(); },
      html: `${icon(item.icon)}<span>${t('nav.' + item.id)}</span>`,
    });
    nav.append(btn);
  }
  highlightNav();
}
function highlightNav() {
  const route = currentRoute();
  $$('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.route === route));
}
function currentRoute() {
  const raw = (location.hash || '#/home').replace(/^#\/?/, '');
  return (raw.split('?')[0] || 'home');
}

async function renderRoute() {
  const route = currentRoute();
  state.view = route;
  highlightNav();
  const root = $('#viewRoot');
  try { currentCleanup?.(); } catch {}
  currentCleanup = null;
  root.innerHTML = '';
  root.scrollTop = 0;
  const loader = VIEW_LOADERS[route];
  if (!loader) {
    const { mountPlaceholder } = await import('./views/placeholder.js');
    currentCleanup = mountPlaceholder(root, route);
    return;
  }
  const mod = await loader();
  currentView = mod;
  currentCleanup = await mod.mount(root, { navigate: (r) => (location.hash = '#/' + r), openFiles, refreshStatus });
}

/* ---------- file opening ---------- */
export async function openFiles(files, { goReader = true } = {}) {
  const list = Array.from(files || []);
  if (!list.length) return;
  for (const file of list) {
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
      try {
        const tab = await openPdfFile(file);
        toastOk(`تم فتح ${file.name} (${tab.numPages} صفحة)`);
      } catch (e) {
        console.error(e);
        if (String(e?.name) === 'PasswordException') toastErr('الملف محمي بكلمة مرور. افتحه من قسم الأمان بعد إدخال كلمة المرور.');
        else toastErr(`تعذر فتح ${file.name}: ${e?.message || e}`);
      }
    } else {
      toastWarn(`${file.name}: النوع غير مدعوم في هذا القسم بعد`);
    }
  }
  if (goReader && state.tabs.length) location.hash = '#/reader';
  refreshStatus();
  emit('tabs');
}

async function openViaPicker(opts) {
  const files = await pickFiles(opts);
  if (files.length) await openFiles(files);
}

/* ---------- topbar / status ---------- */
export function refreshStatus() {
  const tab = getTab();
  const stPage = $('#stPage'), stSize = $('#stSize'), stZoom = $('#stZoom'), stSave = $('#stSave');
  const tab2 = getTab();
  if (tab2) {
    stPage.textContent = `${t('common.page')} ${tab2.currentPage} ${t('common.of')} ${tab2.numPages}`;
    stSize.textContent = fmtBytes(tab2.size);
    stZoom.textContent = Math.round((tab2.scale || 1) * 100) + '%';
    stSave.textContent = tab2.dirty ? t('status.unsaved') : t('status.saved');
    stSave.className = 'status-chip ' + (tab2.dirty ? 'warn' : 'good');
    $('#docTitle').value = tab2.name || 'document';
    $('#docSub').textContent = tab2.fileName && tab2.fileName !== tab2.name ? tab2.fileName : '';
  } else {
    stPage.textContent = '—'; stSize.textContent = '—';
    stZoom.textContent = '100%';
    stSave.textContent = t('status.saved'); stSave.className = 'status-chip muted';
    $('#docTitle').value = 'بدون عنوان'; $('#docSub').textContent = '';
  }
  const undoBtn = $('#btnUndo'), redoBtn = $('#btnRedo');
  if (undoBtn) undoBtn.disabled = !(tab2?.history?.canUndo);
  if (redoBtn) redoBtn.disabled = !(tab2?.history?.canRedo);
}

async function saveActive() {
  const tab = getTab();
  if (!tab) return toastWarn('لا يوجد مستند مفتوح');
  setStatus({ save: 'saving' });
  try {
    const id = await persistTab(tab);
    toastOk('تم الحفظ في المكتبة المحلية');
    refreshStatus();
    return id;
  } catch (e) { toastErr('تعذر الحفظ: ' + (e?.message || e)); }
}

function printActive() {
  const tab = getTab();
  if (!tab) return toastWarn('لا يوجد مستند مفتوح');
  const blob = new Blob([tab.bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const w = window.open(url, '_blank');
  if (!w) { toastErr('المتصفح منع نافذة الطباعة'); return; }
  setTimeout(() => { try { w.focus(); w.print(); } catch {} }, 900);
}

function openExportDialog() {
  const tab = getTab();
  if (!tab) return toastWarn('لا يوجد مستند مفتوح');
  const fmt = h('select', { class: 'select' }, [
    h('option', { value: 'pdf', text: 'PDF (الملف كما هو)' }),
    h('option', { value: 'png', text: 'صور PNG لكل صفحة' }),
    h('option', { value: 'jpg', text: 'صور JPEG لكل صفحة' }),
    h('option', { value: 'txt', text: 'نص TXT (استخراج)' }),
  ]);
  const range = h('input', { class: 'input', placeholder: 'مثال: 1-3,5 (اتركه فارغًا لكل الصفحات)' });
  const scaleSel = h('select', { class: 'select' }, [
    h('option', { value: '2', text: 'دقة عالية (×2)' }),
    h('option', { value: '1', text: 'دقة عادية (×1)' }),
    h('option', { value: '3', text: 'دقة طباعة (×3)' }),
  ]);
  const body = h('div', {}, [
    h('div', { class: 'field' }, [h('label', { text: 'الصيغة' }), fmt]),
    h('div', { class: 'field' }, [h('label', { text: 'الصفحات' }), range]),
    h('div', { class: 'field' }, [h('label', { text: 'دقة الصور' }), scaleSel]),
  ]);
  openModal({
    title: 'تصدير المستند', body,
    actions: [
      { label: 'إلغاء', kind: 'btn-ghost' },
      { label: 'تصدير', kind: 'btn-primary', onClick: async () => {
        const mode = fmt.value;
        const pages = parseRange(range.value, tab.numPages);
        const scale = Number(scaleSel.value);
        try {
          if (mode === 'pdf') {
            download(new Blob([tab.bytes], { type: 'application/pdf' }), (tab.name || 'document') + '.pdf');
          } else if (mode === 'txt') {
            const { fullText } = await import('./pdf/session.js');
            const pagesText = await fullText(tab);
            const text = pagesText.filter(p => !pages || pages.includes(p.page)).map(p => `--- صفحة ${p.page} ---\n${p.text}`).join('\n\n');
            download(new Blob([text], { type: 'text/plain;charset=utf-8' }), (tab.name || 'document') + '.txt');
          } else {
            const JSZip = window.JSZip;
            const zip = new JSZip();
            const list = pages || Array.from({ length: tab.numPages }, (_, i) => i + 1);
            for (const n of list) {
              const page = await tab.pdfjsDoc.getPage(n);
              const vp = page.getViewport({ scale, rotation: tab.rotation });
              const canvas = document.createElement('canvas');
              canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
              const ctx = canvas.getContext('2d');
              ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
              await page.render({ canvasContext: ctx, viewport: vp }).promise;
              const mime = mode === 'png' ? 'image/png' : 'image/jpeg';
              const blob = await new Promise(r => canvas.toBlob(r, mime, 0.92));
              zip.file(`page-${String(n).padStart(3, '0')}.${mode === 'png' ? 'png' : 'jpg'}`, blob);
            }
            const out = await zip.generateAsync({ type: 'blob' });
            download(out, (tab.name || 'document') + '-' + mode + '.zip');
          }
          toastOk('تم التصدير');
        } catch (e) { toastErr('تعذر التصدير: ' + (e?.message || e)); }
      } },
    ],
  });
}

function parseRange(str, total) {
  const s = (str || '').trim();
  if (!s) return null;
  const out = new Set();
  for (const part of s.split(',')) {
    const m = part.trim().match(/^(\d+)\s*-\s*(\d+)$/);
    if (m) { for (let i = +m[1]; i <= Math.min(+m[2], total); i++) out.add(i); }
    else if (/^\d+$/.test(part.trim())) out.add(+part.trim());
  }
  return Array.from(out).filter(n => n >= 1 && n <= total).sort((a, b) => a - b);
}

/* ---------- sidebar / inspector ---------- */
function openSidebar() { $('#sidebar').classList.add('open'); $('#sidebarScrim').hidden = false; }
function closeSidebar() { $('#sidebar').classList.remove('open'); $('#sidebarScrim').hidden = true; }
export function toggleInspector(force) {
  const insp = $('#inspector');
  const show = force ?? insp.hidden;
  insp.hidden = !show;
  $('#btnInspector').classList.toggle('active', show);
  return show;
}
export function setInspector(node) {
  const body = $('#inspectorBody');
  body.innerHTML = '';
  if (node) body.append(node);
}

/* ---------- shortcuts ---------- */
function bindShortcuts() {
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;
    const key = e.key.toLowerCase();
    if (key === 's') { e.preventDefault(); saveActive(); }
    else if (key === 'z' && !e.shiftKey) { e.preventDefault(); window.dispatchEvent(new CustomEvent('app:undo')); }
    else if (key === 'y' || (key === 'z' && e.shiftKey)) { e.preventDefault(); window.dispatchEvent(new CustomEvent('app:redo')); }
    else if (key === 'f') { e.preventDefault(); window.dispatchEvent(new CustomEvent('app:find')); }
    else if (key === 'p') { e.preventDefault(); printActive(); }
    else if (key === 'k') { e.preventDefault(); window.dispatchEvent(new CustomEvent('app:command')); }
    else if (key === 'o') { e.preventDefault(); openViaPicker({ accept: '.pdf,application/pdf' }); }
  });
}

/* ---------- drag & drop ---------- */
function bindDrop() {
  let depth = 0;
  const overlay = $('#dropOverlay');
  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    depth++; overlay.hidden = false;
  });
  window.addEventListener('dragover', (e) => { e.preventDefault(); });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) overlay.hidden = true; });
  window.addEventListener('drop', async (e) => {
    e.preventDefault(); depth = 0; overlay.hidden = true;
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length) await openFiles(files);
  });
}

/* ---------- boot ---------- */
async function boot() {
  initTheme();
  let savedLang = null;
  try { savedLang = localStorage.getItem('pdfstudio.lang'); } catch {}
  setLang(savedLang || 'ar');
  buildNav();
  translateDom();

  $('#btnMenu').onclick = openSidebar;
  $('#sidebarClose').onclick = closeSidebar;
  $('#sidebarScrim').onclick = closeSidebar;
  $('#btnTheme').onclick = () => toggleTheme();
  $('#btnLang').onclick = () => {
    const next = getLang() === 'ar' ? 'en' : 'ar';
    setLang(next);
    try { localStorage.setItem('pdfstudio.lang', next); } catch {}
    buildNav(); translateDom(); renderRoute();
  };
  $('#btnInspector').onclick = () => toggleInspector();
  $('#inspectorClose').onclick = () => toggleInspector(false);
  $('#btnSave').onclick = saveActive;
  $('#btnExport').onclick = openExportDialog;
  $('#btnPrint').onclick = printActive;
  $('#btnFind').onclick = () => window.dispatchEvent(new CustomEvent('app:find'));
  $('#btnUndo').onclick = () => window.dispatchEvent(new CustomEvent('app:undo'));
  $('#btnRedo').onclick = () => window.dispatchEvent(new CustomEvent('app:redo'));
  $('#btnNewProject').onclick = () => { location.hash = '#/creator'; };
  $('#docTitle').addEventListener('change', (e) => {
    const tab = getTab();
    if (tab) { tab.name = e.target.value.trim() || tab.name; tab.dirty = true; refreshStatus(); }
  });

  bindShortcuts();
  bindDrop();
  on('tabs', refreshStatus);
  on('status', refreshStatus);

  window.addEventListener('hashchange', renderRoute);
  await renderRoute();
  refreshStatus();

  db.storageEstimate().then(est => {
    if (est?.quota) {
      const pct = Math.min(100, Math.round((est.usage / est.quota) * 100));
      $('#storageNote').textContent = `التخزين المحلي: ${fmtBytes(est.usage)} من ${fmtBytes(est.quota)} (${pct}%)`;
    }
  });

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  window.PDFStudio = { openFiles, openViaPicker, refreshStatus, setInspector, toggleInspector, toast, toastOk, toastErr, toastWarn, saveActive, printActive, openExportDialog, state };
}

boot();
