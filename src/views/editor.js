// Editor: place text boxes and images on top of a page, move them, then burn
// them into a new PDF. Editing text that already lives inside the PDF is a
// different job and is not claimed here.
import { h, download, pickFiles } from '../core/util.js';
import { getTab } from '../core/store.js';
import { toastOk, toastErr, toastWarn } from '../ui/toast.js';
import { ICONS, icon } from '../ui/states.js';
import { promptText } from '../ui/dialog.js';
import { renderPageBitmap } from '../pdf/raster.js';

const COLORS = ['#111827', '#1d4ed8', '#b91c1c', '#047857', '#7c3aed'];
const SCALE = 1.3;

function hexRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return { type: 'RGB', red: ((n >> 16) & 255) / 255, green: ((n >> 8) & 255) / 255, blue: (n & 255) / 255 };
}

export async function applyElements(tab, elements, { onProgress } = {}) {
  const { PDFDocument } = await import('../../vendor/pdf-lib/pdf-lib.esm.min.js');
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
    for (const el of elements.filter((e) => e.page === i + 1)) {
      if (el.type === 'text') {
        drawTextLine(page, font, el.text, { x: el.x / SCALE, y: H - el.y / SCALE, size: el.size, color: hexRgb(el.color), align: 'left' });
      } else if (el.type === 'image' && el.bytes) {
        const img = /png/i.test(el.mime) ? await doc.embedPng(el.bytes) : await doc.embedJpg(el.bytes);
        page.drawImage(img, { x: el.x / SCALE, y: H - el.y / SCALE - el.h / SCALE, width: el.w / SCALE, height: el.h / SCALE });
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
    h('h2', { style: { margin: '0 0 6px' }, text: 'محرر PDF' }),
    h('p', { class: 'small muted', style: { margin: '0' }, text: 'ضيف نصوص وصور فوق الصفحة، حرّكها بالسحب، وبعدين ثبّتها في ملف جديد. تعديل نص موجود جوّه الـPDF مش مدعوم.' }),
  ]));
  if (!tab) {
    wrap.append(h('div', { class: 'card' }, [
      h('h3', { style: { margin: '0 0 6px' }, text: 'افتح ملف PDF الأول' }),
      h('p', { class: 'small muted', style: { margin: '0' }, text: 'المحرر بيشتغل على المستند المفتوح في القارئ.' }),
    ]));
    return () => {};
  }

  const elements = [];
  let pageNum = 1;
  let color = COLORS[0];
  let size = 16;
  let pendingImage = null;
  let dragging = null;

  const canvas = h('canvas', { style: { borderRadius: '10px', boxShadow: '0 6px 24px rgba(15,23,42,.14)', cursor: 'crosshair', maxWidth: '100%' } });
  const list = h('div', { class: 'small muted', style: { marginTop: '10px' } });
  const pageLabel = h('span', { class: 'small muted' });
  const status = h('div', { class: 'small muted', style: { marginTop: '8px' } });
  const dlBtn = h('button', { class: 'btn btn-primary', text: 'تنزيل PDF المعدّل', style: { display: 'none' } });
  let outBytes = null;

  const drawAll = () => {
    const ctx = canvas.getContext('2d');
    for (const el of elements.filter((e) => e.page === pageNum)) {
      if (el.type === 'text') {
        ctx.save();
        ctx.fillStyle = el.color;
        ctx.font = `${el.size}px Cairo, Tajawal, sans-serif`;
        ctx.direction = 'rtl';
        ctx.textAlign = 'left';
        ctx.fillText(el.text, el.x, el.y);
        ctx.restore();
      } else if (el.imgEl) {
        ctx.drawImage(el.imgEl, el.x, el.y, el.w, el.h);
      }
    }
  };

  const render = async () => {
    const page = await tab.pdfjsDoc.getPage(pageNum);
    const vp = page.getViewport({ scale: SCALE });
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height);
    await renderPageBitmap(page, vp, canvas, { background: '#ffffff' }).promise;
    drawAll();
    pageLabel.textContent = `صفحة ${pageNum} من ${tab.numPages}`;
    updateList();
  };

  const hitTest = (x, y) => [...elements].reverse().find((e) => e.page === pageNum && (() => {
    const ctx = canvas.getContext('2d');
    if (e.type === 'text') {
      ctx.save();
      ctx.font = `${e.size}px Cairo, Tajawal, sans-serif`;
      const w = ctx.measureText(e.text).width;
      ctx.restore();
      return x >= e.x - 4 && x <= e.x + w + 4 && y >= e.y - e.size && y <= e.y + e.size * 0.4;
    }
    return x >= e.x && x <= e.x + e.w && y >= e.y && y <= e.y + e.h;
  })());

  canvas.addEventListener('pointerdown', (e) => {
    const r = canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) * (canvas.width / r.width);
    const y = (e.clientY - r.top) * (canvas.height / r.height);
    const hit = hitTest(x, y);
    if (hit) { dragging = { el: hit, dx: x - hit.x, dy: y - hit.y }; return; }
    dragging = { place: true, x, y };
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!dragging || dragging.place) return;
    const r = canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) * (canvas.width / r.width);
    const y = (e.clientY - r.top) * (canvas.height / r.height);
    dragging.el.x = x - dragging.dx;
    dragging.el.y = y - dragging.dy;
    drawAll();
  });

  canvas.addEventListener('pointerup', async (e) => {
    const d = dragging;
    dragging = null;
    if (!d || !d.place) return;
    if (pendingImage) {
      const el = { page: pageNum, type: 'image', x: d.x, y: d.y, w: pendingImage.w, h: pendingImage.h, bytes: pendingImage.bytes, mime: pendingImage.mime, imgEl: pendingImage.imgEl };
      elements.push(el);
      pendingImage = null;
      drawAll();
      updateList();
      return;
    }
    const text = await promptText({ title: 'إضافة نص', label: 'النص', value: '' });
    if (!text) return;
    elements.push({ page: pageNum, type: 'text', x: d.x, y: d.y, text, size, color });
    drawAll();
    updateList();
  });

  const updateList = () => {
    list.innerHTML = '';
    if (!elements.length) { list.textContent = 'مفيش عناصر لسه. اضغط على الصفحة عشان تضيف نص، أو اختار صورة الأول.'; return; }
    elements.forEach((el, i) => {
      list.append(h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', padding: '3px 0' } }, [
        h('span', { text: `${el.type === 'text' ? 'نص' : 'صورة'} — صفحة ${el.page}${el.type === 'text' ? ': ' + el.text.slice(0, 24) : ''}` }),
        h('button', { class: 'btn btn-sm', text: 'حذف', onclick: () => { elements.splice(i, 1); drawAll(); updateList(); } }),
      ]));
    });
  };

  const sizeSel = h('select', { class: 'input', style: { maxWidth: '130px' } }, [12, 16, 20, 28, 40].map((s) => h('option', { value: String(s), text: s + ' نقطة', selected: s === 16 })));
  sizeSel.onchange = () => { size = Number(sizeSel.value); };
  const swatches = h('div', { class: 'row', style: { gap: '6px' } }, COLORS.map((c) => h('button', {
    style: { width: '22px', height: '22px', borderRadius: '6px', background: c, border: '1px solid rgba(15,23,42,.15)', cursor: 'pointer' },
    onclick: () => { color = c; },
  })));

  const imgBtn = h('button', { class: 'btn btn-sm', text: 'اختيار صورة' });
  imgBtn.onclick = async () => {
    const [file] = await pickFiles({ accept: 'image/png,image/jpeg', multiple: false });
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const w = Math.min(img.naturalWidth, 240);
    pendingImage = { bytes: new Uint8Array(await file.arrayBuffer()), mime: file.type, imgEl: img, w, h: (img.naturalHeight / img.naturalWidth) * w };
    toastOk('دوس على الصفحة عشان تحط الصورة');
  };

  const prevBtn = h('button', { class: 'btn btn-sm', text: 'السابقة' });
  const nextBtn = h('button', { class: 'btn btn-sm', text: 'التالية' });
  prevBtn.onclick = () => { if (pageNum > 1) { pageNum--; render(); } };
  nextBtn.onclick = () => { if (pageNum < tab.numPages) { pageNum++; render(); } };

  const applyBtn = h('button', { class: 'btn btn-primary', text: 'تثبيت التعديلات' });
  applyBtn.onclick = async () => {
    if (!elements.length) return toastWarn('ضيف عنصر واحد على الأقل');
    if (applyBtn.disabled) return;
    applyBtn.disabled = true;
    const old = applyBtn.textContent;
    applyBtn.textContent = 'جاري التثبيت…';
    try {
      outBytes = await applyElements(tab, elements, { onProgress: (n, t) => { status.textContent = `صفحة ${n} من ${t}…`; } });
      status.textContent = `تم تثبيت ${elements.length} عنصر.`;
      dlBtn.style.display = 'inline-flex';
      toastOk('تم التثبيت');
    } catch (e) { toastErr(e?.message || 'فشل التثبيت'); } finally {
      applyBtn.disabled = false;
      applyBtn.textContent = old;
    }
  };
  dlBtn.onclick = () => {
    if (!outBytes) return;
    download(new Blob([outBytes], { type: 'application/pdf' }), (tab.name || 'document').replace(/\.pdf$/i, '') + '-edited.pdf', 'application/pdf');
  };

  wrap.append(h('div', { class: 'card' }, [
    h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', alignItems: 'center' } }, [sizeSel, swatches, imgBtn, prevBtn, nextBtn, pageLabel, applyBtn, dlBtn]),
    h('div', { style: { position: 'relative', display: 'inline-block', marginTop: '10px' } }, [canvas]),
    status,
    list,
    h('p', { class: 'small muted', style: { marginTop: '12px' }, text: 'النصوص بتترسم بخط Cairo مع تشكيل عربي كامل. العناصر بتتثبّت في مكانها على الصفحة اللي حطيتها فيها.' }),
  ]));
  await render();
  return () => {};
}
