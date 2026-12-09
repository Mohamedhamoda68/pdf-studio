// Forms: read the real AcroForm fields of a PDF, fill them, and save.
import { h, download } from '../core/util.js';
import { getTab } from '../core/store.js';
import { toastOk, toastErr } from '../ui/toast.js';
import { ICONS, icon } from '../ui/states.js';

// The bundled pdf-lib is minified, so class names are unreliable: field types are
// recognised by what the field can do.
function kindOf(field) {
  if (typeof field.check === 'function' && typeof field.isChecked === 'function') return 'checkbox';
  if (typeof field.select === 'function') {
    const opts = (() => { try { return field.getOptions() || []; } catch { return []; } })();
    return opts.length > 1 ? 'choice' : 'choice';
  }
  if (typeof field.setText === 'function') return 'text';
  return 'other';
}
const LABEL = { text: 'نص', checkbox: 'مربع اختيار', choice: 'قائمة اختيار', other: 'غير قابل للتعبئة' };

async function loadDoc(tab) {
  const { PDFDocument } = await import('../../vendor/pdf-lib/pdf-lib.esm.min.js');
  return PDFDocument.load(tab.bytes.slice(0));
}

/** Fields of the document with their type, page and widget rectangle. */
export async function listFields(tab) {
  const doc = await loadDoc(tab);
  let form;
  try { form = doc.getForm(); } catch { return []; }
  const pages = doc.getPages();
  return form.getFields().map((f) => {
    const widget = f.acroField.getWidgets()[0];
    let rect = null;
    let page = null;
    if (widget) {
      const r = widget.getRectangle();
      rect = { x: r.x, y: r.y, width: r.width, height: r.height };
      const idx = pages.findIndex((p) => p.ref === widget.P());
      page = idx >= 0 ? idx + 1 : null;
    }
    let options = [];
    try { if (typeof f.getOptions === 'function') options = f.getOptions(); } catch { /* not a choice field */ }
    let value = '';
    try {
      if (typeof f.getText === 'function') value = f.getText() || '';
      else if (typeof f.isChecked === 'function') value = f.isChecked();
      else if (typeof f.getSelected === 'function') { const s = f.getSelected(); value = Array.isArray(s) ? (s[0] || '') : (s || ''); }
    } catch { /* empty */ }
    const kind = kindOf(f);
    return { name: f.getName(), kind, label: LABEL[kind], page, rect, options, value };
  });
}

const AR = /[\u0600-\u06FF]/;

/** Fill the given values and save; flatten turns fields into plain page content. */
export async function fillForm(tab, values, { flatten = false } = {}) {
  const doc = await loadDoc(tab);
  const form = doc.getForm();
  for (const [name, value] of Object.entries(values)) {
    let field;
    try { field = form.getField(name); } catch { continue; }
    try {
      const kind = kindOf(field);
      if (kind === 'text') field.setText(String(value));
      else if (kind === 'checkbox') { if (value) field.check(); else field.uncheck(); }
      else if (kind === 'choice') { if (value) field.select(String(value)); }
    } catch (e) { console.warn('field skipped', name, e?.message); }
  }
  // Arabic values are burned into the page with our own shaping engine: pdf-lib
  // writes field appearances without Arabic shaping, so a filled field would show
  // disconnected letters or .notdef boxes. Latin values keep their live field.
  const { drawTextLine } = await import('../pdf/arabicpdf.js');
  const fk = await import('../../vendor/pdf-lib/fontkit.es.min.js');
  doc.registerFontkit(fk.default || fk);
  const raw = await (await fetch(new URL('assets/fonts/pdf/Cairo-Regular.ttf', location.href))).arrayBuffer();
  const font = await doc.embedFont(raw, { subset: false });
  const pages = doc.getPages();
  let burned = 0;
  for (const [name, value] of Object.entries(values)) {
    if (!AR.test(String(value))) continue;
    let field;
    try { field = form.getField(name); } catch { continue; }
    const widget = field.acroField.getWidgets()[0];
    if (!widget) continue;
    const rect = widget.getRectangle();
    const idx = pages.findIndex((pg) => pg.ref === widget.P());
    if (idx < 0) continue;
    const pg = pages[idx];
    const size = Math.max(8, Math.min(12, rect.height * 0.55));
    drawTextLine(pg, font, String(value), {
      x: rect.x + rect.width - 5,
      y: rect.y + (rect.height - size) / 2 + size * 0.22,
      size,
      color: { type: 'RGB', red: 0.08, green: 0.1, blue: 0.14 },
      align: 'right',
    });
    try { form.removeField(field); burned++; } catch { /* keep the field if it cannot be removed */ }
  }
  try { form.updateFieldAppearances(font); } catch (e) { console.warn('appearance update skipped', e?.message); }
  if (flatten) form.flatten();
  const bytes = await doc.save();
  bytes.burnedFields = burned;
  return bytes;
}

export async function mount(root) {
  const tab = getTab();
  const wrap = h('div', { class: 'page' });
  root.append(wrap);
  wrap.append(h('div', { style: { marginBottom: '18px' } }, [
    h('h2', { style: { margin: '0 0 6px' }, text: 'النماذج' }),
    h('p', { class: 'small muted', style: { margin: '0' }, text: 'بتقرأ الحقول الحقيقية الموجودة في الملف (AcroForm) وبتعبّيها وتحفظها. مفيش حقول بتتخترع.' }),
  ]));
  if (!tab) {
    wrap.append(h('div', { class: 'card' }, [
      h('h3', { style: { margin: '0 0 6px' }, text: 'افتح ملف PDF فيه نموذج' }),
      h('p', { class: 'small muted', style: { margin: '0' }, text: 'التعبئة بتشتغل على المستند المفتوح في القارئ.' }),
    ]));
    return () => {};
  }

  const body = h('div', { class: 'card' });
  wrap.append(body);
  const status = h('div', { class: 'small muted', style: { marginTop: '10px' } });
  const flattenChk = h('input', { type: 'checkbox' });
  const saveBtn = h('button', { class: 'btn btn-primary', text: 'تعبئة وحفظ' });
  const dlBtn = h('button', { class: 'btn btn-primary', text: 'تنزيل الملف', style: { display: 'none' } });
  let outBytes = null;

  let fields = [];
  try { fields = await listFields(tab); } catch (e) { toastErr(e?.message || 'تعذر قراءة النموذج'); }

  if (!fields.length) {
    body.append(h('h3', { style: { margin: '0 0 6px' }, text: 'المستند مفيش فيه حقول نموذج' }),
      h('p', { class: 'small muted', style: { margin: '0' }, text: 'الملف ده مش فيه AcroForm، والتطبيق مش بيضيف حقول من عنده.' }));
    return () => {};
  }

  const inputs = new Map();
  body.append(h('div', { class: 'row', style: { gap: '10px', alignItems: 'center', marginBottom: '10px' } }, [
    h('span', { style: { display: 'inline-flex', width: '20px', height: '20px', color: 'var(--accent, #2563eb)' }, html: icon(ICONS.form || ICONS.file, 20) }),
    h('h3', { style: { margin: '0' }, text: `${fields.length} حقل في المستند` }),
  ]));

  for (const f of fields) {
    const label = h('span', { class: 'small', text: `${f.label}: ${f.name}${f.page ? ' (صفحة ' + f.page + ')' : ''}` });
    let input;
    if (f.kind === 'checkbox') input = h('input', { type: 'checkbox', checked: !!f.value });
    else if (f.options && f.options.length) input = h('select', { class: 'input' }, [h('option', { value: '', text: '— بدون —' }), ...f.options.map((o) => h('option', { value: o, text: o, selected: o === f.value }))]);
    else if (f.kind === 'other') input = h('span', { class: 'small muted', text: 'مش قابل للتعبئة من هنا' });
    else input = h('input', { class: 'input', value: f.value || '' });
    inputs.set(f.name, { field: f, input });
    body.append(h('div', { style: { display: 'grid', gap: '4px', marginBottom: '10px' } }, [label, input]));
  }

  body.append(h('div', { class: 'row', style: { gap: '10px', alignItems: 'center', marginTop: '6px' } }, [
    h('label', { class: 'small', style: { display: 'inline-flex', gap: '6px', alignItems: 'center' } }, [flattenChk, 'تسوية الحقول بعد التعبئة']),
    saveBtn, dlBtn,
  ]));
  body.append(status);

  saveBtn.onclick = async () => {
    if (saveBtn.disabled) return;
    saveBtn.disabled = true;
    const old = saveBtn.textContent;
    saveBtn.textContent = 'جاري الحفظ…';
    try {
      const values = {};
      for (const [name, { field, input }] of inputs) {
        if (field.kind === 'other') continue;
        values[name] = input.type === 'checkbox' ? input.checked : input.value;
      }
      outBytes = await fillForm(tab, values, { flatten: flattenChk.checked });
      status.textContent = `تم تعبئة ${Object.keys(values).length} حقل وحفظ الملف.`;
      dlBtn.style.display = 'inline-flex';
      toastOk('تم الحفظ');
    } catch (e) { toastErr(e?.message || 'فشل الحفظ'); } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = old;
    }
  };
  dlBtn.onclick = () => {
    if (!outBytes) return;
    download(new Blob([outBytes], { type: 'application/pdf' }), (tab.name || 'form').replace(/\.pdf$/i, '') + '-filled.pdf', 'application/pdf');
  };
  return () => {};
}
