import { pdfjsLib } from './pdfjs.js';
import { renderPageBitmap } from './raster.js';
import { h, clamp, debounce } from '../core/util.js';
import { textOfPage } from './session.js';
import { groupLines, lineText, normForSearch } from './textutil.js';

const PAGE_PADDING = 16;

export class PdfViewer {
  constructor({ container, tab, onPageChange, onZoomChange, onReady, onPageRendered }) {
    this.container = container;
    this.tab = tab;
    this.onPageChange = onPageChange;
    this.onZoomChange = onZoomChange;
    this.onReady = onReady;
    this.onPageRendered = onPageRendered;
    this.entries = [];
    this.scale = 1;
    this.zoomMode = 'fit-width';
    this.observer = null;
    this.destroyed = false;
    this.currentPage = tab.currentPage || 1;
  }

  async init() {
    this.container.innerHTML = '';
    this.scroll = h('div', { class: 'reader-scroll' });
    this.stack = h('div', { class: 'pages-stack' });
    this.scroll.append(this.stack);
    this.container.append(this.scroll);
    this.buildPlaceholders();
    this.observer = new IntersectionObserver((entries) => this.onIntersect(entries), {
      root: this.scroll, rootMargin: '1200px 0px', threshold: 0,
    });
    try { await document.fonts.ready; } catch {}
    this.entries.forEach(e => this.observer.observe(e.el));
    this.scroll.addEventListener('scroll', debounce(() => this.updateCurrentPage(), 90));
    this.resizeHandler = debounce(() => { if (this.zoomMode !== 'custom') this.applyZoom(this.zoomMode); }, 160);
    window.addEventListener('resize', this.resizeHandler);
    await this.applyZoom(this.zoomMode);
    if (this.tab.currentPage > 1) this.goToPage(this.tab.currentPage, false);
    this.onReady?.();
    return this;
  }

  async pageDims(num) {
    if (!this.tab._dims) this.tab._dims = new Map();
    if (this.tab._dims.has(num)) return this.tab._dims.get(num);
    const page = await this.tab.pdfjsDoc.getPage(num);
    const vp = page.getViewport({ scale: 1, rotation: this.tab.rotation });
    const dims = { width: vp.width, height: vp.height };
    this.tab._dims.set(num, dims);
    return dims;
  }

  buildPlaceholders() {
    this.stack.innerHTML = '';
    this.entries = [];
    const total = this.tab.numPages;
    const frag = document.createDocumentFragment();
    for (let n = 1; n <= total; n++) {
      const el = h('div', { class: 'pdf-page page-skeleton', dataset: { page: n } }, [
        h('canvas'),
        h('div', { class: 'textLayer' }),
        h('div', { class: 'hlLayer' }),
        h('div', { class: 'inkLayer', html: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' }),
        h('div', { class: 'page-spinner' }),
        h('div', { class: 'page-num', text: String(n) }),
      ]);
      el.style.width = '600px';
      el.style.height = '800px';
      const entry = { num: n, el, rendered: false, rendering: false, token: 0, want: false, viewport: null, canvas: el.querySelector('canvas'), textLayer: el.querySelector('.textLayer'), hlLayer: el.querySelector('.hlLayer'), inkLayer: el.querySelector('.inkLayer') };
      this.entries.push(entry);
      frag.append(el);
    }
    this.stack.append(frag);
  }

  async applyZoom(mode) {
    this.zoomMode = mode;
    const first = await this.pageDims(1);
    const availW = this.scroll.clientWidth - PAGE_PADDING * 2;
    const availH = this.scroll.clientHeight - PAGE_PADDING * 2;
    let scale;
    if (mode === 'fit-width') scale = availW / (first.width || 600);
    else if (mode === 'fit-page') scale = Math.min(availW / (first.width || 600), availH / (first.height || 800));
    else if (mode === 'two-pages') scale = (availW / 2 - 8) / (first.width || 600);
    else scale = Number(mode) || 1;
    this.scale = clamp(scale, 0.15, 6);
    this.onZoomChange?.(this.scale, mode);
    await this.relayout();
  }

  async relayout() {
    for (const entry of this.entries) {
      const dims = await this.pageDims(entry.num);
      entry.el.style.width = Math.round(dims.width * this.scale) + 'px';
      entry.el.style.height = Math.round(dims.height * this.scale) + 'px';
      entry.token = (entry.token || 0) + 1;
      entry.want = true;
    }
    this.renderVisible();
  }

  onIntersect(obsEntries) {
    for (const o of obsEntries) {
      const num = Number(o.target.dataset.page);
      const entry = this.entries[num - 1];
      if (!entry) continue;
      if (o.isIntersecting) this.renderPage(entry);
    }
  }

  async renderPage(entry) {
    if (this.destroyed) return;
    if (entry.rendering) { entry.want = true; return; }
    entry.rendering = true;
    entry.want = false;
    const token = entry.token || 0;
    try {
      const page = await this.tab.pdfjsDoc.getPage(entry.num);
      if (token !== (entry.token || 0)) { entry.rendering = false; return this.renderPage(entry); }
      const viewport = page.getViewport({ scale: this.scale, rotation: this.tab.rotation });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      entry.viewport = viewport;
      const canvas = entry.canvas;
      canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
      canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
      canvas.style.width = Math.round(viewport.width) + 'px';
      canvas.style.height = Math.round(viewport.height) + 'px';
      entry.el.style.width = Math.round(viewport.width) + 'px';
      entry.el.style.height = Math.round(viewport.height) + 'px';
      const task = renderPageBitmap(page, viewport, canvas);
      entry.task = task;
      await task.promise;
      entry.task = null;
      if (token !== (entry.token || 0)) { entry.rendering = false; return this.renderPage(entry); }
      entry.el.classList.remove('page-skeleton');
      entry.rendered = true;
      await this.buildTextLayer(entry, viewport);
      if (this._searchQuery) this.highlightPage(entry.num, this._searchQuery);
      try { this.onPageRendered?.(entry, viewport); } catch (err) { console.warn('onPageRendered', err); }
    } catch (err) {
      if (err?.name !== 'RenderingCancelledException') {
        console.warn('render failed', entry.num, err);
        entry.el.classList.remove('page-skeleton');
      }
    } finally {
      entry.rendering = false;
      entry.task = null;
    }
    if (entry.want && !this.destroyed) { this.renderPage(entry); }
  }

  async buildTextLayer(entry, viewport) {
    const layer = entry.textLayer;
    layer.innerHTML = '';
    layer.style.width = Math.round(viewport.width) + 'px';
    layer.style.height = Math.round(viewport.height) + 'px';
    let data;
    try { data = await textOfPage(this.tab, entry.num); } catch { return; }
    const frag = document.createDocumentFragment();
    for (const item of data.items) {
      if (!item.str || !item.str.trim()) continue;
      const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
      const fontHeight = Math.hypot(tx[2], tx[3]);
      if (!fontHeight) continue;
      const span = document.createElement('span');
      span.textContent = item.str;
      span.style.left = tx[4] + 'px';
      span.style.top = (tx[5] - fontHeight) + 'px';
      span.style.fontSize = fontHeight + 'px';
      span.style.fontFamily = 'sans-serif';
      span.dir = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(item.str) ? 'rtl' : 'ltr';
      frag.append(span);
      const targetW = item.width * this.scale;
      requestAnimationFrame(() => {
        const w = span.getBoundingClientRect().width;
        if (w > 0 && targetW > 0) span.style.transform = `scaleX(${targetW / w})`;
      });
    }
    layer.append(frag);
  }

  async goToPage(num, smooth = true) {
    const n = clamp(Math.round(num), 1, this.tab.numPages);
    const entry = this.entries[n - 1];
    if (!entry) return;
    this.tab.currentPage = n;
    this.currentPage = n;
    const top = entry.el.offsetTop - 12;
    this.scroll.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
    this.onPageChange?.(n);
    await this.renderPage(entry);
  }

  updateCurrentPage() {
    const mid = this.scroll.scrollTop + this.scroll.clientHeight * 0.35;
    let best = 1;
    for (const e of this.entries) {
      if (e.el.offsetTop <= mid) best = e.num; else break;
    }
    if (best !== this.currentPage) {
      this.currentPage = best;
      this.tab.currentPage = best;
      this.onPageChange?.(best);
    }
  }

  nextPage() { this.goToPage(this.currentPage + 1); }
  prevPage() { this.goToPage(this.currentPage - 1); }

  async rotate(delta) {
    this.tab.rotation = ((this.tab.rotation || 0) + delta + 360) % 360;
    this.tab._dims = null;
    await this.applyZoom(this.zoomMode === 'custom' ? this.scale : this.zoomMode);
  }

  setNight(on) {
    this.container.classList.toggle('night', !!on);
    this.container.querySelectorAll('canvas').forEach(c => { c.style.filter = on ? 'invert(1) hue-rotate(180deg)' : ''; });
  }

  renderVisible() {
    const top = this.scroll.scrollTop - 1200;
    const bottom = this.scroll.scrollTop + this.scroll.clientHeight + 1200;
    for (const e of this.entries) {
      const t = e.el.offsetTop, b = t + e.el.offsetHeight;
      if (b >= top && t <= bottom) this.renderPage(e);
    }
  }

  /* ---------- search ---------- */
  async searchAll(query) {
    const q = (query || '').trim();
    if (!q) return [];
    const results = [];
    const needle = normForSearch(q);
    for (let p = 1; p <= this.tab.numPages; p++) {
      const { text } = await textOfPage(this.tab, p);
      const hay = normForSearch(text);
      let idx = hay.indexOf(needle);
      while (idx !== -1 && results.length < 500) {
        results.push({ page: p, index: idx, snippet: text.slice(Math.max(0, idx - 40), idx + q.length + 40).trim() });
        idx = hay.indexOf(needle, idx + needle.length);
      }
    }
    this._searchQuery = q;
    this._searchResults = results;
    return results;
  }

  clearSearch() {
    this._searchQuery = null;
    this._searchResults = null;
    this.entries.forEach(e => { if (e.hlLayer) e.hlLayer.innerHTML = ''; });
  }

  highlightPage(num, query) {
    const entry = this.entries[num - 1];
    if (!entry || !entry.hlLayer || !query) return;
    const layer = entry.hlLayer;
    layer.innerHTML = '';
    layer.style.position = 'absolute';
    layer.style.inset = '0';
    layer.style.pointerEvents = 'none';
    const needle = normForSearch(query);
    this.tab.pdfjsDoc.getPage(num).then(async (page) => {
      const viewport = page.getViewport({ scale: this.scale, rotation: this.tab.rotation });
      const { items } = await textOfPage(this.tab, num);
      for (const line of groupLines(items)) {
        const logical = normForSearch(lineText(line.items));
        if (!logical.includes(needle)) continue;
        let minX = Infinity, maxX = -Infinity, top = Infinity, bottom = -Infinity;
        for (const it of line.items) {
          const m = it.transform || [1, 0, 0, 1, it.x, line.y];
          const tx = pdfjsLib.Util.transform(viewport.transform, m);
          const fh = Math.hypot(tx[2], tx[3]) || 10;
          const w = (it.width || 0) * this.scale;
          minX = Math.min(minX, tx[4]);
          maxX = Math.max(maxX, tx[4] + w);
          top = Math.min(top, tx[5] - fh);
          bottom = Math.max(bottom, tx[5] + fh * 0.25);
        }
        if (!isFinite(minX)) continue;
        const div = document.createElement('div');
        div.className = 'hl';
        div.style.left = minX + 'px';
        div.style.top = top + 'px';
        div.style.width = Math.max(4, maxX - minX) + 'px';
        div.style.height = Math.max(4, bottom - top) + 'px';
        layer.append(div);
      }
    });
  }

  destroy() {
    this.destroyed = true;
    this.observer?.disconnect();
    window.removeEventListener('resize', this.resizeHandler);
    this.entries.forEach(e => { e.canvas.width = 0; e.canvas.height = 0; });
    this.container.innerHTML = '';
  }
}
