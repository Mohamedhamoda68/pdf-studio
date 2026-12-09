// Compress: rebuild the document with re-encoded page images at a chosen DPI
// and JPEG quality. Honest about what it costs: text stops being selectable.
import { h, download } from '../core/util.js';
import { getTab } from '../core/store.js';
import { toastOk, toastErr, toastWarn } from '../ui/toast.js';
import { ICONS, icon } from '../ui/states.js';
import { renderPageBitmap } from '../pdf/raster.js';

const kb = (n) => (n < 1024 * 1024 ? (n / 1024).toFixed(0) + ' كيلوبايت' : (n / 1024 / 1024).toFixed(2) + ' ميجابايت');

export async function compressPdf(tab, { dpi = 110, quality = 0.7, grayscale = false, onProgress } = {}) {
  const { PDFDocument } = await import('../../vendor/pdf-lib/pdf-lib.esm.min.js');
  const doc = await PDFDocument.create();
  for (let n = 1; n <= tab.numPages; n++) {
    onProgress?.(n, tab.numPages);
    const page = await tab.pdfjsDoc.getPage(n);
    const base = page.getViewport({ scale: 1, rotation: tab.rotation || 0 });
    const vp = page.getViewport({ scale: dpi / 72, rotation: tab.rotation || 0 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height);
    await renderPageBitmap(page, vp, canvas, { background: "#ffffff" }).promise;
    let out = canvas;
    if (grayscale) {
      const g = document.createElement('canvas');
      g.width = canvas.width; g.height = canvas.height;
      const gctx = g.getContext('2d');
      gctx.filter = 'grayscale(1)';
      gctx.drawImage(canvas, 0, 0);
      out = g;
    }
    const blob = await new Promise((res) => out.toBlob(res, 'image/jpeg', quality));
    const img = await doc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
    const p = doc.addPage([base.width, base.height]);
    p.drawImage(img, { x: 0, y: 0, width: base.width, height: base.height });
    canvas.width = canvas.height = 1;
  }
  return doc.save();
}

export async function mount(root) {
  const tab = getTab();
  const wrap = h('div', { class: 'page' });
  root.append(wrap);
  wrap.append(h('div', { style: { marginBottom: '18px' } }, [
    h('h2', { style: { margin: '0 0 6px' }, text: 'الضغط والتحسين' }),
    h('p', { class: 'small muted', style: { margin: '0' }, text: 'إعادة بناء المستند بصور مضغوطة. الحجم بيقل، بس النص بعدها مش قابل للبحث ولا للنسخ.' }),
  ]));

  if (!tab) {
    wrap.append(h('div', { class: 'card' }, [
      h('h3', { style: { margin: '0 0 6px' }, text: 'افتح ملف PDF الأول' }),
      h('p', { class: 'small muted', style: { margin: '0' }, text: 'الضغط بيشتغل على المستند المفتوح في القارئ.' }),
    ]));
    return () => {};
  }

  const dpiSel = h('select', { class: 'input', style: { maxWidth: '180px' } }, [
    h('option', { value: '72', text: '72 DPI (أصغر حجم)' }),
    h('option', { value: '110', text: '110 DPI (متوازن)', selected: true }),
    h('option', { value: '150', text: '150 DPI (أعلى جودة)' }),
  ]);
  const qSel = h('select', { class: 'input', style: { maxWidth: '160px' } }, [
    h('option', { value: '0.5', text: 'جودة 50%' }),
    h('option', { value: '0.7', text: 'جودة 70%', selected: true }),
    h('option', { value: '0.85', text: 'جودة 85%' }),
  ]);
  const grayChk = h('input', { type: 'checkbox' });
  const result = h('div', { class: 'small muted', style: { marginTop: '10px' }, text: '' });
  const dlBtn = h('button', { class: 'btn btn-primary', text: 'تنزيل الملف المضغوط', style: { display: 'none' } });
  let outBytes = null;

  const runBtn = h('button', { class: 'btn btn-primary', text: 'اضغط المستند' });
  runBtn.onclick = async () => {
    if (runBtn.disabled) return;
    runBtn.disabled = true;
    const old = runBtn.textContent;
    runBtn.textContent = 'جاري الضغط…';
    try {
      const bytes = await compressPdf(tab, {
        dpi: Number(dpiSel.value),
        quality: Number(qSel.value),
        grayscale: grayChk.checked,
        onProgress: (n, total) => { result.textContent = `صفحة ${n} من ${total}…`; },
      });
      outBytes = bytes;
      const before = tab.bytes.byteLength;
      const after = bytes.byteLength;
      const pct = Math.round((1 - after / before) * 100);
      result.textContent = `الأصلي ${kb(before)} ← الناتج ${kb(after)} (${pct > 0 ? 'أصغر بـ ' + pct + '%' : 'أكبر بـ ' + Math.abs(pct) + '%'})`;
      dlBtn.style.display = 'inline-flex';
      if (pct <= 0) toastWarn('الملف ده مش بيصغر بالطريقة دي: جرّب دقة أو جودة أقل');
      else toastOk('تم الضغط');
    } catch (e) {
      toastErr(e?.message || 'فشل الضغط');
    } finally {
      runBtn.disabled = false;
      runBtn.textContent = old;
    }
  };
  dlBtn.onclick = () => {
    if (!outBytes) return;
    download(new Blob([outBytes], { type: 'application/pdf' }), (tab.name || 'document').replace(/\.pdf$/i, '') + '-compressed.pdf', 'application/pdf');
  };

  wrap.append(h('div', { class: 'card' }, [
    h('div', { class: 'row', style: { gap: '10px', alignItems: 'center' } }, [
      h('span', { style: { display: 'inline-flex', width: '20px', height: '20px', color: 'var(--accent, #2563eb)' }, html: icon(ICONS.compress || ICONS.file, 20) }),
      h('h3', { style: { margin: '0' }, text: 'إعدادات الضغط' }),
    ]),
    h('p', { class: 'small muted', style: { margin: '6px 0 12px' }, text: `المستند: ${tab.name} (${tab.numPages} صفحة، ${kb(tab.bytes.byteLength)})` }),
    h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', alignItems: 'center' } }, [
      dpiSel, qSel,
      h('label', { class: 'small', style: { display: 'inline-flex', gap: '6px', alignItems: 'center' } }, [grayChk, 'تدرج رمادي']),
      runBtn,
    ]),
    result,
    h('div', { style: { marginTop: '10px' } }, [dlBtn]),
    h('p', { class: 'small muted', style: { marginTop: '14px' }, text: 'الطريقة: كل صفحة بتترسم من جديد كصورة JPEG بالدقة والجودة اللي تختارها، فالملف بيصغر لكن النص بيتحول لصورة. الضغط اللي بيحافظ على النص متجه (vector) لسه مش منفّذ.' }),
  ]));

  return () => {};
}
