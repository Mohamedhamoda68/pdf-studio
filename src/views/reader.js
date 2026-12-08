import { h, $, pickFiles, debounce } from '../core/util.js';
import { getTab, on } from '../core/store.js';
import { PdfViewer } from '../pdf/viewer.js';
import { renderPageBitmap } from '../pdf/raster.js';
import { emptyState, ICONS } from '../ui/states.js';
import { openFiles, refreshStatus } from '../main.js';
import * as db from '../core/db.js';

const svg = (p, w = 18) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}">${p}</svg>`;
const IC = {
  prev: '<path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  next: '<path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  zin: '<path d="M11 5v12M5 11h12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="11" cy="11" r="7.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M16.5 16.5L21 21" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  zout: '<path d="M5 11h12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="11" cy="11" r="7.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M16.5 16.5L21 21" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  rot: '<path d="M4 12a8 8 0 1 1 2.4 5.7" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M4 7v5h5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M9 4v16" stroke="currentColor" stroke-width="1.6"/>',
  search: '<circle cx="11" cy="11" r="6" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M16 16l4 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  open: '<path d="M3.5 7a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" fill="none" stroke="currentColor" stroke-width="1.6"/>',
};

export async function mount(root) {
  const tab = getTab();
  if (!tab || !tab.bytes) {
    root.append(h('div', { class: 'page' }, [emptyState({
      iconPath: ICONS.file,
      title: 'لا يوجد مستند مفتوح',
      body: 'افتح ملف PDF من جهازك أو من المكتبة المحلية. كل شيء يعمل داخل المتصفح، ولا يُرفع أي ملف إلى خادم.',
      actions: [
        h('button', { class: 'btn btn-primary', onclick: async () => { const f = await pickFiles({ accept: '.pdf,application/pdf' }); if (f.length) openFiles(f); } }, ['فتح PDF']),
        h('button', { class: 'btn', onclick: () => (location.hash = '#/files') }, ['من المكتبة']),
      ],
    })]));
    return () => {};
  }

  const pageInput = h('input', { class: 'input input-sm', type: 'number', min: 1, max: tab.numPages, value: tab.currentPage, style: { width: '58px', textAlign: 'center' } });
  const pageTotal = h('span', { class: 'small muted', text: '/ ' + tab.numPages });
  const zoomLabel = h('span', { class: 'small muted', style: { minWidth: '44px', textAlign: 'center' }, text: '100%' });

  let viewer;
  const toolbar = h('div', { class: 'reader-toolbar' }, [
    h('button', { class: 'icon-btn', title: 'السابق', html: svg(IC.prev), onclick: () => viewer.prevPage() }),
    pageInput, pageTotal,
    h('button', { class: 'icon-btn', title: 'التالي', html: svg(IC.next), onclick: () => viewer.nextPage() }),
    h('span', { class: 'divider' }),
    h('button', { class: 'icon-btn', title: 'تصغير', html: svg(IC.zout), onclick: () => stepZoom(-0.15) }),
    zoomLabel,
    h('button', { class: 'icon-btn', title: 'تكبير', html: svg(IC.zin), onclick: () => stepZoom(0.15) }),
    h('button', { class: 'btn btn-ghost btn-sm', title: 'ملء العرض', text: 'عرض', onclick: () => viewer.applyZoom('fit-width') }),
    h('button', { class: 'btn btn-ghost btn-sm', title: 'ملء الصفحة', text: 'صفحة', onclick: () => viewer.applyZoom('fit-page') }),
    h('span', { class: 'divider' }),
    h('button', { class: 'icon-btn', title: 'تدوير', html: svg(IC.rot), onclick: async () => { await viewer.rotate(90); refreshStatus(); } }),
    h('button', { class: 'icon-btn', title: 'وضع ليلي', html: svg(IC.moon), onclick: (e) => { tab.nightMode = !tab.nightMode; viewer.setNight(tab.nightMode); e.currentTarget.classList.toggle('active', tab.nightMode); } }),
    h('span', { class: 'spacer' }),
    h('button', { class: 'icon-btn', title: 'لوحة الصفحات', html: svg(IC.panel), onclick: () => { side.hidden = !side.hidden; if (!side.hidden) loadThumbs(); } }),
  ]);

  const viewerBox = h('div', { style: { flex: '1', minHeight: '0', display: 'flex' } });
  const mainCol = h('div', { class: 'reader-main' }, [toolbar, viewerBox]);

  const thumbsBox = h('div', { class: 'thumbs' });
  const outlineBox = h('div', { class: 'outline-list' });
  const searchBox = h('div', { class: 'search-results' });
  const sideBody = h('div', { style: { flex: '1', overflow: 'hidden', display: 'flex', flexDirection: 'column' } }, [thumbsBox]);
  const tabsRow = h('div', { class: 'side-tabs' }, [
    h('button', { class: 'on', text: 'الصفحات', onclick: (e) => switchTab('thumbs', e) }),
    h('button', { text: 'المحتويات', onclick: (e) => switchTab('outline', e) }),
    h('button', { text: 'بحث', onclick: (e) => switchTab('search', e) }),
  ]);
  const searchInput = h('input', { placeholder: 'ابحث في المستند…' });
  const searchBar = h('div', { class: 'searchbar', hidden: true }, [h('span', { html: svg(IC.search, 15) }), searchInput]);
  const side = h('div', { class: 'reader-side', hidden: true }, [tabsRow, searchBar, sideBody]);

  function switchTab(name, ev) {
    [...tabsRow.children].forEach(b => b.classList.toggle('on', b === ev.currentTarget));
    sideBody.innerHTML = '';
    searchBar.hidden = name !== 'search';
    if (name === 'thumbs') { sideBody.append(thumbsBox); loadThumbs(); }
    else if (name === 'outline') { sideBody.append(outlineBox); loadOutline(); }
    else { sideBody.append(searchBox); searchInput.focus(); }
  }

  const reader = h('div', { class: 'reader', style: { flex: '1', minWidth: '0' } }, [side, mainCol]);
  root.append(reader);

  viewer = new PdfViewer({
    container: viewerBox,
    tab,
    onPageChange: (n) => { pageInput.value = n; },
    onZoomChange: (s) => { zoomLabel.textContent = Math.round(s * 100) + '%'; },
  });
  await viewer.init();
  try { window.PDFStudio.viewer = viewer; } catch {}
  if (tab.nightMode) viewer.setNight(true);

  pageInput.addEventListener('change', () => { const n = Number(pageInput.value); if (n >= 1 && n <= tab.numPages) viewer.goToPage(n); });
  function stepZoom(d) {
    const next = Math.max(0.2, Math.min(5, (viewer.scale || 1) + d));
    viewer.applyZoom(String(next));
  }

  const savePosition = debounce(async () => {
    if (!tab.fileId) return;
    try {
      const rec = await db.getFile(tab.fileId);
      if (rec) { rec.lastPage = tab.currentPage; await db.put('files', rec); }
    } catch {}
  }, 1200);
  const off = on('tabs', () => refreshStatus());
  const posWatcher = setInterval(savePosition, 5000);

  async function loadThumbs() {
    if (thumbsBox.dataset.loaded === '1') return;
    thumbsBox.dataset.loaded = '1';
    for (let n = 1; n <= tab.numPages; n++) {
      const canvas = document.createElement('canvas');
      const btn = h('button', { class: 'thumb', dataset: { page: n }, onclick: () => viewer.goToPage(n) }, [canvas, h('span', { text: String(n) })]);
      thumbsBox.append(btn);
      try {
        const page = await tab.pdfjsDoc.getPage(n);
        const vp = page.getViewport({ scale: 1 });
        const v2 = page.getViewport({ scale: 130 / vp.width });
        canvas.width = Math.floor(v2.width); canvas.height = Math.floor(v2.height);
        await renderPageBitmap(page, v2, canvas).promise;
      } catch {}
    }
  }

  async function loadOutline() {
    if (outlineBox.dataset.loaded === '1') return;
    outlineBox.dataset.loaded = '1';
    let outline = null;
    try { outline = await tab.pdfjsDoc.getOutline(); } catch {}
    if (!outline || !outline.length) {
      outlineBox.append(h('div', { class: 'empty small', text: 'لا توجد محتويات (Bookmarks) في هذا الملف.' }));
      return;
    }
    const render = (items, depth = 0) => items.forEach(it => {
      outlineBox.append(h('a', {
        class: 'lvl-' + Math.min(depth + 1, 3), text: it.title, href: '#',
        onclick: async (e) => {
          e.preventDefault();
          try {
            let dest = it.dest;
            if (typeof dest === 'string') dest = await tab.pdfjsDoc.getDestination(dest);
            if (Array.isArray(dest)) {
              const ref = dest[0];
              const idx = typeof ref === 'object' ? await tab.pdfjsDoc.getPageIndex(ref) : Number(ref);
              viewer.goToPage(idx + 1);
            }
          } catch {}
        },
      }));
      if (it.items?.length) render(it.items, depth + 1);
    });
    render(outline);
  }

  const doSearch = debounce(async () => {
    const q = searchInput.value.trim();
    searchBox.innerHTML = '';
    if (!q) { viewer.clearSearch(); return; }
    searchBox.append(h('div', { class: 'small muted', style: { padding: '6px 10px' }, text: 'جاري البحث…' }));
    const results = await viewer.searchAll(q);
    searchBox.innerHTML = '';
    if (!results.length) { searchBox.append(h('div', { class: 'small muted', style: { padding: '8px 10px' }, text: 'لا نتائج' })); return; }
    searchBox.append(h('div', { class: 'small muted', style: { padding: '6px 10px' }, text: results.length + ' نتيجة' }));
    for (const r of results) {
      searchBox.append(h('button', { onclick: () => { viewer.goToPage(r.page); viewer.highlightPage(r.page, q); } },
        [h('span', { class: 'sr-page', text: 'ص ' + r.page + ' · ' }), h('span', { text: r.snippet })]));
    }
    viewer.highlightPage(tab.currentPage, q);
  }, 320);
  searchInput.addEventListener('input', doSearch);
  const findHandler = () => { side.hidden = false; switchTab('search', { currentTarget: tabsRow.children[2] }); searchInput.focus(); };
  window.addEventListener('app:find', findHandler);

  return () => {
    window.removeEventListener('app:find', findHandler);
    clearInterval(posWatcher);
    off();
    savePosition();
    viewer.destroy();
  };
}
