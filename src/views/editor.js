// Editor: (1) in-place text replacement - the original text is covered with a
// plate of the page background colour and the new text is drawn at the same
// spot with the same size, so it reads as if it was always there. The original
// drawing commands stay in the content stream under the plate, so this is a
// cover-and-redraw, not a true content-stream edit.
// (2) new text boxes and images on top of the page.
import { h, download, pickFiles } from '../core/util.js';
import { getTab } from '../core/store.js';
import { toastOk, toastErr, toastWarn } from '../ui/toast.js';
import { ICONS, icon } from '../ui/states.js';
import { promptText } from '../ui/dialog.js';
import { renderPageBitmap } from '../pdf/raster.js';

const COLORS = ['#111827', '#1d4ed8', '#b91c1c', '#047857', '#7c3aed'];
const SCALE = 1.3;
const AR = /[\u0600-\u06FF\u0750-\u077F]/;

function hexRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return { type: 'RGB', red: ((n >> 16) & 255) / 255, green: ((n >> 8) & 255) / 255, blue: (n & 255) / 255 };
}

/* ---------- ink scanning: find the text that sits under a click ---------- */

function pageBgColor(ctx, w, h) {
  const pts = [];
  const sx = Math.max(1, Math.floor(w / 30)), sy = Math.max(1, Math.floor(h / 30));
  for (let x = 1; x < w; x += sx) { pts.push([x, 1], [x, h - 2]); }
  for (let y = 1; y < h; y += sy) { pts.push([1, y], [w - 2, y]); }
  const counts = new Map();
  for (const [x, y] of pts) {
    const d = ctx.getImageData(x, y, 1, 1).data;
    const k = d[0] + ',' + d[1] + ',' + d[2];
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  let best = '255,255,255', n = -1;
  for (const [k, v] of counts) if (v > n) { n = v; best = k; }
  const [r, g, b] = best.split(',').map(Number);
  return { rgb: [r, g, b], css: `rgb(${r}, ${g}, ${b})` };
}

function inkAt(data, i, bg, tol) {
  return Math.abs(data[i] - bg[0]) > tol || Math.abs(data[i + 1] - bg[1]) > tol || Math.abs(data[i + 2] - bg[2]) > tol;
}

function findTextRect(ctx, x, y, bg) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  x = Math.round(x); y = Math.round(y);
  if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return null;
  const colInk = (cx, y0, y1) => {
    const top = Math.max(0, y0), hh = Math.min(H, y1) - top;
    if (hh <= 0 || cx < 0 || cx >= W) return false;
    const d = ctx.getImageData(cx, top, 1, hh).data;
    for (let i = 0; i < d.length; i += 4) if (inkAt(d, i, bg, 34)) return true;
    return false;
  };
  let cx = -1;
  for (const dx of [0, 1, -1, 2, -2, 3, -3, 5, -5, 8, -8, 12, -12]) {
    if (colInk(x + dx, y - 42, y + 42)) { cx = x + dx; break; }
  }
  if (cx < 0) return null;
  let top = y, bot = y;
  while (top > 0 && colInk(cx, top - 1, top)) top--;
  while (bot < H - 1 && colInk(cx, bot + 1, bot + 2)) bot++;
  if (bot - top < 3 || bot - top > 95) return null;
  const gap = Math.max(8, Math.round((bot - top) * 2.2));
  let left = cx, right = cx, miss = 0;
  while (left > 1 && miss <= gap) { if (colInk(left - 1, top, bot + 1)) { left--; miss = 0; } else { left--; miss++; } }
  left += miss;
  miss = 0;
  while (right < W - 2 && miss <= gap) { if (colInk(right + 1, top, bot + 1)) { right++; miss = 0; } else { right++; miss++; } }
  right -= miss;
  if (right - left < 2) return null;
  // the real ink extent of the whole run, not just the column that was clicked
  const rowInk = (ry) => {
    const d = ctx.getImageData(left, ry, right - left + 1, 1).data;
    for (let i = 0; i < d.length; i += 4) if (inkAt(d, i, bg, 34)) return true;
    return false;
  };
  let t2 = top, b2 = bot;
  while (t2 > 0 && rowInk(t2 - 1)) t2--;
  while (b2 < H - 1 && rowInk(b2 + 1)) b2++;
  // pad the plate so the original glyphs cannot peek out above or below it
  const padY = Math.round((b2 - t2) * 0.22);
  const base = b2 - (b2 - t2) * 0.1;
  const y0 = t2 - padY;
  return { x: left - 2, y: y0, w: right - left + 5, h: b2 - t2 + padY * 2, base };
}

/* The colour right around the line, not the colour of the whole page. */
function localBg(ctx, rect) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const x0 = Math.max(0, Math.round(rect.x)), x1 = Math.min(W, Math.round(rect.x + rect.w));
  const bands = [];
  const up = Math.round(rect.y - 3), dn = Math.round(rect.y + rect.h + 2);
  for (const y of [up, dn]) if (y > 0 && y < H - 1 && x1 > x0) bands.push([x0, y, x1 - x0]);
  if (!bands.length) return null;
  const counts = new Map();
  for (const [x, y, w] of bands) {
    const d = ctx.getImageData(x, y, Math.max(1, w), 1).data;
    for (let i = 0; i < d.length; i += 4) {
      const k = d[i] + ',' + d[i + 1] + ',' + d[i + 2];
      counts.set(k, (counts.get(k) || 0) + 1);
    }
  }
  let best = null, n = -1;
  for (const [k, v] of counts) if (v > n) { n = v; best = k; }
  return best ? `rgb(${best})` : null;
}

function measureText(text, size) {
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = `${size}px Cairo, Tajawal, sans-serif`;
  return ctx.measureText(text).width;
}

/* Shrink the new text so it never spills outside the plate it replaces. */
function fitSize(text, size, maxW) {
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = `${size}px Cairo, Tajawal, sans-serif`;
  const w = ctx.measureText(text).width;
  if (w > maxW && w > 0) return Math.max(6, size * (maxW / w));
  return size;
}

/* The text PDF.js already extracted for that spot, so the box opens prefilled. */
async function textUnder(page, rect) {
  try {
    const tc = await page.getTextContent();
    const vp = page.getViewport({ scale: SCALE });
    const hits = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const tx = it.transform;
      const ix = tx[4] * SCALE;
      const iy = vp.height - tx[5] * SCALE;
      const fh = Math.hypot(tx[2], tx[3]) * SCALE;
      if (iy >= rect.y - 3 && iy <= rect.y + rect.h + 3 && ix >= rect.x - 6 && ix <= rect.x + rect.w + 6) hits.push({ str: it.str, x: ix, fh });
    }
    if (!hits.length) return null;
    hits.sort((a, b) => a.x - b.x);
    const joined = hits.map((h) => h.str);
    const text = AR.test(joined.join('')) ? joined.reverse().join(' ') : joined.join(' ');
    const fh = hits.reduce((a, b) => Math.max(a, b.fh), 0);
    return { text, fontH: fh };
  } catch { return null; }
}

export async function applyElements(tab, elements, { onProgress } = {}) {
  const { PDFDocument } = await import('../../vendor/pdf-lib/pdf-lib.esm.min.js');
  const fk = await import('../../vendor/pdf-lib/fontkit.es.min.js');
  const { drawTextLine } = await import('../pdf/arabicpdf.js');
  const doc = await PDFDocument.load(tab.bytes.slice(0));
  doc.registerFontkit(fk.default || fk);
  // (ب) remove the original drawing commands for the replaced text, so the old
  // text is gone from the content stream instead of only hidden under a plate.
  const { stripTextOnPage } = await import('../pdf/csedit.js');
  const strip = { removed: 0, pages: 0, failed: 0 };
  {
    const pages0 = doc.getPages();
    for (const el of elements.filter((e) => e.type === 'replace')) {
      const pg = pages0[el.page - 1];
      if (!pg) continue;
      const H0 = pg.getHeight();
      const r = { x: el.x / SCALE, y: H0 - (el.y + el.h) / SCALE, w: el.w / SCALE, h: el.h / SCALE };
      try {
        const res = await stripTextOnPage(doc, el.page - 1, r);
        strip.removed += res.removed;
        if (res.removed) strip.pages += 1;
        if (!res.replaced) strip.failed += 1;
      } catch (e) { strip.failed += 1; }
    }
  }
  const raw = await (await fetch(new URL('assets/fonts/pdf/Cairo-Regular.ttf', location.href))).arrayBuffer();
  const font = await doc.embedFont(raw, { subset: false });
  const pages = doc.getPages();
  for (let i = 0; i < pages.length; i++) {
    onProgress?.(i + 1, pages.length);
    const page = pages[i];
    const H = page.getHeight();
    for (const el of elements.filter((e) => e.page === i + 1)) {
      if (el.type === 'replace') {
        const c = el.bg.match(/\d+/g).map(Number);
        page.drawRectangle({
          x: el.x / SCALE, y: H - (el.y + el.h) / SCALE, width: el.w / SCALE, height: el.h / SCALE,
          color: { type: 'RGB', red: c[0] / 255, green: c[1] / 255, blue: c[2] / 255 },
        });
        const bx = el.align === 'right' ? el.x + el.w - 2 : el.x + 2;
        drawTextLine(page, font, el.text, { x: bx / SCALE, y: H - (el.y + (el.bo ?? el.h * 0.88)) / SCALE, size: el.size / SCALE, color: hexRgb(el.color), align: el.align });
      } else if (el.type === 'text') {
        drawTextLine(page, font, el.text, { x: el.x / SCALE, y: H - el.y / SCALE, size: el.size, color: hexRgb(el.color), align: 'left' });
      } else if (el.type === 'image' && el.bytes) {
        const img = /png/i.test(el.mime) ? await doc.embedPng(el.bytes) : await doc.embedJpg(el.bytes);
        page.drawImage(img, { x: el.x / SCALE, y: H - el.y / SCALE - el.h / SCALE, width: el.w / SCALE, height: el.h / SCALE });
      }
    }
  }
  const bytes = await doc.save();
  return { bytes, strip };
}

export async function mount(root) {
  const tab = getTab();
  const wrap = h('div', { class: 'page' });
  root.append(wrap);
  wrap.append(h('div', { style: { marginBottom: '18px' } }, [
    h('h2', { style: { margin: '0 0 6px' }, text: 'محرر PDF' }),
    h('p', { class: 'small muted', style: { margin: '0' }, text: 'دوس على نص موجود في الصفحة واكتب بدله: بنغطّي النص الأصلي بلون خلفية الصفحة ونكتب النص الجديد في نفس المكان بنفس الحجم. أو ضيف نص جديد وصور فوق الصفحة. الأصل بيفضل في طبقة تحت الغطاء (مش بيتمسح من محتوى الملف).' }),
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
  let mode = 'replace';
  let bg = { rgb: [255, 255, 255], css: 'rgb(255, 255, 255)' };

  const canvas = h('canvas', { style: { borderRadius: '10px', boxShadow: '0 6px 24px rgba(15,23,42,.14)', cursor: 'crosshair', maxWidth: '100%' } });
  const list = h('div', { class: 'small muted', style: { marginTop: '10px' } });
  const pageLabel = h('span', { class: 'small muted' });
  const status = h('div', { class: 'small muted', style: { marginTop: '8px' } });
  const dlBtn = h('button', { class: 'btn btn-primary', text: 'تنزيل PDF المعدّل', style: { display: 'none' } });
  let outBytes = null;

  const drawAll = () => {
    const ctx = canvas.getContext('2d');
    for (const el of elements.filter((e) => e.page === pageNum)) {
      if (el.type === 'replace') {
        ctx.save();
        ctx.fillStyle = el.bg;
        ctx.fillRect(el.x, el.y, el.w, el.h);
        ctx.fillStyle = el.color;
        ctx.font = `${el.size}px Cairo, Tajawal, sans-serif`;
        ctx.direction = el.rtl ? 'rtl' : 'ltr';
        ctx.textAlign = el.align === 'right' ? 'right' : 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(el.text, el.align === 'right' ? el.x + el.w - 2 : el.x + 2, el.y + (el.bo ?? el.h * 0.88));
        ctx.restore();
      } else if (el.type === 'text') {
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
    bg = pageBgColor(canvas.getContext('2d'), canvas.width, canvas.height);
    drawAll();
    pageLabel.textContent = `صفحة ${pageNum} من ${tab.numPages}`;
    updateList();
  };

  const hitTest = (x, y) => [...elements].reverse().find((e) => e.page === pageNum && (() => {
    const ctx = canvas.getContext('2d');
    if (e.type === 'replace') return x >= e.x && x <= e.x + e.w && y >= e.y && y <= e.y + e.h;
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
    if (mode === 'replace') {
      const rect = findTextRect(canvas.getContext('2d'), d.x, d.y, bg.rgb);
      if (!rect) { toastWarn('مفيش نص تحت النقطة دي. دوس على حرف من النص الأصلي، أو حوّل لوضع «إضافة نص».'); return; }
      const found = await textUnder(await tab.pdfjsDoc.getPage(pageNum), rect);
      const text = await promptText({ title: 'تعديل نص موجود', label: 'النص الجديد (المكان والحجم محفوظين)', value: found?.text || '' });
      if (text == null) return;
      const rtl = AR.test(text);
      // keep the original font size: the plate grows with the new text up to the
      // page content edge, and only then is the text shrunk (with a warning).
      const base = found?.fontH || rect.h * 0.7;
      const need = measureText(text, base) + 6;
      const r = { x: rect.x, y: rect.y, w: rect.w, h: rect.h, base: rect.base };
      if (need > r.w) {
        if (rtl) {
          const room = Math.max(0, r.x - 24);
          const grow = Math.min(need - r.w, room);
          r.x -= grow; r.w += grow;
        } else {
          const room = Math.max(0, canvas.width - (r.x + r.w) - 24);
          const grow = Math.min(need - r.w, room);
          r.w += grow;
        }
      }
      let size = base, shrunk = false;
      if (need > r.w) { size = Math.max(6, base * (r.w - 6) / (need - 6)); shrunk = true; }
      const lbg = localBg(canvas.getContext('2d'), r) || bg.css;
      elements.push({
        page: pageNum, type: 'replace', x: r.x, y: r.y, w: r.w, h: r.h, bo: r.base - r.y,
        text, size, color: COLORS[0], bg: lbg, rtl, align: rtl ? 'right' : 'left',
      });
      if (shrunk) toastWarn('النص أطول من السطر الأصلي فوصل لحافة المحتوى واتصغّر');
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
        h('span', { text: `${el.type === 'text' ? 'نص جديد' : el.type === 'replace' ? 'نص معدّل' : 'صورة'} — صفحة ${el.page}${el.type !== 'image' ? ': ' + el.text.slice(0, 24) : ''}` }),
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

  const modeEditBtn = h('button', { class: 'btn btn-sm btn-primary', text: 'تحرير نص موجود' });
  const modeAddBtn = h('button', { class: 'btn btn-sm', text: 'إضافة نص' });
  const syncMode = () => {
    modeEditBtn.className = 'btn btn-sm' + (mode === 'replace' ? ' btn-primary' : '');
    modeAddBtn.className = 'btn btn-sm' + (mode === 'add' ? ' btn-primary' : '');
    canvas.style.cursor = mode === 'replace' ? 'text' : 'crosshair';
  };
  modeEditBtn.onclick = () => { mode = 'replace'; syncMode(); };
  modeAddBtn.onclick = () => { mode = 'add'; syncMode(); };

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
      const res = await applyElements(tab, elements, { onProgress: (n, t) => { status.textContent = `صفحة ${n} من ${t}…`; } });
      outBytes = res.bytes;
      const st = res.strip || { removed: 0, failed: 0 };
      status.textContent = `تم تثبيت ${elements.length} عنصر · اتمسح ${st.removed} أمر رسم للنص القديم من محتوى الصفحة` +
        (st.failed ? ` · ${st.failed} عنصر النص القديم بتاعه لسه تحت البلاطة (مش لاقيه في content stream)` : '');
      if (st.failed && !st.removed) toastWarn('النص القديم لسه جوّه الملف تحت البلاطة — مش قادر أوصله من content stream');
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
    h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', alignItems: 'center' } }, [modeEditBtn, modeAddBtn, sizeSel, swatches, imgBtn, prevBtn, nextBtn, pageLabel, applyBtn, dlBtn]),
    h('div', { style: { marginTop: '8px' } }, [
      h('button', { class: 'btn btn-sm', text: 'ارسم بالقلم والهايلايتر فوق الصفحة ←', onclick: () => (location.hash = '#/ink') }),
    ]),
    h('div', { style: { position: 'relative', display: 'inline-block', marginTop: '10px' } }, [canvas]),
    status,
    list,
    h('p', { class: 'small muted', style: { marginTop: '12px' }, text: 'النصوص بتترسم بخط Cairo مع تشكيل عربي كامل. العناصر بتتثبّت في مكانها على الصفحة اللي حطيتها فيها.' }),
    h('p', { class: 'small muted', style: { marginTop: '6px' }, text: 'النص الأصلي اللي بتستبدله بيتشال من محتوى الصفحة (مش بيتغطّى).' }),
    h('div', { style: { marginTop: '12px', padding: '12px 14px', border: '1px solid rgba(180,83,9,.35)', background: 'rgba(251,191,36,.10)', borderRadius: '10px' } }, [
      h('strong', { text: 'بلوك مخطط — إعادة كتابة طبقة الكتابة' }),
      h('p', { class: 'small muted', style: { margin: '6px 0 0' }, text: 'النص اللي بيتولّد من PDF STUDIO بيتحدد ويتنسخ كحروف، لكن ترتيب الحروف عند النسخ مش منطقي، وربط الحرف بحرفه في الخط المضمّن ناقص (مفيش ToUnicode). السبب إن الكتابة بتحصل بالترتيب البصري عن طريق pdf-lib. الحل مش إصلاح سطرين: لازم نكتب أوامر الرسم بنفسنا مع ToUnicode CMap. البند مش مجدول، ومش بيأثر على شكل الملف المطبوع، بس على النسخ والبحث.' }),
    ]),
  ]));
  syncMode();
  await render();
  return () => {};
}
