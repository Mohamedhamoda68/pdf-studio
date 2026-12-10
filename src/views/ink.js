// Ink workspace: one toolbar above the page, everything reachable without
// leaving the canvas - pen, highlighter, eraser, shapes, text, anchored
// comments, undo/redo, zoom and export.
import { h, download, clamp, pickFiles, readFileAsDataURL } from '../core/util.js';
import { getTab } from '../core/store.js';
import { toastOk, toastErr, toastWarn } from '../ui/toast.js';
import { promptText, openModal } from '../ui/dialog.js';
import { emptyState, ICONS } from '../ui/states.js';
import { PdfViewer } from '../pdf/viewer.js';
import {
  PALETTE, HL_PALETTE, NEON_PALETTE, WEIGHTS, NEON_PASSES, NEON_CORE_MIX, PIN_R, flattenInk,
  pdfToViewport, viewportToPdf, viewportScale, smoothPath, arrowPath, brushRibbon, itemAt, rectOf,
  hexToRgb, lighten,
} from '../pdf/ink.js';

const NS = 'http://www.w3.org/2000/svg';
const AR = /[\u0600-\u06FF\u0750-\u077F]/;

const svg = (p, w = 17) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;

const IC = {
  browse: '<path d="M5 3v10l2.6-2.3L9.6 15l2.3-1-2-4.1H14L5 3Z"/>',
  select: '<path d="M5 3l14 8-6 1.6L10 19Z"/>',
  pen: '<path d="M4 20l1-4 10-10 3 3L8 19Z"/><path d="M14 5l3 3"/>',
  hl: '<path d="M4 20h5"/><path d="M7 16l7-9 4 3-7 9z"/><path d="M14 5l4 3"/>',
  eraser: '<path d="M7 20h10"/><path d="M5 15l6-6 6 6-4 4H9Z"/>',
  rect: '<rect x="4" y="6" width="16" height="12" rx="1.5"/>',
  drect: '<rect x="4" y="6" width="16" height="12" rx="1.5" stroke-dasharray="3 2.5"/>',
  arrow: '<path d="M4 18L19 6"/><path d="M13 5h6v6"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="8" ry="6"/>',
  text: '<path d="M5 6h14M12 6v12"/>',
  pin: '<path d="M12 21s6-5.5 6-10a6 6 0 1 0-12 0c0 4.5 6 10 6 10Z"/><circle cx="12" cy="11" r="2"/>',
  brush: '<path d="M7 20c-2-1.6-.6-3.6.8-4.8 1.6-1.4 3.4-.9 4.3.6.9 1.5.3 3.2-1.2 4.2-1.5 1-3 .8-3.9 0Z"/><path d="M11.6 14.6 20 4.4"/>',
  neon: '<path d="M12 3v3.2M12 17.8V21M4.6 12H3M21 12h-1.6M6.6 6.6 5.5 5.5M18.5 18.5l-1.1-1.1M6.6 17.4 5.5 18.5M18.5 5.5l-1.1 1.1"/><circle cx="12" cy="12" r="3.4"/>',
  sign: '<path d="M4 18c3-1 4-9 6-9s1 7 3 7 2-5 4-5 2 4 3 4"/><path d="M3 21h18"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="M4 17l5-4 4 3 3-2 4 3"/>',
  undo: '<path d="M9 8H5V4"/><path d="M5 8a8 8 0 1 1 1 9"/>',
  redo: '<path d="M15 8h4V4"/><path d="M19 8a8 8 0 1 0-1 9"/>',
  zin: '<path d="M12 5v14M5 12h14"/>',
  zout: '<path d="M5 12h14"/>',
  rot: '<path d="M4 12a8 8 0 1 1 2.4 5.7"/><path d="M4 7v5h5"/>',
  trash: '<path d="M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13"/>',
};

const TOOLS = [
  { id: 'browse', label: 'تصفح', title: 'وضع التصفح: الصفحة بتتسكرول عادي باللمس' },
  { id: 'select', label: 'تحديد', title: 'تحديد عنصر: اسحبه يتحرك، وامسك الزاوية تكبّره أو تصغّره' },
  { id: 'pen', label: 'قلم', title: 'قلم رسم بخط ثابت: رفيع أو متوسط أو عريض' },
  { id: 'brush', label: 'فرشاة', title: 'فرشاة: السُمك بيتغيّر مع سرعة اليد، وحدودها ناعمة' },
  { id: 'hl', label: 'هايلايتر', title: 'هايلايتر شفاف فوق النص: عائلة ألوان تحديد' },
  { id: 'neon', label: 'نور', title: 'قلم نور: خط بإضاءة حواليه' },
  { id: 'eraser', label: 'أستيكة', title: 'أستيكة: تمسح الخط كله' },
  { id: 'drect', label: 'متقطع', title: 'مستطيل متقطع' },
  { id: 'rect', label: 'مستطيل', title: 'مستطيل' },
  { id: 'arrow', label: 'سهم', title: 'سهم' },
  { id: 'ellipse', label: 'بيضاوي', title: 'بيضاوي' },
  { id: 'image', label: 'صورة', title: 'إدراج صورة على الصفحة' },
  { id: 'text', label: 'نص', title: 'إضافة نص على الصفحة' },
  { id: 'sign', label: 'توقيع', title: 'ارسم توقيعك بإيدك وحطه على الصفحة' },
  { id: 'pin', label: 'تعليق', title: 'تعليق مربوط بموضع على الصفحة' },
];

const SHAPES = new Set(['rect', 'drect', 'arrow', 'ellipse']);

export async function mount(root) {
  const tab = getTab();
  const wrap = h('div', { class: 'page' });
  root.append(wrap);
  wrap.append(h('div', { style: { marginBottom: '14px' } }, [
    h('h2', { style: { margin: '0 0 6px' }, text: 'الحبر والرسم' }),
    h('p', { class: 'small muted', style: { margin: '0' }, text: 'كل الأدوات في الشريط فوق الصفحة: قلم، هايلايتر، أستيكة، أشكال، نص، وتعليق مربوط بموضع. ارسم على الصفحة وبعدين ثبّت الرسم في ملف PDF جديد.' }),
  ]));
  if (!tab || !tab.bytes) {
    wrap.append(h('div', { class: 'card' }, [emptyState({
      iconPath: ICONS.file,
      title: 'افتح ملف PDF الأول',
      body: 'الحبر بيتحط فوق المستند المفتوح. افتح ملف من جهازك أو من المكتبة.',
      actions: [h('button', { class: 'btn btn-primary', onclick: () => (location.hash = '#/files') }, ['من المكتبة'])],
    })]));
    return () => {};
  }

  /* ---------- state ---------- */
  let items = [];
  let tool = 'browse';
  let color = PALETTE[0];
  let weight = 1;                 // index into WEIGHTS
  let hist = [[]];
  let hi = 0;
  let outBytes = null;
  let sel = null;                 // selected item (cleared whenever items are replaced)
  let drawing = null;             // active gesture
  let liveEl = null;              // svg node being dragged

  /* ---------- DOM ---------- */
  const pageLabel = h('span', { class: 'small muted', text: 'صفحة 1' });
  const zoomLabel = h('span', { class: 'small muted', style: { minWidth: '42px', textAlign: 'center' }, text: '100%' });
  const hint = h('div', { class: 'small muted', style: { marginTop: '8px' } });
  const status = h('div', { class: 'small muted', style: { marginTop: '8px' }, dataset: { inkStatus: '1' } });
  const dlBtn = h('button', { class: 'btn btn-primary', text: 'تنزيل PDF بالرسم', style: { display: 'none' } });

  const toolBtns = new Map();
  const toolRow = h('div', { class: 'row', style: { gap: '4px', flexWrap: 'wrap', alignItems: 'center' } });
  for (const tdef of TOOLS) {
    const btn = h('button', {
      class: 'btn btn-sm ink-tool', title: tdef.title, style: { display: 'inline-flex', alignItems: 'center', gap: '5px' },
      html: `${svg(IC[tdef.id])}<span>${tdef.label}</span>`,
      onclick: () => setTool(tdef.id),
    });
    toolBtns.set(tdef.id, btn);
    toolRow.append(btn);
  }

  const undoBtn = h('button', { class: 'btn btn-sm ink-tool', title: 'تراجع (Ctrl+Z)', html: `${svg(IC.undo)}<span>تراجع</span>`, style: { display: 'inline-flex', alignItems: 'center', gap: '5px' }, onclick: () => undo() });
  const redoBtn = h('button', { class: 'btn btn-sm ink-tool', title: 'إعادة (Ctrl+Shift+Z)', html: `${svg(IC.redo)}<span>إعادة</span>`, style: { display: 'inline-flex', alignItems: 'center', gap: '5px' }, onclick: () => redo() });

  const swatches = h('div', { class: 'row', style: { gap: '5px', alignItems: 'center' } });
  const syncSwatches = () => {
    for (const b of swatches.children) b.style.borderColor = b.dataset.color === color ? 'var(--accent)' : 'transparent';
  };
  const paletteFor = (id) => (id === 'hl' ? HL_PALETTE : id === 'neon' ? NEON_PALETTE : PALETTE);
  function buildSwatches(id) {
    const list = paletteFor(id);
    if (!list.includes(color)) color = list[0];
    swatches.innerHTML = '';
    for (const c of list) {
      const b = h('button', {
        title: c,
        style: { width: '22px', height: '22px', borderRadius: '50%', background: c, border: '2px solid transparent', boxShadow: '0 0 0 1px rgba(15,23,42,.18)', cursor: 'pointer' },
        onclick: () => { color = c; syncSwatches(); },
      });
      b.dataset.color = c;
      swatches.append(b);
    }
    syncSwatches();
  }
  buildSwatches('pen');

  const weightSel = h('select', { class: 'input input-sm', style: { maxWidth: '120px' } }, [
    h('option', { value: '0', text: 'رفيع' }),
    h('option', { value: '1', text: 'متوسط', selected: true }),
    h('option', { value: '2', text: 'عريض' }),
  ]);
  weightSel.onchange = () => { weight = Number(weightSel.value); };
  const WEIGHT_LABELS = {
    pen: ['رفيع', 'متوسط', 'عريض'],
    brush: ['فرشاة صغيرة', 'فرشاة متوسطة', 'فرشاة كبيرة'],
    neon: ['نور رفيع', 'نور متوسط', 'نور عريض'],
    hl: ['تحديد رفيع', 'تحديد متوسط', 'تحديد عريض'],
  };
  const syncWeightLabels = (id) => {
    const list = WEIGHT_LABELS[id] || ['رفيع', 'متوسط', 'عريض'];
    [...weightSel.options].forEach((o, i) => { o.textContent = list[i]; });
  };

  const clearBtn = h('button', { class: 'btn btn-sm btn-ghost ink-tool', title: 'مسح كل الرسم (ينفع تراجع)', html: `${svg(IC.trash)}<span>مسح الكل</span>`, style: { display: 'inline-flex', alignItems: 'center', gap: '5px' }, onclick: () => clearAll() });

  const applyBtn = h('button', { class: 'btn btn-primary', text: 'تثبيت في PDF' });

  const toolbar = h('div', { class: 'card', style: { padding: '10px 12px', position: 'sticky', top: '0', zIndex: '6' } }, [
    h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', alignItems: 'center' } }, [
      toolRow,
      h('span', { class: 'divider' }),
      undoBtn, redoBtn,
      h('span', { class: 'divider' }),
      swatches, weightSel,
      h('span', { class: 'divider' }),
      clearBtn, applyBtn, dlBtn,
    ]),
    h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', alignItems: 'center', marginTop: '8px' } }, [
      h('button', { class: 'btn btn-sm btn-ghost', html: svg(IC.zout), title: 'تصغير', onclick: () => stepZoom(-0.15) }),
      zoomLabel,
      h('button', { class: 'btn btn-sm btn-ghost', html: svg(IC.zin), title: 'تكبير', onclick: () => stepZoom(0.15) }),
      h('button', { class: 'btn btn-sm btn-ghost', text: 'عرض', title: 'ملء العرض', onclick: () => viewer.applyZoom('fit-width') }),
      h('button', { class: 'btn btn-sm btn-ghost', html: svg(IC.rot), title: 'تدوير الصفحة', onclick: async () => { await viewer.rotate(90); paintAll(); } }),
      pageLabel,
    ]),
  ]);

  const viewBox = h('div', {
    style: {
      position: 'relative', display: 'flex', flexDirection: 'column',
      height: 'min(66vh, 780px)', minHeight: '340px', marginTop: '10px',
      border: '1px solid var(--border)', borderRadius: '14px', overflow: 'hidden', background: 'var(--bg-soft, #eef1f6)',
    },
  });

  wrap.append(toolbar, viewBox, hint, status);

  /* ---------- viewer ---------- */
  const viewer = new PdfViewer({
    container: viewBox,
    tab,
    onPageChange: (n) => { pageLabel.textContent = `صفحة ${n} من ${tab.numPages}`; },
    onZoomChange: (s) => { zoomLabel.textContent = Math.round(s * 100) + '%'; },
    onPageRendered: (entry) => paintEntry(entry),
  });
  await viewer.init();
  pageLabel.textContent = `صفحة ${tab.currentPage || 1} من ${tab.numPages}`;

  for (const entry of viewer.entries) {
    const layer = entry.inkLayer;
    if (!layer) continue;
    layer.addEventListener('pointerdown', (e) => onDown(entry, e));
    layer.addEventListener('pointermove', (e) => onMove(entry, e));
    layer.addEventListener('pointerup', (e) => onUp(entry, e));
    layer.addEventListener('pointercancel', (e) => onUp(entry, e));
  }
  const onKey = (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); redo(); }
  };
  window.addEventListener('keydown', onKey);

  /* ---------- history ---------- */
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const syncHist = () => {
    undoBtn.disabled = hi <= 0;
    redoBtn.disabled = hi >= hist.length - 1;
  };
  function commit() {
    hist = hist.slice(0, hi + 1);
    hist.push(clone(items));
    if (hist.length > 120) hist.shift();
    hi = hist.length - 1;
    syncHist();
    updateStatus();
  }
  function undo() {
    if (hi <= 0) return;
    hi -= 1; items = clone(hist[hi]); sel = null; paintAll(); syncHist(); updateStatus();
  }
  function redo() {
    if (hi >= hist.length - 1) return;
    hi += 1; items = clone(hist[hi]); sel = null; paintAll(); syncHist(); updateStatus();
  }
  function clearAll() {
    if (!items.length) return toastWarn('مفيش رسم على الصفحات');
    items = []; sel = null; commit(); paintAll();
  }

  /* ---------- tools ---------- */
  function setTool(id) {
    tool = id;
    buildSwatches(id);
    syncWeightLabels(id);
    for (const [tid, btn] of toolBtns) {
      btn.className = 'btn btn-sm ink-tool' + (tid === id ? ' btn-primary' : '');
    }
    const drawingMode = id !== 'browse';
    for (const entry of viewer.entries) {
      const layer = entry.inkLayer;
      if (!layer) continue;
      layer.style.pointerEvents = drawingMode ? 'auto' : 'none';
      layer.style.touchAction = drawingMode ? 'none' : 'auto';
      layer.style.cursor = !drawingMode ? 'default' : id === 'select' ? 'move' : id === 'text' ? 'text' : 'crosshair';
    }
    if (id === 'brush') hint.textContent = 'الفرشاة: ارسم بسرعة الخط بيرقّ، وببطء بيتخن، والحدود ناعمة. السُمك من قايمة الحجم.';
    else if (id === 'neon') hint.textContent = 'قلم النور: الخط بيتطلع بإضاءة حواليه، وفي الـPDF بيتصدّر بنفس الإضاءة.';
    else if (id === 'hl') hint.textContent = 'الهايلايتر: ألوان تحديد شفافة بتتطبع فوق النص وبتتصدّر بنفس الشفافية.';
    else if (id === 'select') hint.textContent = 'وضع التحديد: دوس على أي عنصر (توقيع، صورة، نص، تعليق) واسحبه. امسك المربع الصغير في الزاوية تكبّره أو تصغّره. التراجع بيرجّع الحركة كلها خطوة واحدة.';
    else if (drawingMode) hint.textContent = 'الرسم شغّال: الصفحة مش هتتسكرول باللمس وأنت داخل أداة. ارجع لـ«تصفح» عشان تسكرول.';
    else hint.textContent = 'وضع التصفح: الصفحة بتتسكرول عادي باللمس. اختار أداة من الشريط عشان ترسم أو تحدد عنصر.';
  }

  function stepZoom(d) {
    viewer.applyZoom(clamp(Math.round((viewer.scale + d) * 100) / 100, 0.25, 4));
  }

  /* ---------- painting ---------- */
  function entryFor(page) { return viewer.entries[page - 1]; }

  function paintEntry(entry) {
    const layer = entry.inkLayer;
    const vp = entry.viewport;
    if (!layer || !vp) return;
    const svgEl = layer.querySelector('svg');
    if (!svgEl) return;
    const w = vp.width, h = vp.height;
    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svgEl.setAttribute('width', String(w));
    svgEl.setAttribute('height', String(h));
    while (svgEl.firstChild) svgEl.removeChild(svgEl.firstChild);
    for (const it of items) if (it.page === entry.num) svgEl.append(nodeFor(it, vp));
    if (drawing?.item && drawing.item.page === entry.num) svgEl.append(nodeFor(drawing.item, vp));
    if (tool === 'select' && sel && sel.page === entry.num) {
      const h = handleAt(vp, sel);
      const r = document.createElementNS(NS, 'rect');
      r.setAttribute('x', String(h.tl.x));
      r.setAttribute('y', String(h.tl.y));
      r.setAttribute('width', String(Math.max(2, h.x - h.tl.x)));
      r.setAttribute('height', String(Math.max(2, h.y - h.tl.y)));
      r.setAttribute('fill', 'none');
      r.setAttribute('stroke', '#1d4ed8');
      r.setAttribute('stroke-width', '1.5');
      r.setAttribute('stroke-dasharray', '5 4');
      r.setAttribute('pointer-events', 'none');
      svgEl.append(r);
      const hd = document.createElementNS(NS, 'rect');
      hd.setAttribute('x', String(h.x - 6));
      hd.setAttribute('y', String(h.y - 6));
      hd.setAttribute('width', '12');
      hd.setAttribute('height', '12');
      hd.setAttribute('rx', '2');
      hd.setAttribute('fill', '#1d4ed8');
      hd.setAttribute('stroke', '#fff');
      hd.setAttribute('stroke-width', '1.5');
      hd.setAttribute('pointer-events', 'none');
      svgEl.append(hd);
    }
  }
  function paintAll() {
    for (const entry of viewer.entries) paintEntry(entry);
  }

  function rotDeg(vp) { return (Math.atan2(vp.transform[1], vp.transform[0]) * 180) / Math.PI; }

  function nodeFor(it, vp) {
    const s = viewportScale(vp);
    const toVp = (p) => pdfToViewport(vp, p.x, p.y);
    const ang = rotDeg(vp);
    if (it.type === 'stroke' && it.tool === 'neon') {
      const g = document.createElementNS(NS, 'g');
      const d = smoothPath(it.pts, toVp);
      const core = lighten(hexToRgb(it.color), NEON_CORE_MIX);
      const coreCss = `rgb(${Math.round(core.red * 255)}, ${Math.round(core.green * 255)}, ${Math.round(core.blue * 255)})`;
      for (const [k, op] of NEON_PASSES) {
        const c = k <= 0.6 ? coreCss : it.color;
        const q = document.createElementNS(NS, 'path');
        q.setAttribute('d', d);
        q.setAttribute('fill', 'none');
        q.setAttribute('stroke', c);
        q.setAttribute('stroke-width', String(Math.max(0.4, it.width * k * s)));
        q.setAttribute('stroke-opacity', String(op));
        q.setAttribute('stroke-linecap', 'round');
        q.setAttribute('stroke-linejoin', 'round');
        g.append(q);
      }
      return g;
    }
    if (it.type === 'brush') {
      const g = document.createElementNS(NS, 'g');
      const disc = (e, op) => {
        const c = document.createElementNS(NS, 'circle');
        c.setAttribute('cx', String(e.x));
        c.setAttribute('cy', String(e.y));
        c.setAttribute('r', String(e.r));
        c.setAttribute('fill', it.color);
        c.setAttribute('fill-opacity', String(op));
        g.append(c);
      };
      const halo = brushRibbon(it.pts, toVp, s * 1.45);
      const ph = document.createElementNS(NS, 'path');
      ph.setAttribute('d', halo.d);
      ph.setAttribute('fill', it.color);
      ph.setAttribute('fill-opacity', '0.18');
      g.append(ph);
      for (const e of halo.ends) disc(e, 0.18);
      const body = brushRibbon(it.pts, toVp, s);
      const pb = document.createElementNS(NS, 'path');
      pb.setAttribute('d', body.d);
      pb.setAttribute('fill', it.color);
      g.append(pb);
      for (const e of body.ends) disc(e, 1);
      return g;
    }
    if (it.type === 'stroke') {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', smoothPath(it.pts, toVp));
      p.setAttribute('fill', 'none');
      p.setAttribute('stroke', it.color);
      p.setAttribute('stroke-width', String(Math.max(0.4, it.width * s)));
      p.setAttribute('stroke-linecap', 'round');
      p.setAttribute('stroke-linejoin', 'round');
      if (it.tool === 'hl') { p.setAttribute('opacity', '0.35'); p.style.mixBlendMode = 'multiply'; }
      return p;
    }
    if (it.type === 'rect' || it.type === 'drect') {
      const a = toVp({ x: it.x0, y: it.y0 });
      const b = toVp({ x: it.x1, y: it.y1 });
      const r = document.createElementNS(NS, 'rect');
      r.setAttribute('x', String(Math.min(a.x, b.x)));
      r.setAttribute('y', String(Math.min(a.y, b.y)));
      r.setAttribute('width', String(Math.abs(b.x - a.x)));
      r.setAttribute('height', String(Math.abs(b.y - a.y)));
      r.setAttribute('fill', 'none');
      r.setAttribute('stroke', it.color);
      r.setAttribute('stroke-width', String(Math.max(0.4, it.width * s)));
      if (it.type === 'drect') r.setAttribute('stroke-dasharray', `${6 * s} ${4 * s}`);
      return r;
    }
    if (it.type === 'ellipse') {
      const a = toVp({ x: it.x0, y: it.y0 });
      const b = toVp({ x: it.x1, y: it.y1 });
      const e = document.createElementNS(NS, 'ellipse');
      e.setAttribute('cx', String((a.x + b.x) / 2));
      e.setAttribute('cy', String((a.y + b.y) / 2));
      e.setAttribute('rx', String(Math.abs(b.x - a.x) / 2));
      e.setAttribute('ry', String(Math.abs(b.y - a.y) / 2));
      e.setAttribute('fill', 'none');
      e.setAttribute('stroke', it.color);
      e.setAttribute('stroke-width', String(Math.max(0.4, it.width * s)));
      if (it.dashed) e.setAttribute('stroke-dasharray', `${6 * s} ${4 * s}`);
      return e;
    }
    if (it.type === 'line') {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', arrowPath(it, toVp));
      p.setAttribute('fill', 'none');
      p.setAttribute('stroke', it.color);
      p.setAttribute('stroke-width', String(Math.max(0.4, it.width * s)));
      p.setAttribute('stroke-linecap', 'round');
      p.setAttribute('stroke-linejoin', 'round');
      return p;
    }
    if (it.type === 'text') {
      const t = document.createElementNS(NS, 'text');
      const pos = toVp({ x: it.x, y: it.y });
      t.setAttribute('x', '0');
      t.setAttribute('y', '0');
      t.setAttribute('transform', `translate(${pos.x} ${pos.y}) rotate(${ang})`);
      t.setAttribute('font-size', String(it.size * s));
      t.setAttribute('font-family', 'Cairo, Tajawal, sans-serif');
      t.setAttribute('fill', it.color);
      t.setAttribute('text-anchor', it.rtl ? 'end' : 'start');
      if (it.rtl) t.setAttribute('direction', 'rtl');
      t.textContent = it.text;
      return t;
    }
    if (it.type === 'image') {
      const img = document.createElementNS(NS, 'image');
      const tl = toVp({ x: it.x, y: it.y + it.h });
      img.setAttribute('x', '0');
      img.setAttribute('y', '0');
      img.setAttribute('width', String(it.w * s));
      img.setAttribute('height', String(it.h * s));
      img.setAttribute('transform', `translate(${tl.x} ${tl.y}) rotate(${ang})`);
      img.setAttribute('href', it.dataUrl);
      img.setAttribute('preserveAspectRatio', 'none');
      return img;
    }
    if (it.type === 'pin') {
      const g = document.createElementNS(NS, 'g');
      const c0 = toVp({ x: it.x, y: it.y });
      if (ang) g.setAttribute('transform', `rotate(${ang} ${c0.x} ${c0.y})`);
      const c = c0;
      const r = PIN_R * s;
      const num = items.filter((x) => x.type === 'pin' && x.page === it.page && items.indexOf(x) <= items.indexOf(it)).length;
      const circ = document.createElementNS(NS, 'circle');
      circ.setAttribute('cx', String(c.x));
      circ.setAttribute('cy', String(c.y));
      circ.setAttribute('r', String(r));
      circ.setAttribute('fill', it.color);
      circ.setAttribute('stroke', '#fff');
      circ.setAttribute('stroke-width', String(Math.max(1, 1.4 * s)));
      g.append(circ);
      const label = document.createElementNS(NS, 'text');
      label.setAttribute('x', String(c.x));
      label.setAttribute('y', String(c.y + 3.5 * s));
      label.setAttribute('text-anchor', 'middle');
      label.setAttribute('font-size', String(10 * s));
      label.setAttribute('font-family', 'Cairo, Tajawal, sans-serif');
      label.setAttribute('font-weight', '700');
      label.setAttribute('fill', '#fff');
      label.textContent = String(num);
      g.append(label);
      if (it.text) {
        const fs = 9 * s;
        const tw = measure(it.text, fs);
        const boxW = tw + 8 * s, boxH = fs + 6 * s;
        let x0 = c.x - r - 6 * s - boxW;
        if (x0 < 2) x0 = c.x + r + 6 * s;
        const box = document.createElementNS(NS, 'rect');
        box.setAttribute('x', String(x0));
        box.setAttribute('y', String(c.y - boxH / 2));
        box.setAttribute('width', String(boxW));
        box.setAttribute('height', String(boxH));
        box.setAttribute('rx', String(3 * s));
        box.setAttribute('fill', '#ffffff');
        box.setAttribute('fill-opacity', '0.92');
        box.setAttribute('stroke', it.color);
        box.setAttribute('stroke-width', String(Math.max(0.4, 0.6 * s)));
        g.append(box);
        const note = document.createElementNS(NS, 'text');
        note.setAttribute('x', String(x0 + boxW - 4 * s));
        note.setAttribute('y', String(c.y + fs * 0.34));
        note.setAttribute('text-anchor', 'end');
        note.setAttribute('direction', 'rtl');
        note.setAttribute('font-size', String(fs));
        note.setAttribute('font-family', 'Cairo, Tajawal, sans-serif');
        note.setAttribute('fill', '#111827');
        note.textContent = it.text;
        g.append(note);
      }
      return g;
    }
    return document.createElementNS(NS, 'g');
  }

  let measureCtx = null;
  function measure(text, size) {
    if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
    measureCtx.font = `${size}px Cairo, Tajawal, sans-serif`;
    return measureCtx.measureText(text).width;
  }

  /* ---------- element geometry and selection (PDF space) ---------- */
  function boxOf(it) {
    if (it.type === 'image') return { x: it.x, y: it.y, w: it.w, h: it.h };
    if (it.type === 'text') {
      // y up: the baseline is it.y, the glyph body rises above it
      const w = measure(it.text || '', it.size);
      return { x: it.x, y: it.y - it.size * 0.3, w, h: it.size * 1.2 };
    }
    if (it.type === 'pin') return { x: it.x - PIN_R, y: it.y - PIN_R, w: PIN_R * 2, h: PIN_R * 2 };
    if (it.type === 'stroke' || it.type === 'brush') {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const q of it.pts) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
      return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
    }
    return rectOf(it);
  }
  function moveBy(it, dx, dy) {
    if (it.type === 'stroke' || it.type === 'brush') { for (const q of it.pts) { q.x += dx; q.y += dy; } return; }
    if (it.type === 'pin' || it.type === 'text' || it.type === 'image') { it.x += dx; it.y += dy; return; }
    it.x0 += dx; it.x1 += dx; it.y0 += dy; it.y1 += dy;
  }
  /** bottom-right corner of an item's box, in layer pixels */
  function handleAt(vp, it) {
    const b = boxOf(it);
    const a = pdfToViewport(vp, b.x, b.y + b.h);
    const c = pdfToViewport(vp, b.x + b.w, b.y);
    return { x: Math.max(a.x, c.x), y: Math.max(a.y, c.y), box: b, tl: { x: Math.min(a.x, c.x), y: Math.min(a.y, c.y) } };
  }

  function selectDown(entry, e) {
    const vp = entry.viewport;
    const rect = entry.inkLayer.getBoundingClientRect();
    const lx = (e.clientX - rect.left) * (vp.width / (rect.width || 1));
    const ly = (e.clientY - rect.top) * (vp.height / (rect.height || 1));
    const p = ptOf(entry, e);
    if (sel && sel.page === entry.num) {
      const h = handleAt(vp, sel);
      if (Math.hypot(lx - h.x, ly - h.y) <= 16) {
        drawing = {
          kind: 'resize', page: entry.num, pointerId: e.pointerId, item: sel, moved: false,
          ax: h.box.x, ay: h.box.y + h.box.h, startW: Math.max(1, h.box.w),
          ratio: h.box.h / Math.max(1, h.box.w), startSize: sel.size || 14,
        };
        return;
      }
    }
    const hit = itemAt(items, entry.num, p.x, p.y, 6);
    sel = hit || null;
    paintAll();
    if (!hit) return;
    drawing = { kind: 'move', page: entry.num, pointerId: e.pointerId, item: hit, last: p, moved: false };
  }

  /* ---------- pointer ---------- */
  function ptOf(entry, e) {
    const rect = entry.inkLayer.getBoundingClientRect();
    const vp = entry.viewport;
    const sx = vp.width / (rect.width || 1);
    const sy = vp.height / (rect.height || 1);
    return viewportToPdf(vp, (e.clientX - rect.left) * sx, (e.clientY - rect.top) * sy);
  }

  function onDown(entry, e) {
    if (tool === 'browse') return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    const p = ptOf(entry, e);
    try { entry.inkLayer.setPointerCapture(e.pointerId); } catch {}

    if (tool === 'select') { selectDown(entry, e); return; }

    if (tool === 'eraser') {
      drawing = { kind: 'erase', page: entry.num, pointerId: e.pointerId, changed: false };
      eraseAt(entry.num, p);
      return;
    }
    if (tool === 'text') {
      drawing = null;
      addText(entry.num, p);
      return;
    }
    if (tool === 'pin') {
      drawing = null;
      addPin(entry.num, p);
      return;
    }
    if (tool === 'image') {
      drawing = null;
      addImage(entry.num, p);
      return;
    }
    if (tool === 'sign') {
      drawing = null;
      addSignature(entry.num, p);
      return;
    }
    const width = SHAPES.has(tool) ? WEIGHTS.shape[weight] : (WEIGHTS[tool] || WEIGHTS.pen)[weight];
    const press = (e.pressure && e.pressure > 0 && e.pointerType === 'pen') ? e.pressure : 0.5;
    if (tool === 'brush') {
      drawing = {
        kind: 'brush', page: entry.num, pointerId: e.pointerId, lastT: performance.now(),
        item: { type: 'brush', tool: 'brush', color, width, page: entry.num, pts: [{ x: p.x, y: p.y, w: width * (0.55 + 0.9 * press) }] },
      };
    } else if (tool === 'pen' || tool === 'hl' || tool === 'neon') {
      drawing = {
        kind: 'stroke', page: entry.num, pointerId: e.pointerId,
        item: { type: 'stroke', tool, color, width, page: entry.num, pts: [p] },
      };
    } else if (SHAPES.has(tool)) {
      drawing = {
        kind: 'shape', page: entry.num, pointerId: e.pointerId,
        item: { type: tool === 'arrow' ? 'line' : tool, color, width, page: entry.num, x0: p.x, y0: p.y, x1: p.x, y1: p.y },
      };
    }
    paintEntry(entry);
  }

  function onMove(entry, e) {
    if (!drawing || drawing.pointerId !== e.pointerId) return;
    const p = ptOf(entry, e);
    if (drawing.kind === 'erase') { eraseAt(entry.num, p); return; }
    if (drawing.kind === 'move') {
      const dx = p.x - drawing.last.x, dy = p.y - drawing.last.y;
      if (Math.abs(dx) + Math.abs(dy) < 0.01) return;
      moveBy(drawing.item, dx, dy);
      drawing.last = p;
      drawing.moved = true;
      paintAll();
      return;
    }
    if (drawing.kind === 'resize') {
      const it = drawing.item;
      const k = (p.x - drawing.ax) / drawing.startW;
      if (it.type === 'image') {
        const w = clamp(drawing.startW * k, 16, 2000);
        it.w = w;
        it.h = w * drawing.ratio;
        it.y = drawing.ay - it.h;
      } else if (it.type === 'text') {
        it.size = clamp(drawing.startSize * k, 6, 120);
      } else {
        return;   // resizing is offered for images and text; strokes/shapes only move
      }
      drawing.moved = true;
      paintAll();
      return;
    }
    if (drawing.kind === 'brush') {
      const it = drawing.item;
      const last = it.pts[it.pts.length - 1];
      const dist = Math.hypot(p.x - last.x, p.y - last.y);
      if (dist < 0.5) return;
      const now = performance.now();
      const dt = Math.max(8, now - (drawing.lastT || now));
      drawing.lastT = now;
      const speed = dist / dt;                       // points per millisecond
      const press = (e.pressure && e.pressure > 0 && e.pointerType === 'pen') ? e.pressure : 0.5;
      const k = clamp(1.15 - speed * 1.5, 0.5, 1.05) * (0.55 + 0.9 * press);
      it.pts.push({ x: p.x, y: p.y, w: Math.max(0.5, it.width * k) });
      paintEntry(entry);
      return;
    }
    const it = drawing.item;
    if (drawing.kind === 'stroke') {
      const last = it.pts[it.pts.length - 1];
      const minStep = 1.1 / viewportScale(entry.viewport);
      if (Math.hypot(p.x - last.x, p.y - last.y) < minStep) return;
      it.pts.push(p);
    } else {
      it.x1 = p.x; it.y1 = p.y;
    }
    paintEntry(entry);
  }

  function onUp(entry, e) {
    if (!drawing || (e && drawing.pointerId !== e.pointerId)) return;
    const d = drawing;
    drawing = null;
    if (d.kind === 'erase') { if (d.changed) commit(); paintAll(); return; }
    if (d.kind === 'move' || d.kind === 'resize') { if (d.moved) commit(); paintAll(); return; }
    if (d.kind === 'stroke' || d.kind === 'brush') {
      if (d.item.pts.length < 1) return;
      items.push(d.item);
      commit(); paintEntry(entry);
      return;
    }
    if (d.kind === 'shape') {
      const it = d.item;
      const far = Math.abs(it.x1 - it.x0) > 4 || Math.abs(it.y1 - it.y0) > 4;
      if (!far) { paintEntry(entry); return; }
      items.push(it);
      commit(); paintEntry(entry);
    }
  }

  function eraseAt(page, p) {
    const hit = itemAt(items, page, p.x, p.y, 6);
    if (!hit) return;
    const idx = items.indexOf(hit);
    if (idx >= 0) {
      items.splice(idx, 1);
      if (drawing) drawing.changed = true;
      paintAll();
    }
  }

  async function addText(page, p) {
    const text = await promptText({ title: 'إضافة نص', label: 'النص', value: '' });
    if (!text) return;
    const rtl = AR.test(text);
    const size = 14;
    items.push({ type: 'text', page, x: p.x, y: p.y, text, size, color, rtl });
    commit(); paintAll();
  }

  /** Draw a signature with a finger or a pen; returns a cropped transparent PNG. */
  function signaturePad() {
    return new Promise((resolve) => {
      const cv = h('canvas', {
        width: 560, height: 240,
        style: { width: '100%', maxWidth: '560px', height: 'auto', background: '#fff', borderRadius: '10px', border: '1px dashed rgba(15,23,42,.35)', touchAction: 'none', cursor: 'crosshair' },
      });
      const ctx = cv.getContext('2d');
      let down = false, last = null, dirty = false;
      const pt = (e) => {
        const r = cv.getBoundingClientRect();
        return { x: (e.clientX - r.left) * (cv.width / r.width), y: (e.clientY - r.top) * (cv.height / r.height) };
      };
      cv.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try { cv.setPointerCapture(e.pointerId); } catch {}
        down = true; last = pt(e); dirty = true;
      });
      cv.addEventListener('pointermove', (e) => {
        if (!down) return;
        const q = pt(e);
        ctx.strokeStyle = '#0b1220';
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(last.x, last.y);
        ctx.lineTo(q.x, q.y);
        ctx.stroke();
        last = q;
      });
      const up = () => { down = false; };
      cv.addEventListener('pointerup', up);
      cv.addEventListener('pointercancel', up);
      const clear = () => { ctx.clearRect(0, 0, cv.width, cv.height); dirty = false; };

      openModal({
        title: 'توقيعك',
        body: h('div', {}, [
          h('p', { class: 'small muted', style: { margin: '0 0 8px' }, text: 'ارسم بإيدك في المربع. بيتحفظ كصورة شفافة، فبيتحط على الصفحة زي أي عنصر.' }),
          cv,
        ]),
        actions: [
          { label: 'إلغاء', kind: 'btn-ghost', onClick: () => resolve(null) },
          { label: 'امسح', kind: 'btn-ghost', onClick: () => { clear(); return true; } },
          {
            label: 'استخدم التوقيع', kind: 'btn-primary',
            onClick: () => {
              if (!dirty) { toastWarn('ارسم توقيعك الأول'); return true; }
              // crop to the ink so the placed signature has no empty margins
              const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
              let x0 = cv.width, y0 = cv.height, x1 = -1, y1 = -1;
              for (let y = 0; y < cv.height; y++) {
                for (let x = 0; x < cv.width; x++) {
                  if (d[(y * cv.width + x) * 4 + 3] > 12) {
                    if (x < x0) x0 = x; if (x > x1) x1 = x;
                    if (y < y0) y0 = y; if (y > y1) y1 = y;
                  }
                }
              }
              if (x1 < 0) { toastWarn('مفيش توقيع في المربع'); return true; }
              const pad = 6;
              const w = Math.min(cv.width, x1 - x0 + pad * 2);
              const hgt = Math.min(cv.height, y1 - y0 + pad * 2);
              const out = document.createElement('canvas');
              out.width = w; out.height = hgt;
              out.getContext('2d').drawImage(cv, x0 - pad, y0 - pad, w, hgt, 0, 0, w, hgt);
              resolve({ dataUrl: out.toDataURL('image/png'), ratio: hgt / w });
              return false;
            },
          },
        ],
        onClose: () => resolve(null),
      });
    });
  }

  async function addSignature(page, p) {
    const sig = await signaturePad();
    if (!sig) return;
    const bin = atob(sig.dataUrl.split(',')[1]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const w = 140;
    items.push({ type: 'image', page, x: p.x, y: p.y - w * sig.ratio, w, h: w * sig.ratio, mime: 'image/png', dataUrl: sig.dataUrl, bytes: Array.from(bytes) });
    commit(); paintAll();
    toastOk('التوقيع اتحط على الصفحة');
  }

  async function addImage(page, p) {
    const [file] = await pickFiles({ accept: 'image/png,image/jpeg', multiple: false });
    if (!file) return;
    const dataUrl = await readFileAsDataURL(file);
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = dataUrl; });
    const maxW = 160;
    const w = Math.min(img.naturalWidth, maxW);
    const h = (img.naturalHeight / img.naturalWidth) * w;
    items.push({
      type: 'image', page, x: p.x, y: p.y - h, w, h,
      mime: file.type, dataUrl, bytes: Array.from(new Uint8Array(await file.arrayBuffer())),
    });
    commit(); paintAll();
  }

  async function addPin(page, p) {
    const text = await promptText({ title: 'تعليق على موضع', label: 'نص التعليق', value: '' });
    if (!text) return;
    items.push({ type: 'pin', page, x: p.x, y: p.y, text, color });
    commit(); paintAll();
  }

  /* ---------- export ---------- */
  applyBtn.onclick = async () => {
    if (!items.length) return toastWarn('ارسم أو ضيف حاجة واحدة على الأقل');
    if (applyBtn.disabled) return;
    applyBtn.disabled = true;
    const old = applyBtn.textContent;
    applyBtn.textContent = 'جاري التثبيت…';
    try {
      outBytes = await flattenInk(tab, items, { onProgress: (n, t) => { status.textContent = `صفحة ${n} من ${t}…`; } });
      const strokes = items.filter((i) => i.type === 'stroke' || i.type === 'brush').length;
      const shapes = items.filter((i) => SHAPES.has(i.type) || i.type === 'line').length;
      const pins = items.filter((i) => i.type === 'pin').length;
      const texts = items.filter((i) => i.type === 'text').length;
      const imgs = items.filter((i) => i.type === 'image').length;
      status.textContent = `تم التثبيت في ${tab.numPages} صفحة: ${strokes} خط · ${shapes} شكل · ${texts} نص · ${pins} تعليق${imgs ? ` · ${imgs} صورة` : ''}.`;
      dlBtn.style.display = 'inline-flex';
      toastOk('تم التثبيت');
    } catch (e) {
      toastErr(e?.message || 'فشل التثبيت');
    } finally {
      applyBtn.disabled = false;
      applyBtn.textContent = old;
    }
  };
  dlBtn.onclick = () => {
    if (!outBytes) return;
    download(new Blob([outBytes], { type: 'application/pdf' }), (tab.name || 'document').replace(/\.pdf$/i, '') + '-ink.pdf', 'application/pdf');
  };

  function updateStatus() {
    const n = items.length;
    status.textContent = n
      ? `${n} عنصر على ${new Set(items.map((i) => i.page)).size} صفحة · تراجع ${hi} خطوة متاحة`
      : 'مفيش رسم لسه.';
  }

  setTool('browse');
  syncSwatches();
  syncHist();
  updateStatus();
  paintAll();

  return () => {
    window.removeEventListener('keydown', onKey);
    try { viewer.destroy(); } catch {}
  };
}
