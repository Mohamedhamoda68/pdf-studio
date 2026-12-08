/* Page-level PDF operations built on pdf-lib (cantoo fork: adds encryption + form filling). */
import { PDFDocument, degrees, rgb, StandardFonts } from '../../vendor/pdf-lib/pdf-lib.esm.min.js';

export { PDFDocument, degrees, rgb, StandardFonts };

export async function loadDoc(bytes) {
  return PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
}
const toIndex = (i) => i - 1;

export async function deletePages(bytes, pageNums) {
  const doc = await loadDoc(bytes);
  const set = new Set(pageNums.map(toIndex));
  for (let i = doc.getPageCount() - 1; i >= 0; i--) if (set.has(i)) doc.removePage(i);
  return doc.save();
}

export async function reorderPages(bytes, order) {
  const src = await loadDoc(bytes);
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, order.map(toIndex));
  copied.forEach(p => out.addPage(p));
  copyMeta(src, out);
  return out.save();
}

export async function rotatePages(bytes, pageNums, delta) {
  const doc = await loadDoc(bytes);
  const set = new Set(pageNums.map(toIndex));
  doc.getPages().forEach((p, i) => {
    if (set.has(i)) p.setRotation(degrees(((p.getRotation().angle || 0) + delta + 360) % 360));
  });
  return doc.save();
}

export async function duplicatePage(bytes, pageNum, insertAfter = true) {
  const doc = await loadDoc(bytes);
  const idx = toIndex(pageNum);
  const [copy] = await doc.copyPages(doc, [idx]);
  doc.insertPage(insertAfter ? idx + 1 : idx, copy);
  return doc.save();
}

export async function insertBlankPage(bytes, atIndex, size = { width: 595.28, height: 841.89 }) {
  const doc = await loadDoc(bytes);
  doc.insertPage(Math.max(0, Math.min(doc.getPageCount(), atIndex)), [size.width, size.height]);
  return doc.save();
}

export async function extractPages(bytes, pageNums) {
  const src = await loadDoc(bytes);
  const out = await PDFDocument.create();
  const pages = await out.copyPages(src, pageNums.map(toIndex));
  pages.forEach(p => out.addPage(p));
  copyMeta(src, out);
  return out.save();
}

export async function mergePdfs(list) {
  const out = await PDFDocument.create();
  for (const item of list) {
    const src = await PDFDocument.load(item.bytes, { ignoreEncryption: true });
    const pages = await out.copyPages(src, src.getPageIndices());
    pages.forEach(p => out.addPage(p));
  }
  return out.save();
}

export async function splitEvery(bytes, chunkSize) {
  const src = await loadDoc(bytes);
  const total = src.getPageCount();
  const parts = [];
  for (let start = 0; start < total; start += chunkSize) {
    const out = await PDFDocument.create();
    const idxs = [];
    for (let i = start; i < Math.min(start + chunkSize, total); i++) idxs.push(i);
    const pages = await out.copyPages(src, idxs);
    pages.forEach(p => out.addPage(p));
    parts.push({ from: start + 1, to: idxs[idxs.length - 1] + 1, bytes: await out.save() });
  }
  return parts;
}

function copyMeta(src, out) {
  try {
    const t = src.getTitle(), a = src.getAuthor(), s = src.getSubject(), k = src.getKeywords();
    if (t) out.setTitle(t);
    if (a) out.setAuthor(a);
    if (s) out.setSubject(s);
    if (k) out.setKeywords(k.split(',').map(x => x.trim()).filter(Boolean));
  } catch {}
}

export async function setMetadata(bytes, meta) {
  const doc = await loadDoc(bytes);
  if (meta.title !== undefined) doc.setTitle(meta.title);
  if (meta.author !== undefined) doc.setAuthor(meta.author);
  if (meta.subject !== undefined) doc.setSubject(meta.subject);
  if (meta.keywords !== undefined) doc.setKeywords(String(meta.keywords).split(',').map(s => s.trim()).filter(Boolean));
  if (meta.creator !== undefined) doc.setCreator(meta.creator);
  if (meta.producer !== undefined) doc.setProducer(meta.producer);
  return doc.save();
}

export async function addPageNumbers(bytes, opts = {}) {
  const { pages = null, position = 'bottom-center', startAt = 1, fontSize = 11, template = '{n}', margin = 28, color = [0.25, 0.28, 0.34] } = opts;
  const doc = await loadDoc(bytes);
  const f = await doc.embedFont(StandardFonts.Helvetica);
  const all = doc.getPages();
  const target = pages ? pages.map(toIndex) : all.map((_, i) => i);
  target.forEach((i, k) => {
    const p = all[i];
    if (!p) return;
    const label = template.replaceAll('{n}', String(startAt + k)).replaceAll('{total}', String(all.length));
    const { width, height } = p.getSize();
    const tw = f.widthOfTextAtSize(label, fontSize);
    let x = width / 2 - tw / 2;
    let y = margin;
    if (position.startsWith('top')) y = height - margin - fontSize;
    if (position.endsWith('left')) x = margin;
    if (position.endsWith('right')) x = width - margin - tw;
    p.drawText(label, { x, y, size: fontSize, font: f, color: rgb(...color) });
  });
  return doc.save();
}

export async function addWatermark(bytes, opts = {}) {
  const { text = 'DRAFT', pages = null, fontSize = 60, opacity = 0.15, color = [0.35, 0.42, 0.6], rotate = 45 } = opts;
  const doc = await loadDoc(bytes);
  const f = await doc.embedFont(StandardFonts.Helvetica);
  const all = doc.getPages();
  const target = pages ? pages.map(toIndex) : all.map((_, i) => i);
  target.forEach(i => {
    const p = all[i];
    if (!p) return;
    const { width, height } = p.getSize();
    const rad = (rotate * Math.PI) / 180;
    const tw = f.widthOfTextAtSize(text, fontSize);
    p.drawText(text, {
      x: width / 2 - (tw / 2) * Math.cos(rad),
      y: height / 2 - (tw / 2) * Math.sin(rad),
      size: fontSize, font: f, color: rgb(...color), opacity, rotate: degrees(rotate),
    });
  });
  return doc.save();
}

export async function cropPages(bytes, pageNums, margins = {}) {
  const doc = await loadDoc(bytes);
  const all = doc.getPages();
  const target = pageNums ? pageNums.map(toIndex) : all.map((_, i) => i);
  target.forEach(i => {
    const p = all[i];
    if (!p) return;
    const box = p.getCropBox();
    const l = margins.left || 0, r = margins.right || 0, t = margins.top || 0, b = margins.bottom || 0;
    p.setCropBox(box.x + l, box.y + b, Math.max(10, box.width - l - r), Math.max(10, box.height - t - b));
  });
  return doc.save();
}

export async function pageSizes(bytes) {
  const doc = await loadDoc(bytes);
  return doc.getPages().map(p => { const s = p.getSize(); return { width: s.width, height: s.height, rotation: p.getRotation().angle || 0 }; });
}

export async function docInfo(bytes) {
  const doc = await loadDoc(bytes);
  return {
    title: doc.getTitle(), author: doc.getAuthor(), subject: doc.getSubject(),
    keywords: doc.getKeywords(), creator: doc.getCreator(), producer: doc.getProducer(),
    pages: doc.getPageCount(),
  };
}

/** Encrypt with a password. Uses the @cantoo/pdf-lib save options (AES). */
export async function encryptPdf(bytes, { userPassword, ownerPassword, allow = {} } = {}) {
  const doc = await loadDoc(bytes);
  const permissions = {
    printing: allow.printing === false ? false : 'highResolution',
    modifying: !!allow.modifying,
    copying: !!allow.copying,
    annotating: !!allow.annotating,
    fillingForms: allow.fillingForms !== false,
    contentAccessibility: allow.contentAccessibility !== false,
    documentAssembly: !!allow.documentAssembly,
  };
  return doc.save({
    userPassword: userPassword || undefined,
    ownerPassword: ownerPassword || userPassword || undefined,
    permissions,
  });
}
