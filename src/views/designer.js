// Page designer: build a document from scratch - page size, margins, text,
// images, shapes, page order - preview it, then export a real PDF with an
// embedded Arabic font. Every block is placed by the layout below, so what the
// preview shows is what the PDF gets.
import { h, download, pickFiles } from '../core/util.js';
import { toastOk, toastErr, toastWarn } from '../ui/toast.js';
import { promptText } from '../ui/dialog.js';
import { drawTextLine } from '../pdf/arabicpdf.js';

const SIZES = {
  A4: [595.28, 841.89],
  A5: [419.53, 595.28],
  B5: [498.9, 708.66],
  Letter: [612, 792],
};
const FONT_CSS = 'Cairo, Tajawal, sans-serif';
const LINE = 1.45;
const PREVIEW_W = 560;

const measure = document.createElement('canvas').getContext('2d');

function wrapText(text, size, maxW) {
  measure.font = `${size}px ${FONT_CSS}`;
  const out = [];
  for (const para of String(text).split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(''); continue; }
    let line = words[0];
    for (let i = 1; i < words.length; i++) {
      const next = line + ' ' + words[i];
      if (measure.measureText(next).width <= maxW) line = next;
      else { out.push(line); line = words[i]; }
    }
    out.push(line);
  }
  return out;
}

function pageDims(doc) {
  const [w, hh] = SIZES[doc.size] || SIZES.A4;
  return doc.orient === 'landscape' ? [hh, w] : [w, hh];
}

function box(doc) {
  const [pw, ph] = pageDims(doc);
  const m = doc.margin;
  return { pw, ph, x: m, y: m, w: pw - m * 2, h: ph - m * 2 };
}

function blockHeight(b, boxW) {
  if (b.type === 'text') return b.lines.length * b.size * LINE + b.size * 0.3;
  if (b.type === 'image') return b.h + 10;
  if (b.type === 'shape') return b.h + 12;
  return b.h;
}

function reflowBlock(b, boxW) {
  if (b.type === 'text') b.lines = wrapText(b.text, b.size, boxW);
  return b;
}

/* ---------- export ---------- */

function hexRgb(hex) {
  const m = String(hex || '#000000').match(/^#?([0-9a-f]{6})$/i);
  const n = m ? parseInt(m[1], 16) : 0;
  return { type: 'RGB', red: ((n >> 16) & 255) / 255, green: ((n >> 8) & 255) / 255, blue: (n & 255) / 255 };
}

export async function exportDesign(doc) {
  const { PDFDocument } = await import('../../vendor/pdf-lib/pdf-lib.esm.min.js');
  const fk = await import('../../vendor/pdf-lib/fontkit.es.min.js');
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fk.default || fk);
  const raw = await (await fetch(new URL('assets/fonts/pdf/Cairo-Regular.ttf', location.href))).arrayBuffer();
  const font = await pdf.embedFont(raw, { subset: false });
  const b = box(doc);
  for (const pg of doc.pages) {
    const page = pdf.addPage([b.pw, b.ph]);
    let y = b.y;
    for (const bl of pg.blocks) {
      if (bl.type === 'text') {
        for (const line of bl.lines) {
          if (!line.trim()) { y += bl.size * LINE; continue; }
          const x = bl.align === 'right' ? b.x + b.w : bl.align === 'center' ? b.x + b.w / 2 : b.x;
          drawTextLine(page, font, line, { x, y: b.ph - (y + bl.size * 0.86), size: bl.size, color: hexRgb(bl.color), align: bl.align });
          y += bl.size * LINE;
        }
        y += bl.size * 0.3;
      } else if (bl.type === 'image') {
        const img = /png/i.test(bl.mime) ? await pdf.embedPng(bl.bytes) : await pdf.embedJpg(bl.bytes);
        const x = bl.align === 'right' ? b.x + b.w - bl.w : bl.align === 'center' ? b.x + (b.w - bl.w) / 2 : b.x;
        page.drawImage(img, { x, y: b.ph - (y + bl.h), width: bl.w, height: bl.h });
        y += bl.h + 10;
      } else if (bl.type === 'shape') {
        if (bl.kind === 'rect') {
          page.drawRectangle({ x: b.x, y: b.ph - (y + bl.h), width: b.w, height: bl.h, borderColor: hexRgb(bl.color), borderWidth: 1, color: bl.fill ? hexRgb(bl.fill) : undefined });
        } else {
          page.drawLine({ start: { x: b.x, y: b.ph - y }, end: { x: b.x + b.w, y: b.ph - y }, thickness: bl.h || 1, color: hexRgb(bl.color) });
        }
        y += bl.h + 12;
      } else {
        y += bl.h;
      }
    }
  }
  return pdf.save();
}

/* ---------- view ---------- */

export async function mount(root) {
  const wrap = h('div', { class: 'page' });
  root.append(wrap);

  const doc = {
    size: 'A4',
    orient: 'portrait',
    margin: 56,
    pages: [{ blocks: [] }],
  };
  let cur = 0;

  const preview = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '18px', alignItems: 'center' } });
  const status = h('div', { class: 'small muted', style: { marginTop: '10px' } });
  const pageList = h('div', { class: 'small muted', style: { marginTop: '10px' } });
  const dlBtn = h('button', { class: 'btn btn-primary', text: 'تنزيل PDF', style: { display: 'none' } });
  let outBytes = null;

  const addBlock = (bl) => {
    const b = box(doc);
    reflowBlock(bl, b.w);
    doc.pages[cur].blocks.push(bl);
    outBytes = null;
    dlBtn.style.display = 'none';
    render();
  };

  const drawPage = (pg, idx) => {
    const b = box(doc);
    const scale = PREVIEW_W / b.pw;
    const canvas = h('canvas', { style: { width: PREVIEW_W + 'px', borderRadius: '8px', boxShadow: '0 6px 22px rgba(15,23,42,.16)', background: '#fff' } });
    canvas.width = Math.round(b.pw * scale);
    canvas.height = Math.round(b.ph * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);
    // margin guide
    ctx.strokeStyle = 'rgba(29,78,216,.18)';
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(b.x, b.y, b.w, b.h);
    ctx.setLineDash([]);
    let y = b.y;
    for (const bl of pg.blocks) {
      if (bl.type === 'text') {
        ctx.fillStyle = bl.color;
        ctx.textBaseline = 'alphabetic';
        ctx.direction = 'rtl';
        for (const line of bl.lines) {
          if (line.trim()) {
            ctx.font = `${bl.size}px ${FONT_CSS}`;
            ctx.textAlign = bl.align === 'right' ? 'right' : bl.align === 'center' ? 'center' : 'left';
            const x = bl.align === 'right' ? b.x + b.w : bl.align === 'center' ? b.x + b.w / 2 : b.x;
            ctx.fillText(line, x, y + bl.size * 0.86);
          }
          y += bl.size * LINE;
        }
        y += bl.size * 0.3;
      } else if (bl.type === 'image' && bl.imgEl) {
        const x = bl.align === 'right' ? b.x + b.w - bl.w : bl.align === 'center' ? b.x + (b.w - bl.w) / 2 : b.x;
        ctx.drawImage(bl.imgEl, x, y, bl.w, bl.h);
        y += bl.h + 10;
      } else if (bl.type === 'shape') {
        if (bl.kind === 'rect') {
          if (bl.fill) { ctx.fillStyle = bl.fill; ctx.fillRect(b.x, y, b.w, bl.h); }
          ctx.strokeStyle = bl.color; ctx.lineWidth = 1; ctx.strokeRect(b.x, y, b.w, bl.h);
        } else {
          ctx.strokeStyle = bl.color; ctx.lineWidth = bl.h || 1;
          ctx.beginPath(); ctx.moveTo(b.x, y); ctx.lineTo(b.x + b.w, y); ctx.stroke();
        }
        y += bl.h + 12;
      } else {
        y += bl.h;
      }
    }
    if (y > b.y + b.h + 1) {
      ctx.fillStyle = 'rgba(185,28,28,.9)';
      ctx.font = `12px ${FONT_CSS}`;
      ctx.textAlign = 'center';
      ctx.fillText('المحتوى تعدّى الهامش السفلي — زوّد صفحة', b.pw / 2, b.ph - 18);
    }
    const holder = h('div', { style: { position: 'relative', display: 'inline-block' } }, [canvas]);
    if (idx === cur) holder.style.outline = '2px solid #1d4ed8';
    const head = h('div', { class: 'row', style: { gap: '6px', alignItems: 'center', justifyContent: 'center', marginBottom: '6px' } }, [
      h('span', { class: 'small', text: `صفحة ${idx + 1} من ${doc.pages.length}` }),
      h('button', { class: 'btn btn-sm', text: '◀', title: 'قدّم', onclick: () => { if (idx > 0) { const [p] = doc.pages.splice(idx, 1); doc.pages.splice(idx - 1, 0, p); cur = idx - 1; outBytes = null; render(); } } }),
      h('button', { class: 'btn btn-sm', text: '▶', title: 'أخّر', onclick: () => { if (idx < doc.pages.length - 1) { const [p] = doc.pages.splice(idx, 1); doc.pages.splice(idx + 1, 0, p); cur = idx + 1; outBytes = null; render(); } } }),
      h('button', { class: 'btn btn-sm', text: 'حذف الصفحة', onclick: () => { if (doc.pages.length === 1) return toastWarn('لازم تفضل صفحة واحدة على الأقل'); doc.pages.splice(idx, 1); cur = Math.max(0, cur - 1); outBytes = null; render(); } }),
    ]);
    return h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center' } }, [head, holder]);
  };

  const render = () => {
    preview.innerHTML = '';
    doc.pages.forEach((pg, i) => preview.append(drawPage(pg, i)));
    const b = box(doc);
    const used = doc.pages[cur].blocks.reduce((a, bl) => a + blockHeight(bl, b.w), 0);
    status.textContent = `${SIZES[doc.size] ? doc.size : 'مخصص'} ${doc.orient === 'portrait' ? 'طولي' : 'عرضي'} · هامش ${doc.margin}pt · مساحة المحتوى ${Math.round(b.w)}×${Math.round(b.h)}pt · مستخدم في الصفحة الحالية ${Math.round(used)}pt`;
    pageList.innerHTML = '';
    doc.pages[cur].blocks.forEach((bl, i) => {
      const label = bl.type === 'text' ? 'نص: ' + bl.text.slice(0, 30) : bl.type === 'image' ? 'صورة' : bl.type === 'shape' ? (bl.kind === 'rect' ? 'مستطيل' : 'خط') : 'مسافة';
      pageList.append(h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', padding: '3px 0' } }, [
        h('span', { text: `${i + 1}. ${label}` }),
        h('button', { class: 'btn btn-sm', text: '▲', onclick: () => { if (i > 0) { const [x] = doc.pages[cur].blocks.splice(i, 1); doc.pages[cur].blocks.splice(i - 1, 0, x); outBytes = null; render(); } } }),
        h('button', { class: 'btn btn-sm', text: '▼', onclick: () => { if (i < doc.pages[cur].blocks.length - 1) { const [x] = doc.pages[cur].blocks.splice(i, 1); doc.pages[cur].blocks.splice(i + 1, 0, x); outBytes = null; render(); } } }),
        h('button', { class: 'btn btn-sm', text: 'حذف', onclick: () => { doc.pages[cur].blocks.splice(i, 1); outBytes = null; render(); } }),
      ]));
    });
  };

  /* ---------- controls ---------- */

  const sizeSel = h('select', { class: 'input', style: { maxWidth: '120px' } }, Object.keys(SIZES).map((k) => h('option', { value: k, text: k, selected: k === doc.size })));
  sizeSel.onchange = () => { doc.size = sizeSel.value; outBytes = null; render(); };

  const orientSel = h('select', { class: 'input', style: { maxWidth: '130px' } }, [
    h('option', { value: 'portrait', text: 'طولي' }),
    h('option', { value: 'landscape', text: 'عرضي' }),
  ]);
  orientSel.onchange = () => { doc.orient = orientSel.value; outBytes = null; render(); };

  const marginInput = h('input', { class: 'input', type: 'number', min: '0', max: '200', value: '56', style: { maxWidth: '90px' } });
  marginInput.onchange = () => { doc.margin = Math.max(0, Math.min(200, Number(marginInput.value) || 0)); outBytes = null; render(); };

  const addPageBtn = h('button', { class: 'btn btn-sm', text: 'صفحة جديدة' });
  addPageBtn.onclick = () => { doc.pages.splice(cur + 1, 0, { blocks: [] }); cur += 1; outBytes = null; render(); };

  const textBtn = h('button', { class: 'btn btn-sm', text: 'إضافة نص' });
  textBtn.onclick = async () => {
    const txt = await promptText({ title: 'إضافة نص', label: 'النص (Enter = سطر جديد)', value: '', multiline: true });
    if (txt == null || !txt.trim()) return;
    const size = Number(await promptText({ title: 'حجم الخط', label: 'الحجم بالنقطة (مثال 18)', value: '18' })) || 18;
    addBlock({ type: 'text', text: txt, size, color: '#111827', align: /[\u0600-\u06FF]/.test(txt) ? 'right' : 'left', lines: [] });
  };

  const imgBtn = h('button', { class: 'btn btn-sm', text: 'إضافة صورة' });
  imgBtn.onclick = async () => {
    const [file] = await pickFiles({ accept: 'image/png,image/jpeg', multiple: false });
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const b = box(doc);
    const w = Math.min(b.w, img.naturalWidth * 0.75);
    addBlock({ type: 'image', bytes: new Uint8Array(await file.arrayBuffer()), mime: file.type, imgEl: img, w, h: (img.naturalHeight / img.naturalWidth) * w, align: 'center' });
  };

  const rectBtn = h('button', { class: 'btn btn-sm', text: 'مستطيل' });
  rectBtn.onclick = () => addBlock({ type: 'shape', kind: 'rect', h: 60, color: '#1d4ed8', fill: null });

  const lineBtn = h('button', { class: 'btn btn-sm', text: 'خط فاصل' });
  lineBtn.onclick = () => addBlock({ type: 'shape', kind: 'line', h: 1, color: '#94a3b8' });

  const gapBtn = h('button', { class: 'btn btn-sm', text: 'مسافة' });
  gapBtn.onclick = () => addBlock({ type: 'gap', h: 18 });

  const exportBtn = h('button', { class: 'btn btn-primary', text: 'تصدير PDF' });
  exportBtn.onclick = async () => {
    if (exportBtn.disabled) return;
    exportBtn.disabled = true;
    const old = exportBtn.textContent;
    exportBtn.textContent = 'جاري التصدير…';
    try {
      outBytes = await exportDesign(doc);
      status.textContent = `تم بناء ${doc.pages.length} صفحة، ${outBytes.length} بايت.`;
      dlBtn.style.display = 'inline-flex';
      toastOk('تم تصدير PDF');
    } catch (e) { console.error(e); toastErr(e?.message || 'فشل التصدير'); } finally {
      exportBtn.disabled = false;
      exportBtn.textContent = old;
    }
  };
  dlBtn.onclick = () => { if (outBytes) download(new Blob([outBytes], { type: 'application/pdf' }), 'design.pdf', 'application/pdf'); };

  wrap.append(h('div', { class: 'card' }, [
    h('h2', { style: { margin: '0 0 6px' }, text: 'مصمم الصفحات' }),
    h('p', { class: 'small muted', style: { margin: '0 0 12px' }, text: 'ابنِ مستند من الصفر: مقاس الصفحة والهامش، نص عربي بخط Cairo، صور، مستطيلات وخطوط، ترتيب الصفحات، ثم تصدير PDF نصي حقيقي. المعاينة هي نفس التخطيط اللي بيتصدّر.' }),
    h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', alignItems: 'center' } }, [sizeSel, orientSel, marginInput, addPageBtn, textBtn, imgBtn, rectBtn, lineBtn, gapBtn, exportBtn, dlBtn]),
    h('div', { style: { display: 'flex', gap: '20px', alignItems: 'flex-start', marginTop: '16px', flexWrap: 'wrap' } }, [
      h('div', { style: { flex: '1 1 320px', minWidth: '300px' } }, [h('h3', { style: { margin: '0 0 6px' }, text: 'الصفحات' }), preview]),
      h('div', { style: { flex: '0 0 240px' } }, [h('h3', { style: { margin: '0 0 6px' }, text: 'عناصر الصفحة الحالية' }), pageList]),
    ]),
    status,
  ]));

  render();
  return () => {};
}
