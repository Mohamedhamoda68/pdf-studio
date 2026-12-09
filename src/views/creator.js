import { h, download, uid } from '../core/util.js';
import * as db from '../core/db.js';
import { toastOk, toastErr, toastWarn } from '../ui/toast.js';
import { createProject, addPage, elements, pageSize, SIZE_NAMES, MM } from '../pdf/design.js';
import { TEMPLATES, drawTemplate } from '../pdf/templates.js';
import { openModal } from '../ui/dialog.js';
import { ICONS, icon } from '../ui/states.js';

const Konva = window.Konva;
const HISTORY_LIMIT = 60;

export async function mount(root) {
  const params = new URLSearchParams((location.hash.split('?')[1] || ''));
  let project = null;
  const idParam = params.get('id');
  if (idParam) project = await db.getProject(idParam).catch(() => null);
  if (!project) project = createProject({ name: 'مستند جديد' });

  let pageIdx = 0;
  let selectedId = null;
  let fit = 1;
  const past = [], future = [];
  let stage = null, layer = null, contentGroup = null, tr = null, nodes = new Map();

  const stageWrap = h('div', { style: { flex: '1', minHeight: '0', display: 'grid', placeItems: 'center', overflow: 'auto', background: 'var(--canvas)', padding: '18px' } });
  const leftCol = h('div', { style: { width: '264px', flex: '0 0 264px', borderInlineEnd: '1px solid var(--border)', background: 'var(--surface)', overflowY: 'auto', padding: '12px' } });
  const toolbar = h('div', { class: 'reader-toolbar' });

  const curPage = () => project.pages[pageIdx];

  function snapshot() { past.push(JSON.stringify(project)); if (past.length > HISTORY_LIMIT) past.shift(); future.length = 0; }
  function undo() {
    if (!past.length) return;
    future.push(JSON.stringify(project));
    project = JSON.parse(past.pop());
    pageIdx = Math.min(pageIdx, project.pages.length - 1);
    selectedId = null; renderAll();
  }
  function redo() {
    if (!future.length) return;
    past.push(JSON.stringify(project));
    project = JSON.parse(future.pop());
    pageIdx = Math.min(pageIdx, project.pages.length - 1);
    selectedId = null; renderAll();
  }

  function labelOf(el) {
    if (el.type === 'text') return 'نص: ' + (el.text || '').slice(0, 16);
    return { image: 'صورة', rect: 'مستطيل', ellipse: 'بيضاوي', line: 'خط', table: 'جدول' }[el.type] || el.type;
  }
  function moveLayer(el, dir) {
    const page = curPage();
    const i = page.elements.indexOf(el); const j = i + dir;
    if (j < 0 || j >= page.elements.length) return;
    page.elements.splice(i, 1); page.elements.splice(j, 0, el);
  }
  function applyDocSettings({ size, orientation, margin }) {
    snapshot();
    if (size) project.doc.size = size;
    if (orientation) project.doc.orientation = orientation;
    const dims = pageSize(project.doc.size, project.doc.orientation);
    project.doc.width = dims.width; project.doc.height = dims.height;
    if (margin !== undefined) project.doc.margin = margin;
    for (const p of project.pages) {
      p.width = dims.width; p.height = dims.height;
      p.margin = { t: project.doc.margin, r: project.doc.margin, b: project.doc.margin, l: project.doc.margin };
    }
    renderAll();
  }

  function buildLeft() {
    leftCol.innerHTML = '';
    const page = curPage();
    const nameInput = h('input', { class: 'input', value: project.name, onchange: (e) => { project.name = e.target.value; refreshTop(); } });
    const sizeSel = h('select', { class: 'select' }, SIZE_NAMES.map(s => h('option', { value: s, text: s })));
    sizeSel.value = project.doc.size;
    const orientSel = h('select', { class: 'select' }, [h('option', { value: 'portrait', text: 'طولي' }), h('option', { value: 'landscape', text: 'عرضي' })]);
    orientSel.value = project.doc.orientation;
    const marginInput = h('input', { class: 'input', type: 'number', value: Math.round(project.doc.margin / MM), min: 0, max: 60 });
    const bgColor = h('input', { type: 'color', value: page.background?.color || '#ffffff' });
    sizeSel.onchange = () => applyDocSettings({ size: sizeSel.value });
    orientSel.onchange = () => applyDocSettings({ orientation: orientSel.value });
    marginInput.onchange = () => applyDocSettings({ margin: Number(marginInput.value) * MM });
    bgColor.oninput = () => { snapshot(); page.background = { type: 'color', color: bgColor.value }; renderStage(); };

    leftCol.append(h('div', {}, [
      h('div', { class: 'field' }, [h('label', { text: 'اسم المستند' }), nameInput]),
      h('div', { class: 'row', style: { gap: '8px' } }, [
        h('div', { class: 'field', style: { flex: '1' } }, [h('label', { text: 'حجم الصفحة' }), sizeSel]),
        h('div', { class: 'field', style: { flex: '1' } }, [h('label', { text: 'الاتجاه' }), orientSel]),
      ]),
      h('div', { class: 'row', style: { gap: '8px' } }, [
        h('div', { class: 'field', style: { flex: '1' } }, [h('label', { text: 'الهامش (mm)' }), marginInput]),
        h('div', { class: 'field' }, [h('label', { text: 'الخلفية' }), bgColor]),
      ]),
    ]));

    const gallery = h('div', { class: 'grid', style: { gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px', marginTop: '6px' } });
    for (const [tid, tpl] of Object.entries(TEMPLATES)) {
      const canvas = document.createElement('canvas');
      const prevW = 96, prevH = Math.round(prevW * (page.height / page.width));
      canvas.width = prevW * 2; canvas.height = prevH * 2;
      canvas.style.width = '100%'; canvas.style.borderRadius = '6px'; canvas.style.background = '#fff';
      const ctx = canvas.getContext('2d');
      const k = (prevW * 2) / page.width;
      ctx.scale(k, k);
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, page.width, page.height);
      try { drawTemplate(ctx, { id: tid, color: '#c9d2e3', opts: {} }, page); } catch {}
      const isOn = page.template?.id === tid;
      gallery.append(h('button', {
        class: 'tile', style: { padding: '6px', gap: '4px', borderColor: isOn ? 'var(--accent)' : '', borderWidth: isOn ? '2px' : '1px' },
        onclick: () => { snapshot(); page.template = { ...(page.template || {}), id: tid }; renderAll(); },
      }, [canvas, h('span', { class: 'small', text: tpl.name })]));
    }
    leftCol.append(h('div', { class: 'section' }, [h('div', { class: 'section-head' }, [h('h2', { style: { fontSize: '13px' }, text: 'القالب' })]), gallery]));

    const tplId = page.template?.id;
    if (tplId && ['lined', 'grid', 'dotted', 'isometric'].includes(tplId)) {
      const gapInput = h('input', { class: 'input', type: 'number', step: '1', value: page.template.opts?.gap ?? (tplId === 'lined' ? 8 : 5) });
      const colorInput = h('input', { type: 'color', value: page.template.color || '#c9d2e3' });
      gapInput.onchange = () => { snapshot(); page.template.opts = { ...(page.template.opts || {}), gap: Number(gapInput.value) }; renderStage(); };
      colorInput.oninput = () => { snapshot(); page.template.color = colorInput.value; renderStage(); };
      leftCol.append(h('div', { class: 'card', style: { marginTop: '10px', padding: '10px' } }, [
        h('div', { class: 'row', style: { gap: '8px' } }, [
          h('div', { class: 'field', style: { flex: '1', margin: 0 } }, [h('label', { text: 'التباعد (mm)' }), gapInput]),
          h('div', { class: 'field', style: { margin: 0 } }, [h('label', { text: 'اللون' }), colorInput]),
        ]),
      ]));
    }

    const pageList = h('div', { class: 'grid', style: { gap: '6px' } });
    project.pages.forEach((p, i) => {
      pageList.append(h('div', {
        class: 'file-row', style: { padding: '7px 9px', borderColor: i === pageIdx ? 'var(--accent)' : '' },
        onclick: () => { pageIdx = i; selectedId = null; renderAll(); },
      }, [
        h('div', { class: 'file-meta' }, [h('div', { class: 'file-name', style: { fontSize: '12px' }, text: 'صفحة ' + (i + 1) })]),
        h('div', { class: 'row' }, [
          h('button', { class: 'icon-btn', title: 'تكرار', html: '⧉', onclick: (e) => { e.stopPropagation(); snapshot(); const copy = JSON.parse(JSON.stringify(p)); copy.id = uid('pg'); project.pages.splice(i + 1, 0, copy); renderAll(); } }),
          h('button', { class: 'icon-btn', title: 'حذف', html: '🗑', onclick: (e) => {
            e.stopPropagation();
            if (project.pages.length === 1) return toastWarn('لا يمكن حذف الصفحة الوحيدة');
            snapshot(); project.pages.splice(i, 1); pageIdx = Math.max(0, pageIdx - (i <= pageIdx ? 1 : 0)); renderAll();
          } }),
        ]),
      ]));
    });
    leftCol.append(h('div', { class: 'section' }, [
      h('div', { class: 'section-head' }, [h('h2', { style: { fontSize: '13px' }, text: 'الصفحات' }),
        h('button', { class: 'btn btn-sm', text: '+ صفحة', onclick: () => { snapshot(); addPage(project, pageIdx, page.template?.id || 'blank'); pageIdx++; renderAll(); } })]),
      pageList,
    ]));

    const elList = h('div', { class: 'grid', style: { gap: '4px' } });
    [...page.elements].reverse().forEach((el) => {
      elList.append(h('div', {
        class: 'row between', style: { padding: '5px 8px', borderRadius: '8px', background: el.id === selectedId ? 'var(--accent-soft)' : 'var(--surface-2)', cursor: 'pointer' },
        onclick: () => { selectedId = el.id; renderAll(); },
      }, [
        h('span', { class: 'small', text: labelOf(el) }),
        h('div', { class: 'row' }, [
          h('button', { class: 'icon-btn', title: 'أعلى', html: '↑', style: { width: '22px', height: '22px' }, onclick: (e) => { e.stopPropagation(); snapshot(); moveLayer(el, +1); renderAll(); } }),
          h('button', { class: 'icon-btn', title: 'أسفل', html: '↓', style: { width: '22px', height: '22px' }, onclick: (e) => { e.stopPropagation(); snapshot(); moveLayer(el, -1); renderAll(); } }),
          h('button', { class: 'icon-btn', title: 'قفل', html: el.locked ? '🔒' : '🔓', style: { width: '22px', height: '22px' }, onclick: (e) => { e.stopPropagation(); snapshot(); el.locked = !el.locked; renderAll(); } }),
        ]),
      ]));
    });
    leftCol.append(h('div', { class: 'section' }, [
      h('div', { class: 'section-head' }, [h('h2', { style: { fontSize: '13px' }, text: 'العناصر (' + page.elements.length + ')' })]),
      page.elements.length ? elList : h('p', { class: 'small muted', text: 'لا عناصر بعد. أضف نصًا أو صورة أو شكلًا من الشريط.' }),
    ]));
  }

  function buildToolbar() {
    toolbar.innerHTML = '';
    const add = (label, fn) => h('button', { class: 'btn btn-sm', text: label, onclick: fn });
    toolbar.append(
      add('نص', () => addEl('text')),
      add('صورة', () => addImage()),
      add('مستطيل', () => addEl('rect')),
      add('بيضاوي', () => addEl('ellipse')),
      add('خط', () => addEl('line')),
      add('جدول', () => addEl('table')),
      h('span', { class: 'divider' }),
      h('button', { class: 'icon-btn', title: 'تراجع', html: '↺', onclick: undo }),
      h('button', { class: 'icon-btn', title: 'إعادة', html: '↻', onclick: redo }),
      h('button', { class: 'icon-btn', title: 'تكبير', html: '+', onclick: () => { fit = Math.min(2, fit * 1.15); layoutStage(); } }),
      h('button', { class: 'icon-btn', title: 'تصغير', html: '−', onclick: () => { fit = Math.max(0.2, fit / 1.15); layoutStage(); } }),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn btn-sm', text: 'حفظ المشروع', onclick: saveProject }),
      h('button', { class: 'btn btn-sm btn-primary', text: 'تصدير PDF', onclick: exportDialog }),
    );
  }

  function addEl(type) {
    snapshot();
    const el = elements[type]({});
    curPage().elements.push(el);
    selectedId = el.id;
    renderAll();
  }

  const imgCache = new Map();
  function loadImage(src) {
    if (imgCache.has(src)) return Promise.resolve(imgCache.get(src));
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => { imgCache.set(src, img); res(img); };
      img.onerror = rej; img.src = src;
    });
  }

  async function addImage() {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/png,image/jpeg,image/webp,image/svg+xml';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const dataUrl = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(file); });
      snapshot();
      const el = elements.image({ src: dataUrl });
      try {
        const img = await loadImage(dataUrl);
        const maxW = curPage().width - curPage().margin.l - curPage().margin.r;
        const ratio = img.height / img.width || 0.75;
        el.w = Math.min(maxW * 0.7, img.width);
        el.h = el.w * ratio;
      } catch {}
      curPage().elements.push(el);
      selectedId = el.id;
      renderAll();
    };
    input.click();
  }

  function layoutStage() {
    const page = curPage();
    const wrapW = Math.max(200, stageWrap.clientWidth - 36);
    const wrapH = Math.max(200, stageWrap.clientHeight - 36);
    fit = Math.min(wrapW / page.width, wrapH / page.height);
    if (!stage) {
      stageWrap.innerHTML = '';
      const holder = h('div', { id: 'konvaHolder' });
      stageWrap.append(holder);
      stage = new Konva.Stage({ container: holder, width: page.width * fit, height: page.height * fit });
      layer = new Konva.Layer();
      stage.add(layer);
      stage.on('click tap', (e) => {
        if (e.target === stage || e.target.name() === 'bg' || e.target.name() === 'tpl') { selectedId = null; renderStage(); syncInspector(); buildLeft(); }
      });
    }
    stage.width(page.width * fit);
    stage.height(page.height * fit);
    renderStage();
  }

  function renderStage() {
    if (!stage) return;
    const page = curPage();
    layer.destroyChildren();
    tr = new Konva.Transformer({ rotateEnabled: true, borderStroke: '#2f62ff', anchorStroke: '#2f62ff', anchorSize: 8, ignoreStroke: true });
    contentGroup = new Konva.Group({ scaleX: fit, scaleY: fit });
    layer.add(contentGroup);
    layer.add(tr);

    contentGroup.add(new Konva.Rect({ x: 0, y: 0, width: page.width, height: page.height, fill: page.background?.color || '#ffffff', name: 'bg', shadowColor: 'rgba(0,0,0,.22)', shadowBlur: 14, shadowOffsetY: 3 }));
    contentGroup.add(new Konva.Shape({
      name: 'tpl', listening: false,
      sceneFunc: (ctx) => { const c = ctx._context || ctx; c.save(); drawTemplate(c, page.template, page); c.restore(); },
    }));

    nodes = new Map();
    for (const el of page.elements) {
      const node = buildNode(el);
      if (!node) continue;
      node.name('el'); node.id(el.id);
      nodes.set(el.id, node);
      contentGroup.add(node);
      if (!el.locked) {
        node.draggable(true);
        node.on('dragend', () => { snapshot(); el.x = node.x(); el.y = node.y(); syncInspector(); });
        node.on('transformend', () => {
          snapshot();
          el.x = node.x(); el.y = node.y();
          el.w = Math.max(8, node.width() * node.scaleX());
          el.h = Math.max(4, node.height() * node.scaleY());
          el.rotation = node.rotation();
          node.scaleX(1); node.scaleY(1);
          syncInspector();
        });
      }
      node.on('click tap', (e) => { e.cancelBubble = true; selectedId = el.id; updateTransformer(); syncInspector(); buildLeft(); });
    }
    updateTransformer();
    layer.batchDraw();
  }

  function buildNode(el) {
    const common = { x: el.x, y: el.y, rotation: el.rotation || 0, opacity: el.opacity ?? 1, draggable: !el.locked };
    if (el.type === 'text') {
      return new Konva.Text({
        ...common, width: el.w, text: el.text, fontSize: el.fontSize, fontFamily: el.fontFamily,
        fontStyle: (el.fontWeight === '700' ? 'bold' : '') + (el.italic ? ' italic' : ''),
        fill: el.fill, align: el.align, lineHeight: el.lineHeight || 1.3, wrap: 'word', padding: 2,
      });
    }
    if (el.type === 'image') {
      const node = new Konva.Image({ ...common, width: el.w, height: el.h });
      if (el.src) loadImage(el.src).then(img => { node.image(img); layer.batchDraw(); }).catch(() => {});
      return node;
    }
    if (el.type === 'rect') {
      return new Konva.Rect({ ...common, width: el.w, height: el.h, fill: el.fill === 'transparent' ? undefined : el.fill, stroke: el.stroke, strokeWidth: el.strokeWidth, cornerRadius: el.radius || 0 });
    }
    if (el.type === 'ellipse') {
      return new Konva.Ellipse({ ...common, x: el.x + el.w / 2, y: el.y + el.h / 2, radiusX: el.w / 2, radiusY: el.h / 2, fill: el.fill === 'transparent' ? undefined : el.fill, stroke: el.stroke, strokeWidth: el.strokeWidth });
    }
    if (el.type === 'line') {
      return new Konva.Line({ ...common, points: [0, 0, el.w, 0], stroke: el.stroke, strokeWidth: el.strokeWidth, hitStrokeWidth: 18 });
    }
    if (el.type === 'table') {
      const g = new Konva.Group({ ...common });
      const cw = el.w / el.cols, rh = el.h / el.rows;
      for (let r = 0; r < el.rows; r++) for (let c = 0; c < el.cols; c++) {
        g.add(new Konva.Rect({ x: c * cw, y: r * rh, width: cw, height: rh, stroke: el.stroke, strokeWidth: el.strokeWidth, fill: r === 0 && el.headerFill ? el.headerFill : undefined }));
      }
      return g;
    }
    return null;
  }

  function updateTransformer() {
    if (!tr) return;
    const node = selectedId ? nodes.get(selectedId) : null;
    const el = selectedId ? curPage().elements.find(e => e.id === selectedId) : null;
    if (node && el && !el.locked) tr.nodes([node]); else tr.nodes([]);
    layer.batchDraw();
  }

  function syncInspector() {
    const api = window.PDFStudio;
    if (!api) return;
    const page = curPage();
    const el = page.elements.find(e => e.id === selectedId);
    const box = h('div', {});
    if (!el) {
      box.append(h('p', { class: 'small muted', text: 'لم يتم تحديد عنصر. اختر عنصرًا من الصفحة أو من قائمة العناصر.' }));
      box.append(h('div', { class: 'field' }, [h('label', { text: 'أبعاد الصفحة' }), h('div', { class: 'small', text: Math.round(page.width) + ' × ' + Math.round(page.height) + ' pt (' + project.doc.size + ')' })]));
      api.setInspector(box); api.toggleInspector(true);
      return;
    }
    const num = (label, key) => {
      const input = h('input', { class: 'input input-sm', type: 'number', value: Math.round(el[key] ?? 0) });
      input.onchange = () => { snapshot(); el[key] = Number(input.value); renderStage(); };
      return h('div', { class: 'field' }, [h('label', { text: label }), input]);
    };
    const colorField = (label, key) => {
      const input = h('input', { type: 'color', value: /^#/.test(el[key] || '') ? el[key] : '#151922' });
      input.oninput = () => { snapshot(); el[key] = input.value; renderStage(); };
      return h('div', { class: 'field' }, [h('label', { text: label }), input]);
    };
    if (el.type === 'text') {
      const ta = h('textarea', { class: 'textarea', style: { minHeight: '70px' } });
      ta.value = el.text;
      ta.oninput = () => { el.text = ta.value; renderStage(); };
      const fontSel = h('select', { class: 'select' }, ['Cairo', 'Tajawal', 'Arial', 'Georgia', 'Courier New'].map(f => h('option', { value: f, text: f })));
      fontSel.value = el.fontFamily;
      fontSel.onchange = () => { snapshot(); el.fontFamily = fontSel.value; renderStage(); };
      const sizeInput = h('input', { class: 'input input-sm', type: 'number', value: el.fontSize });
      sizeInput.onchange = () => { snapshot(); el.fontSize = Number(sizeInput.value); renderStage(); };
      const alignSeg = h('div', { class: 'seg' }, ['right', 'center', 'left'].map(a => h('button', {
        class: el.align === a ? 'on' : '', text: a === 'right' ? 'يمين' : a === 'center' ? 'وسط' : 'يسار',
        onclick: () => { snapshot(); el.align = a; renderStage(); syncInspector(); },
      })));
      const boldBtn = h('button', { class: 'btn btn-sm' + (el.fontWeight === '700' ? ' btn-primary' : ''), text: 'B', onclick: () => { snapshot(); el.fontWeight = el.fontWeight === '700' ? '400' : '700'; renderStage(); syncInspector(); } });
      box.append(
        h('div', { class: 'field' }, [h('label', { text: 'النص' }), ta]),
        h('div', { class: 'row', style: { gap: '6px' } }, [
          h('div', { class: 'field', style: { flex: '1' } }, [h('label', { text: 'الخط' }), fontSel]),
          h('div', { class: 'field', style: { width: '76px' } }, [h('label', { text: 'الحجم' }), sizeInput]),
        ]),
        h('div', { class: 'field' }, [h('label', { text: 'المحاذاة' }), alignSeg]),
        h('div', { class: 'row', style: { gap: '6px', alignItems: 'flex-end' } }, [boldBtn, colorField('اللون', 'fill')]),
      );
    }
    if (el.type === 'image') {
      box.append(h('p', { class: 'small muted', text: 'صورة. استخدم المقابض لتغيير الحجم.' }));
      box.append(h('button', { class: 'btn btn-sm', text: 'استبدال الصورة', onclick: async () => {
        const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/*';
        input.onchange = async () => {
          const f = input.files?.[0]; if (!f) return;
          const url = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(f); });
          snapshot(); el.src = url; renderStage();
        };
        input.click();
      } }));
    }
    if (['rect', 'ellipse', 'line', 'table'].includes(el.type)) {
      box.append(colorField('لون الحدود', 'stroke'));
      box.append(num('سُمك الحدود', 'strokeWidth'));
      if (el.type === 'rect' || el.type === 'ellipse') box.append(colorField('لون التعبئة', 'fill'));
      if (el.type === 'table') { box.append(num('الصفوف', 'rows')); box.append(num('الأعمدة', 'cols')); }
    }
    box.append(h('hr', { class: 'sep' }));
    box.append(h('div', { class: 'row', style: { gap: '6px' } }, [num('X', 'x'), num('Y', 'y')]));
    box.append(h('div', { class: 'row', style: { gap: '6px' } }, [num('العرض', 'w'), num('الارتفاع', 'h')]));
    box.append(num('الدوران', 'rotation'));
    const op = h('input', { type: 'range', min: '0.1', max: '1', step: '0.05', value: el.opacity ?? 1 });
    op.oninput = () => { el.opacity = Number(op.value); renderStage(); };
    box.append(h('div', { class: 'field' }, [h('label', { text: 'الشفافية' }), op]));
    box.append(h('button', { class: 'btn btn-sm btn-danger', text: 'حذف العنصر', onclick: () => {
      snapshot(); const p = curPage(); p.elements = p.elements.filter(x => x.id !== el.id);
      selectedId = null; renderAll();
    } }));
    api.setInspector(box);
    api.toggleInspector(true);
  }

  async function saveProject() {
    project.updatedAt = Date.now();
    await db.saveProject(project);
    toastOk('تم حفظ المشروع في المكتبة المحلية');
  }

  async function renderPageCanvas(page, scale) {
    const holder = document.createElement('div');
    holder.style.position = 'fixed'; holder.style.left = '-10000px'; holder.style.top = '0';
    document.body.append(holder);
    const st = new Konva.Stage({ container: holder, width: page.width * scale, height: page.height * scale });
    const ly = new Konva.Layer({ listening: false });
    st.add(ly);
    const g = new Konva.Group({ scaleX: scale, scaleY: scale });
    ly.add(g);
    g.add(new Konva.Rect({ x: 0, y: 0, width: page.width, height: page.height, fill: page.background?.color || '#ffffff' }));
    g.add(new Konva.Shape({ listening: false, sceneFunc: (ctx) => { const c = ctx._context || ctx; c.save(); drawTemplate(c, page.template, page); c.restore(); } }));
    for (const el of page.elements) {
      const node = buildNode({ ...el, locked: true });
      if (!node) continue;
      node.draggable(false);
      if (el.type === 'image' && el.src) { try { node.image(await loadImage(el.src)); } catch {} }
      g.add(node);
    }
    ly.draw();
    const canvas = st.toCanvas({ pixelRatio: 1 });
    st.destroy(); holder.remove();
    return canvas;
  }

  async function exportPdfImages() {
    try {
      const { PDFDocument } = await import('../pdf/ops.js');
      const pdf = await PDFDocument.create();
      const dpi = Number(project.doc.dpi || 200);
      const scale = dpi / 72;
      for (const page of project.pages) {
        const canvas = await renderPageCanvas(page, scale);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.93);
        const bin = atob(dataUrl.split(',')[1]);
        const bytes = new Uint8Array(bin.length);
        for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
        const img = await pdf.embedJpg(bytes);
        const p = pdf.addPage([page.width, page.height]);
        p.drawImage(img, { x: 0, y: 0, width: page.width, height: page.height });
      }
      const bytes = await pdf.save();
      download(new Blob([bytes], { type: 'application/pdf' }), (project.name || 'document') + '.pdf');
      toastOk('تم تصدير ' + project.pages.length + ' صفحة بدقة ' + dpi + ' DPI');
    } catch (e) { console.error(e); toastErr('تعذر التصدير: ' + (e?.message || e)); }
  }

  function exportDialog() {
    openModal({
      title: 'تصدير PDF',
      body: h('div', {}, [
        h('p', { class: 'small muted', text: 'نوعان من التصدير، والفرق بينهما في النص لا في الشكل:' }),
        h('ul', { class: 'tool-facts', style: { marginTop: '10px' } }, [
          h('li', {}, [h('span', { class: 'tf-ico', html: icon(ICONS.check, 16) }), h('span', { text: 'PDF نصي: نص عربي حقيقي بخط مضمّن (Cairo أو Tajawal)، قابل للتحديد والبحث، وحجمه أصغر.' })]),
          h('li', { class: 'off' }, [h('span', { class: 'tf-ico', html: icon(ICONS.dot, 16) }), h('span', { text: 'PDF صور: مطابق لما تراه على الشاشة بالضبط، لكن النص داخله صورة غير قابلة للتحديد.' })]),
        ]),
      ]),
      actions: [
        { label: 'إلغاء', kind: 'btn-ghost' },
        { label: 'PDF صور', onClick: exportPdfImages },
        { label: 'PDF نصي', kind: 'btn-primary', onClick: exportPdfText },
      ],
    });
  }

  async function exportPdfText() {
    try {
      const { exportProjectPdf } = await import('../pdf/exportpdf.js');
      const bytes = await exportProjectPdf(project);
      download(new Blob([bytes], { type: 'application/pdf' }), (project.name || 'document') + '.pdf');
      toastOk('تم تصدير PDF نصي بخط عربي مضمّن');
    } catch (e) { console.error(e); toastErr('تعذر التصدير: ' + (e?.message || e)); }
  }

  function refreshTop() { const el = document.querySelector('#docTitle'); if (el) el.value = project.name; }
  function renderAll() { buildLeft(); renderStage(); refreshTop(); }

  const wrap = h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } }, [
    toolbar,
    h('div', { style: { flex: '1', minHeight: '0', display: 'flex' } }, [leftCol, stageWrap]),
  ]);
  root.append(wrap);
  buildToolbar();
  buildLeft();
  requestAnimationFrame(() => layoutStage());

  const onResize = () => layoutStage();
  window.addEventListener('resize', onResize);
  const undoH = () => undo(), redoH = () => redo();
  window.addEventListener('app:undo', undoH);
  window.addEventListener('app:redo', redoH);

  return () => {
    window.removeEventListener('resize', onResize);
    window.removeEventListener('app:undo', undoH);
    window.removeEventListener('app:redo', redoH);
    try { stage?.destroy(); } catch {}
    window.PDFStudio?.toggleInspector(false);
  };
}
