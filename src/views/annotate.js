// Annotate: highlight regions, drop text notes and stamps on a page, then
// flatten everything into a new PDF that any reader shows.
import { h, download } from '../core/util.js';
import { getTab } from '../core/store.js';
import { toastOk, toastErr, toastWarn } from '../ui/toast.js';
import { ICONS, icon } from '../ui/states.js';
import { promptText } from '../ui/dialog.js';
import { renderPageBitmap } from '../pdf/raster.js';

const PALETTE = ['#fde047', '#86efac', '#93c5fd', '#fca5a5', '#d8b4fe'];

function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return { type: 'RGB', red: ((n >> 16) & 255) / 255, green: ((n >> 8) & 255) / 255, blue: (n & 255) / 255 };
}

/** Flatten annotations into a copy of the document. */
export async function applyAnnotations(tab, annotations, { onProgress } = {}) {
  const { PDFDocument, rgb } = await import('../../vendor/pdf-lib/pdf-lib.esm.min.js');
  const fk = await import('../../vendor/pdf-lib/fontkit.es.min.js');
  const { drawTextLine } = await import('../pdf/arabicpdf.js');
  const doc = await PDFDocument.load(tab.bytes.slice(0));
  doc.registerFontkit(fk.default || fk);
  const raw = await (await fetch(new URL('assets/fonts/pdf/Cairo-Regular.ttf', location.href))).arrayBuffer();
  const font = await doc.embedFont(raw, { subset: false });
  const pages = doc.getPages();
  for (let i = 0; i < pages.length; i++) {
    onProgress?.(i + 1, pages.length);
    const page = pages[i];
    const H = page.getHeight();
    for (const a of annotations.filter((x) => x.page === i + 1)) {
      const c = hexToRgb(a.color);
      if (a.type === 'highlight') {
        page.drawRectangle({ x: a.x, y: H - a.y - a.h, width: a.w, height: a.h, color: c, opacity: 0.38 });
      } else if (a.type === 'box') {
        page.drawRectangle({ x: a.x, y: H - a.y - a.h, width: a.w, height: a.h, borderColor: c, borderWidth: 1.5 });
      } else if (a.type === 'note') {
        // A note always gets its own opaque plate, so it stays readable even when
        // it sits on top of existing text.
        const size = 12;
        const pad = 5;
        const textW = font.widthOfTextAtSize(a.text || '', size);
        const boxW = Math.max(a.w, textW + pad * 2);
        const boxH = Math.max(a.h, size + pad * 2);
        page.drawRectangle({ x: a.x, y: H - a.y - boxH, width: boxW, height: boxH, color: rgb(1, 1, 1), opacity: 0.94, borderColor: c, borderWidth: 1.2 });
        drawTextLine(page, font, a.text || '', { x: a.x + boxW - pad, y: H - a.y - size - pad + 1, size, color: { type: 'RGB', red: 0.1, green: 0.1, blue: 0.12 }, align: 'right' });
      } else if (a.type === 'stamp') {
        page.drawRectangle({ x: a.x, y: H - a.y - a.h, width: a.w, height: a.h, borderColor: c, borderWidth: 1.5, color: c, opacity: 0.18 });
        const size = Math.min(18, Math.max(10, a.h * 0.5));
        drawTextLine(page, font, a.text || '', { x: a.x + a.w - 6, y: H - a.y - size - 3, size, color: { type: 'RGB', red: 0.1, green: 0.1, blue: 0.12 }, align: 'right' });
      }
    }
  }
  return doc.save();
}

export async function mount(root) {
  const tab = getTab();
  const wrap = h('div', { class: 'page' });
  root.append(wrap);
  wrap.append(h('div', { style: { marginBottom: '18px' } }, [
    h('h2', { style: { margin: '0 0 6px' }, text: 'التعليقات والتظليل' }),
    h('p', { class: 'small muted', style: { margin: '0' }, text: 'اسحب على الصفحة عشان تحدد منطقة، اختار النوع واللون، وبعدين ثبّت التعليقات في ملف PDF جديد.' }),
  ]));
  if (!tab) {
    wrap.append(h('div', { class: 'card' }, [
      h('h3', { style: { margin: '0 0 6px' }, text: 'افتح ملف PDF الأول' }),
      h('p', { class: 'small muted', style: { margin: '0' }, text: 'التعليقات بتتحفظ فوق المستند المفتوح في القارئ.' }),
    ]));
    return () => {};
  }

  const annotations = [];
  let pageNum = 1;
  let color = PALETTE[0];
  let mode = 'highlight';
  const scale = 1.3;

  const canvas = h('canvas', { style: { borderRadius: '10px', boxShadow: '0 6px 24px rgba(15,23,42,.14)', cursor: 'crosshair', maxWidth: '100%' } });
  const stage = h('div', { style: { position: 'relative', display: 'inline-block', marginTop: '10px' } }, [canvas]);
  const list = h('div', { class: 'small muted', style: { marginTop: '10px' } });
  const pageLabel = h('span', { class: 'small muted' });
  const status = h('div', { class: 'small muted', style: { marginTop: '8px' } });
  const dlBtn = h('button', { class: 'btn btn-primary', text: 'تنزيل PDF بالتعليقات', style: { display: 'none' } });
  let outBytes = null;

  const paint = () => {
    const items = annotations.filter((a) => a.page === pageNum);
    const ctx = canvas.getContext('2d');
    for (const a of items) {
      ctx.save();
      ctx.globalAlpha = a.type === 'highlight' ? 0.38 : 0.9;
      ctx.fillStyle = a.color;
      ctx.strokeStyle = a.color;
      ctx.lineWidth = 1.5;
      if (a.type === 'highlight') ctx.fillRect(a.x, a.y, a.w, a.h);
      else {
        ctx.strokeRect(a.x, a.y, a.w, a.h);
        if (a.type === 'stamp') { ctx.globalAlpha = 0.18; ctx.fillRect(a.x, a.y, a.w, a.h); }
        if (a.type === 'note') { ctx.globalAlpha = 0.94; ctx.fillStyle = '#ffffff'; ctx.fillRect(a.x, a.y, Math.max(a.w, 60), Math.max(a.h, 22)); ctx.globalAlpha = 1; ctx.strokeStyle = a.color; ctx.strokeRect(a.x, a.y, Math.max(a.w, 60), Math.max(a.h, 22)); ctx.fillStyle = '#111827'; }
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#111827';
        ctx.font = `${a.type === 'stamp' ? Math.min(18, Math.max(10, a.h * 0.5)) : 12}px Cairo, sans-serif`;
        ctx.textAlign = 'right';
        ctx.direction = 'rtl';
        ctx.fillText(a.text || '', a.x + a.w - 4, a.y + (a.type === 'stamp' ? a.h * 0.6 : 14));
      }
      ctx.restore();
    }
  };

  const render = async () => {
    const page = await tab.pdfjsDoc.getPage(pageNum);
    const vp = page.getViewport({ scale });
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height);
    await renderPageBitmap(page, vp, canvas, { background: '#ffffff' }).promise;
    paint();
    pageLabel.textContent = `صفحة ${pageNum} من ${tab.numPages}`;
  };

  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    const r = canvas.getBoundingClientRect();
    drag = { x: (e.clientX - r.left) * (canvas.width / r.width), y: (e.clientY - r.top) * (canvas.height / r.height) };
  });
  canvas.addEventListener('pointerup', async (e) => {
    if (!drag) return;
    const r = canvas.getBoundingClientRect();
    const x2 = (e.clientX - r.left) * (canvas.width / r.width);
    const y2 = (e.clientY - r.top) * (canvas.height / r.height);
    const box = { x: Math.min(drag.x, x2), y: Math.min(drag.y, y2), w: Math.abs(x2 - drag.x), h: Math.abs(y2 - drag.y) };
    drag = null;
    if (box.w < 6 || box.h < 6) return;
    // canvas pixels -> PDF points
    const a = { page: pageNum, type: mode, color, x: box.x / scale, y: box.y / scale, w: box.w / scale, h: box.h / scale };
    if (mode === 'note' || mode === 'stamp') {
      const text = await promptText({ title: mode === 'stamp' ? 'نص الختم' : 'نص الملاحظة', label: 'اكتب النص', value: mode === 'stamp' ? 'معتمد' : '' });
      if (!text) return;
      a.text = text;
    }
    annotations.push(a);
    paint();
    updateList();
  });

  const updateList = () => {
    list.innerHTML = '';
    if (!annotations.length) { list.textContent = 'مفيش تعليقات لسه. اسحب على الصفحة.'; return; }
    const names = { highlight: 'تظليل', box: 'إطار', note: 'ملاحظة', stamp: 'ختم' };
    annotations.forEach((a, i) => {
      list.append(h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', padding: '4px 0' } }, [
        h('span', { style: { width: '12px', height: '12px', borderRadius: '3px', background: a.color, display: 'inline-block' } }),
        h('span', { text: `${names[a.type]} — صفحة ${a.page}${a.text ? ': ' + a.text : ''}` }),
        h('button', { class: 'btn btn-sm', text: 'حذف', onclick: () => { annotations.splice(i, 1); paint(); updateList(); } }),
      ]));
    });
  };

  const typeSel = h('select', { class: 'input', style: { maxWidth: '170px' } }, [
    h('option', { value: 'highlight', text: 'تظليل' }),
    h('option', { value: 'box', text: 'إطار' }),
    h('option', { value: 'note', text: 'ملاحظة نصية' }),
    h('option', { value: 'stamp', text: 'ختم' }),
  ]);
  typeSel.onchange = () => { mode = typeSel.value; };

  const swatches = h('div', { class: 'row', style: { gap: '6px' } }, PALETTE.map((c) => h('button', {
    style: { width: '24px', height: '24px', borderRadius: '6px', background: c, border: '1px solid rgba(15,23,42,.15)', cursor: 'pointer' },
    onclick: () => { color = c; },
  })));

  const prevBtn = h('button', { class: 'btn btn-sm', text: 'السابقة' });
  const nextBtn = h('button', { class: 'btn btn-sm', text: 'التالية' });
  prevBtn.onclick = () => { if (pageNum > 1) { pageNum--; render(); } };
  nextBtn.onclick = () => { if (pageNum < tab.numPages) { pageNum++; render(); } };

  const applyBtn = h('button', { class: 'btn btn-primary', text: 'تثبيت التعليقات' });
  applyBtn.onclick = async () => {
    if (!annotations.length) return toastWarn('ضيف تعليق واحد على الأقل');
    if (applyBtn.disabled) return;
    applyBtn.disabled = true;
    const old = applyBtn.textContent;
    applyBtn.textContent = 'جاري التثبيت…';
    try {
      outBytes = await applyAnnotations(tab, annotations, { onProgress: (n, t) => { status.textContent = `صفحة ${n} من ${t}…`; } });
      status.textContent = `تم تثبيت ${annotations.length} تعليق في ${tab.numPages} صفحة.`;
      dlBtn.style.display = 'inline-flex';
      toastOk('تم التثبيت');
    } catch (e) { toastErr(e?.message || 'فشل التثبيت'); } finally {
      applyBtn.disabled = false;
      applyBtn.textContent = old;
    }
  };
  dlBtn.onclick = () => {
    if (!outBytes) return;
    download(new Blob([outBytes], { type: 'application/pdf' }), (tab.name || 'document').replace(/\.pdf$/i, '') + '-annotated.pdf', 'application/pdf');
  };

  wrap.append(h('div', { class: 'card' }, [
    h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', alignItems: 'center' } }, [
      typeSel, swatches, prevBtn, nextBtn, pageLabel, applyBtn, dlBtn,
    ]),
    stage,
    status,
    list,
    h('p', { class: 'small muted', style: { marginTop: '12px' }, text: 'التعليقات بتترسم فوق الصفحة وبتتثبّت كأشكال حقيقية في الملف. مش بتتحوّل لملاحظات تفاعلية (comments) في Acrobat.' }),
  ]));
  updateList();
  await render();
  return () => {};
}
