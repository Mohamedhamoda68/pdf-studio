// Convert: images -> PDF, PDF -> images (ZIP), Word -> PDF, PDF -> Word.
// Every action here does real work on real bytes; nothing is a stub.
import { h, pickFiles, download } from '../core/util.js';
import { getTab } from '../core/store.js';
import { toastOk, toastErr, toastWarn } from '../ui/toast.js';
import { ICONS, icon } from '../ui/states.js';
import { wrapLine } from '../pdf/exportpdf.js';
import { drawTextLine } from '../pdf/arabicpdf.js';
import { lineText } from '../pdf/textutil.js';

const A4 = [595.28, 841.89];
const AR_RE = /[\u0600-\u06FF]/;

async function pdfLib() {
  const pdf = await import('../../vendor/pdf-lib/pdf-lib.esm.min.js');
  const fk = await import('../../vendor/pdf-lib/fontkit.es.min.js');
  return { pdf, fk: fk.default || fk };
}

let fontBytes = null;
async function arabicFont(doc, weight = 400) {
  if (!fontBytes) {
    fontBytes = (async () => {
      const get = (f) => fetch(new URL('assets/fonts/pdf/' + f, location.href)).then((r) => r.arrayBuffer());
      const [r, b] = await Promise.all([get('Cairo-Regular.ttf'), get('Cairo-Bold.ttf')]);
      return { 400: r, 600: b };
    })();
  }
  const raw = (await fontBytes)[weight >= 600 ? 600 : 400];
  return doc.embedFont(raw, { subset: false });
}

async function imageBytes(file) {
  if (/image\/(png|jpeg)/.test(file.type)) return { bytes: new Uint8Array(await file.arrayBuffer()), kind: file.type === 'image/png' ? 'png' : 'jpg' };
  // webp/gif/bmp: normalise through a canvas
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.92));
    return { bytes: new Uint8Array(await blob.arrayBuffer()), kind: 'jpg', w: c.width, h: c.height };
  } finally { URL.revokeObjectURL(url); }
}

/* ---------- images -> PDF ---------- */
export async function imagesToPdf(files, { fit = 'auto', margin = 0, onProgress } = {}) {
  const { pdf, fk } = await pdfLib();
  const doc = await pdf.PDFDocument.create();
  doc.registerFontkit(fk);
  for (let i = 0; i < files.length; i++) {
    onProgress?.(i + 1, files.length);
    const { bytes, kind } = await imageBytes(files[i]);
    const img = kind === 'png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
    let pw = img.width;
    let ph = img.height;
    if (fit === 'a4') { pw = A4[0]; ph = A4[1]; }
    const page = doc.addPage([pw, ph]);
    let w = img.width;
    let h = img.height;
    if (fit === 'a4') {
      const boxW = pw - margin * 2;
      const boxH = ph - margin * 2;
      const s = Math.min(boxW / w, boxH / h);
      w = w * s; h = h * s;
    }
    page.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  }
  return doc.save();
}

/* ---------- PDF -> images (ZIP) ---------- */
async function renderPage(tab, num, dpi) {
  const page = await tab.pdfjsDoc.getPage(num);
  const vp = page.getViewport({ scale: dpi / 72, rotation: tab.rotation || 0 });
  const c = document.createElement('canvas');
  c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return c;
}

export async function pdfToImages(tab, { dpi = 150, fmt = 'png', onProgress } = {}) {
  await import('../../vendor/jszip/jszip.min.js');
  const JSZip = window.JSZip;
  if (!JSZip) throw new Error('JSZip لم يتم تحميله');
  const zip = new JSZip();
  for (let n = 1; n <= tab.numPages; n++) {
    onProgress?.(n, tab.numPages);
    const canvas = await renderPage(tab, n, dpi);
    const blob = await new Promise((res) => canvas.toBlob(res, fmt === 'jpg' ? 'image/jpeg' : 'image/png', 0.9));
    zip.file(`page-${String(n).padStart(3, '0')}.${fmt}`, blob);
  }
  return zip.generateAsync({ type: 'blob' });
}

/* ---------- Word -> PDF (text layout) ---------- */
function blocksFromHtml(html) {
  const holder = document.createElement('div');
  holder.innerHTML = html;
  const blocks = [];
  const push = (kind, text) => {
    const clean = (text || '').replace(/\s+/g, ' ').trim();
    if (clean) blocks.push({ kind, text: clean });
  };
  const walk = (node) => {
    for (const el of node.children) {
      const tag = el.tagName.toLowerCase();
      if (/^h[1-3]$/.test(tag)) push('h' + tag[1], el.textContent);
      else if (tag === 'p') push('p', el.textContent);
      else if (tag === 'li') push('li', el.textContent);
      else if (tag === 'table') {
        for (const tr of el.querySelectorAll('tr')) push('p', Array.from(tr.children).map((td) => td.textContent.trim()).join(' | '));
      } else if (['ul', 'ol', 'div', 'blockquote', 'section'].includes(tag)) walk(el);
      else push('p', el.textContent);
    }
  };
  walk(holder);
  return blocks;
}

export async function docxToPdf(file, { onProgress } = {}) {
  await import('../../vendor/mammoth/mammoth.browser.min.js');
  const mammoth = window.mammoth;
  if (!mammoth) throw new Error('mammoth لم يتم تحميله');
  const buf = await file.arrayBuffer();
  const { value: html, messages } = await mammoth.convertToHtml({ arrayBuffer: buf });
  const blocks = blocksFromHtml(html);
  if (!blocks.length) throw new Error('المستند فاضي أو مش مقروء');
  const { pdf, fk } = await pdfLib();
  const doc = await pdf.PDFDocument.create();
  doc.registerFontkit(fk);
  const font = await arabicFont(doc, 400);
  const bold = await arabicFont(doc, 600);
  const margin = 56;
  const maxW = A4[0] - margin * 2;
  let page = doc.addPage(A4);
  let y = A4[1] - margin;
  const newPage = () => { page = doc.addPage(A4); y = A4[1] - margin; };
  for (const b of blocks) {
    const size = b.kind === 'h1' ? 20 : b.kind === 'h2' ? 16 : b.kind === 'h3' ? 14 : 12;
    const lh = size * 1.6;
    const text = b.kind === 'li' ? '• ' + b.text : b.text;
    const lines = wrapLine(font, text, size, maxW);
    for (const line of lines) {
      if (y - lh < margin) newPage();
      const rtl = AR_RE.test(line);
      drawTextLine(page, b.kind.startsWith('h') ? bold : font, line, {
        x: rtl ? A4[0] - margin : margin,
        y: y - size,
        size,
        color: b.kind.startsWith('h') ? { type: 'RGB', red: 0.08, green: 0.12, blue: 0.2 } : { type: 'RGB', red: 0.13, green: 0.15, blue: 0.19 },
        align: rtl ? 'right' : 'left',
      });
      y -= lh;
    }
    y -= lh * 0.25;
    onProgress?.(blocks.indexOf(b) + 1, blocks.length);
  }
  return { bytes: await doc.save(), warnings: (messages || []).length };
}

/* ---------- PDF -> Word ---------- */
export async function pdfToDocx(tab, { onProgress } = {}) {
  await import('../../vendor/docx/docx.iife.js');
  const docx = window.docx;
  if (!docx) throw new Error('docx لم يتم تحميله');
  const paras = [];
  for (let n = 1; n <= tab.numPages; n++) {
    onProgress?.(n, tab.numPages);
    const page = await tab.pdfjsDoc.getPage(n);
    const tc = await page.getTextContent();
    const byLine = new Map();
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const key = Math.round(it.transform[5] / 3);
      if (!byLine.has(key)) byLine.set(key, []);
      byLine.get(key).push({ ...it, x: it.transform[4] });
    }
    const keys = Array.from(byLine.keys()).sort((a, b) => b - a);
    for (const k of keys) {
      const items = byLine.get(k).sort((a, b) => a.x - b.x);
      const text = lineText(items.map((i) => ({ str: i.str, x: i.x, width: i.width, height: i.height })));
      if (!text.trim()) continue;
      const rtl = AR_RE.test(text);
      paras.push(new docx.Paragraph({
        bidirectional: rtl,
        alignment: rtl ? docx.AlignmentType.RIGHT : docx.AlignmentType.LEFT,
        children: [new docx.TextRun({ text, font: 'Cairo', size: 24 })],
      }));
    }
    if (n < tab.numPages) paras.push(new docx.Paragraph({ children: [new docx.TextRun({ text: '' })] }));
  }
  if (!paras.length) throw new Error('مفيش نص مستخرج من المستند');
  const doc = new docx.Document({ sections: [{ children: paras }] });
  return docx.Packer.toBlob(doc);
}

/* ---------- view ---------- */
export async function mount(root) {
  let busy = false;
  const wrap = h('div', { class: 'page' });
  wrap.append(h('div', { style: { marginBottom: '18px' } }, [
    h('h2', { style: { margin: '0 0 6px' }, text: 'التحويل' }),
    h('p', { class: 'small muted', style: { margin: '0' }, text: 'تحويل بين PDF والصور وWord، كله جوّه المتصفح: مفيش ملف بيتطلع لأي سيرفر.' }),
  ]));
  root.append(wrap);

  const ARROW = '<svg viewBox="0 0 24 24" width="16" height="16" style="flex:0 0 auto"><path d="M4 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  // Mixed Arabic/Latin headings reorder under bidi, so the two formats are drawn
  // as source -> target in a fixed LTR row with a real arrow.
  const titleNode = (title) => {
    if (Array.isArray(title)) {
      return h('h3', { dir: 'ltr', style: { margin: '0', display: 'flex', gap: '8px', alignItems: 'center', flexDirection: 'row' } }, [
        h('span', { text: title[0] }),
        h('span', { style: { display: 'inline-flex', color: 'var(--accent, #2563eb)' }, html: ARROW }),
        h('span', { text: title[1] }),
      ]);
    }
    return h('h3', { style: { margin: '0' }, text: title });
  };
  const card = (iconPath, title, body, children) => h('div', { class: 'card', style: { marginBottom: '16px' } }, [
    h('div', { class: 'row', style: { gap: '10px', alignItems: 'center' } }, [
      h('span', { style: { display: 'inline-flex', width: '20px', height: '20px', color: 'var(--accent, #2563eb)' }, html: icon(iconPath, 20) }),
      titleNode(title),
    ]),
    h('p', { class: 'small muted', style: { margin: '6px 0 12px' }, text: body }),
    ...children,
  ]);

  const run = async (btn, fn) => {
    if (busy) return;
    busy = true;
    btn.disabled = true;
    const old = btn.textContent;
    btn.textContent = 'جاري العمل…';
    try { await fn(); } catch (e) { toastErr(e?.message || 'فشل التحويل'); } finally { busy = false; btn.disabled = false; btn.textContent = old; }
  };

  /* images -> pdf */
  let imgFiles = [];
  const imgList = h('div', { class: 'small muted', text: 'لم يتم اختيار صور' });
  const fitSel = h('select', { class: 'input', style: { maxWidth: '220px' } }, [
    h('option', { value: 'auto', text: 'مقاس الصفحة = مقاس الصورة' }),
    h('option', { value: 'a4', text: 'A4 مع هامش' }),
  ]);
  const imgBtn = h('button', { class: 'btn btn-primary', text: 'تحويل إلى PDF' });
  imgBtn.onclick = () => run(imgBtn, async () => {
    if (!imgFiles.length) return toastWarn('اختر صورًا أولًا');
    const bytes = await imagesToPdf(imgFiles, { fit: fitSel.value, margin: 36 });
    download(new Blob([bytes], { type: 'application/pdf' }), 'images.pdf', 'application/pdf');
    toastOk(`تم تحويل ${imgFiles.length} صورة إلى PDF`);
  });
  wrap.append(card(ICONS.image, ['صور', 'PDF'], 'اجمع عدة صور (PNG/JPG/WebP) في ملف PDF واحد، كل صورة في صفحة.', [
    h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', alignItems: 'center' } }, [
      h('button', { class: 'btn btn-sm', text: 'اختيار صور', onclick: async () => {
        imgFiles = await pickFiles({ accept: 'image/*', multiple: true });
        imgList.textContent = imgFiles.length ? imgFiles.map((f) => f.name).join('، ') : 'لم يتم اختيار صور';
      } }),
      fitSel,
      imgBtn,
    ]),
    imgList,
  ]));

  /* pdf -> images */
  const tab = getTab();
  const dpiSel = h('select', { class: 'input', style: { maxWidth: '160px' } }, [
    h('option', { value: '96', text: '96 DPI' }),
    h('option', { value: '150', text: '150 DPI', selected: true }),
    h('option', { value: '300', text: '300 DPI' }),
  ]);
  const fmtSel = h('select', { class: 'input', style: { maxWidth: '140px' } }, [
    h('option', { value: 'png', text: 'PNG' }),
    h('option', { value: 'jpg', text: 'JPG' }),
  ]);
  const zipBtn = h('button', { class: 'btn btn-primary', text: 'تحويل إلى صور (ZIP)' });
  zipBtn.onclick = () => run(zipBtn, async () => {
    if (!tab) return toastWarn('افتح ملف PDF أولًا');
    const blob = await pdfToImages(tab, { dpi: Number(dpiSel.value), fmt: fmtSel.value });
    download(blob, 'pages.zip', 'application/zip');
    toastOk(`تم تصدير ${tab.numPages} صفحة كصور`);
  });
  wrap.append(card(ICONS.image, ['PDF', 'صور'], 'صدّر كل صفحة كصورة بدقة تختارها، داخل ملف ZIP واحد.', [
    h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', alignItems: 'center' } }, [dpiSel, fmtSel, zipBtn]),
    h('div', { class: 'small muted', text: tab ? `المستند المفتوح: ${tab.name} (${tab.numPages} صفحة)` : 'مفيش مستند مفتوح' }),
  ]));

  /* word -> pdf */
  let docxFile = null;
  const docxLabel = h('div', { class: 'small muted', text: 'لم يتم اختيار ملف' });
  const docxBtn = h('button', { class: 'btn btn-primary', text: 'تحويل إلى PDF' });
  docxBtn.onclick = () => run(docxBtn, async () => {
    if (!docxFile) return toastWarn('اختر ملف Word أولًا');
    const { bytes, warnings } = await docxToPdf(docxFile);
    download(new Blob([bytes], { type: 'application/pdf' }), docxFile.name.replace(/\.docx$/i, '') + '.pdf', 'application/pdf');
    toastOk(warnings ? `تم التحويل (${warnings} تحذير من المستند)` : 'تم التحويل إلى PDF');
  });
  wrap.append(card(ICONS.type, ['Word', 'PDF'], 'ملف .docx يتحول إلى PDF بنص عربي حقيقي (خط Cairo مضمّن) قابل للبحث والنسخ، مع العناوين والقوائم.', [
    h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', alignItems: 'center' } }, [
      h('button', { class: 'btn btn-sm', text: 'اختيار ملف Word', onclick: async () => {
        const f = await pickFiles({ accept: '.docx', multiple: false });
        docxFile = f[0] || null;
        docxLabel.textContent = docxFile ? docxFile.name : 'لم يتم اختيار ملف';
      } }),
      docxBtn,
    ]),
    docxLabel,
  ]));

  /* pdf -> word */
  const toWordBtn = h('button', { class: 'btn btn-primary', text: 'تحويل إلى Word' });
  toWordBtn.onclick = () => run(toWordBtn, async () => {
    if (!tab) return toastWarn('افتح ملف PDF أولًا');
    const blob = await pdfToDocx(tab);
    download(blob, (tab.name || 'document').replace(/\.pdf$/i, '') + '.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    toastOk('تم إنشاء ملف Word');
  });
  wrap.append(card(ICONS.type, ['PDF', 'Word'], 'نص المستند يتحول إلى ملف .docx بفقرات عربية من اليمين لليسار. التنسيق والصور مش منقولة.', [
    h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', alignItems: 'center' } }, [toWordBtn]),
    h('div', { class: 'small muted', text: 'النص فقط، بدون صور أو جداول محفوظة كجداول.' }),
  ]));

  return () => {};
}
