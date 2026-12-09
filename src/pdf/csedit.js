// Remove the drawing commands of the text that sits inside a rectangle, so the
// original text is really gone from the page content stream (search and copy
// stop finding it) instead of only being covered by a plate.
//
// Scope: text drawn directly on the page by BT ... ET blocks. Text drawn inside
// a Form XObject is not reached - the caller gets `{ removed, inXObject }` and
// must say so rather than claim a clean removal.
import { PDFName, PDFArray } from '../../vendor/pdf-lib/pdf-lib.esm.min.js';

function skipLiteralString(src, i) {
  // i points at '('
  let depth = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') { i += 2; continue; }
    if (c === '(') depth++;
    else if (c === ')') { depth--; if (depth === 0) return i + 1; }
    i++;
  }
  return i;
}

/** Split a content stream into commands with their source spans. */
export function parseContent(src) {
  const cmds = [];
  let i = 0;
  let lastEnd = 0;
  let operands = [];
  while (i < src.length) {
    const c = src[i];
    if (c === '%') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    const tokStart = i;
    if (c === '(') { i = skipLiteralString(src, i); operands.push({ type: 'str' }); continue; }
    if (c === '<' && src[i + 1] === '<') {
      let depth = 0;
      while (i < src.length) {
        if (src[i] === '<' && src[i + 1] === '<') { depth++; i += 2; continue; }
        if (src[i] === '>' && src[i + 1] === '>') { depth--; i += 2; if (depth === 0) break; continue; }
        if (src[i] === '(') { i = skipLiteralString(src, i); continue; }
        i++;
      }
      operands.push({ type: 'dict' });
      continue;
    }
    if (c === '<') { while (i < src.length && src[i] !== '>') i++; i++; operands.push({ type: 'hex' }); continue; }
    if (c === '[') {
      let depth = 1; i++;
      while (i < src.length && depth > 0) {
        const d = src[i];
        if (d === '(') { i = skipLiteralString(src, i); continue; }
        if (d === '<') { while (i < src.length && src[i] !== '>') i++; i++; continue; }
        if (d === '[') depth++;
        else if (d === ']') { depth--; if (depth === 0) { i++; break; } }
        i++;
      }
      operands.push({ type: 'arr' });
      continue;
    }
    while (i < src.length && !/[\s()<>\[\]{}\/%]/.test(src[i])) i++;
    if (i === tokStart) { i++; continue; }
    const word = src.slice(tokStart, i);
    if (/^[A-Za-z'"*][A-Za-z0-9'"*]*$/.test(word)) {
      cmds.push({ op: word, operands, spanStart: lastEnd, spanEnd: i });
      operands = [];
      lastEnd = i;
    } else {
      operands.push({ type: 'num', value: Number(word) });
    }
  }
  return cmds;
}

const nums = (cmd) => cmd.operands.filter((o) => o.type === 'num').map((o) => o.value);

/**
 * Drop every text-showing command whose origin falls inside `rect`
 * ({x, y, w, h} in PDF user space, y from the bottom of the page).
 */
const IDENT = [1, 0, 0, 1, 0, 0];

/** m then ctm, matrices as [a b c d e f]. */
function mul(m, ctm) {
  return [
    m[0] * ctm[0] + m[1] * ctm[2],
    m[0] * ctm[1] + m[1] * ctm[3],
    m[2] * ctm[0] + m[3] * ctm[2],
    m[2] * ctm[1] + m[3] * ctm[3],
    m[4] * ctm[0] + m[5] * ctm[2] + ctm[4],
    m[4] * ctm[1] + m[5] * ctm[3] + ctm[5],
  ];
}

export function stripContent(src, rect) {
  const cmds = parseContent(src);
  const drop = new Set();
  let tx = 0, ty = 0, size = 12, leading = 0;
  let inText = false;
  let removed = 0;
  let ctm = IDENT.slice();
  const stack = [];
  const inside = (x, y) => {
    const px = ctm[0] * x + ctm[2] * y + ctm[4];
    const py = ctm[1] * x + ctm[3] * y + ctm[5];
    return px >= rect.x - 6 && px <= rect.x + rect.w + 6 && py >= rect.y - 9 && py <= rect.y + rect.h + 9;
  };
  for (let k = 0; k < cmds.length; k++) {
    const cmd = cmds[k];
    if (cmd.op === 'q') { stack.push(ctm.slice()); continue; }
    if (cmd.op === 'Q') { ctm = stack.pop() || IDENT.slice(); continue; }
    if (cmd.op === 'cm') { const n = nums(cmd); if (n.length >= 6) ctm = mul(n.slice(0, 6), ctm); continue; }
    if (cmd.op === 'BT') { inText = true; tx = 0; ty = 0; leading = 0; continue; }
    if (cmd.op === 'ET') { inText = false; continue; }
    if (!inText) continue;
    if (cmd.op === 'Tm') { const n = nums(cmd); if (n.length >= 6) { tx = n[4]; ty = n[5]; } continue; }
    if (cmd.op === 'Td' || cmd.op === 'TD') { const n = nums(cmd); tx += n[0] || 0; ty += n[1] || 0; if (cmd.op === 'TD') leading = -(n[1] || 0); continue; }
    if (cmd.op === 'T*') { ty -= leading; continue; }
    if (cmd.op === 'TL') { const n = nums(cmd); leading = n[0] || 0; continue; }
    if (cmd.op === 'Tf') { const n = nums(cmd); size = n[1] || size; continue; }
    if (cmd.op === 'Tj' || cmd.op === 'TJ' || cmd.op === "'" || cmd.op === '"') {
      if (inside(tx, ty)) { drop.add(k); removed++; }
      if (cmd.op === "'" || cmd.op === '"') { ty -= leading; }
    }
  }
  let out = '';
  let cursor = 0;
  for (let k = 0; k < cmds.length; k++) {
    const cmd = cmds[k];
    if (!drop.has(k)) continue;
    out += src.slice(cursor, cmd.spanStart);
    cursor = cmd.spanEnd;
  }
  out += src.slice(cursor);
  return { content: out, removed };
}

async function decodeStream(stream, PDFNameRef) {
  const raw = stream.getContents ? stream.getContents() : stream.contents;
  const filt = stream.dict?.get(PDFName.of('Filter'));
  const name = filt ? String(filt).replace(/^\//, '') : '';
  if (!name) return new TextDecoder('latin1').decode(raw);
  if (!/FlateDecode/.test(name)) return null;
  const ds = new DecompressionStream('deflate');
  const ab = await new Response(new Blob([raw]).stream().pipeThrough(ds)).arrayBuffer();
  return new TextDecoder('latin1').decode(new Uint8Array(ab));
}

/**
 * Strip the text inside `rectPt` from one page's content stream.
 * Returns { removed, replaced, skipped } - `skipped` counts streams we could not
 * decode, `replaced` says whether the page content was rewritten.
 */
export async function stripTextOnPage(pdfDoc, pageIndex, rectPt) {
  const { PDFRawStream, PDFDict, PDFArray: PA } = await import('../../vendor/pdf-lib/pdf-lib.esm.min.js');
  const page = pdfDoc.getPages()[pageIndex];
  const contents = pdfDoc.context.lookup(page.node.get(PDFName.of('Contents')));
  const streams = contents instanceof PA || contents instanceof PDFArray
    ? contents.asArray().map((r) => pdfDoc.context.lookup(r))
    : [contents];
  let all = '';
  let skipped = 0;
  for (const s of streams) {
    const txt = await decodeStream(s);
    if (txt == null) { skipped++; continue; }
    all += txt + '\n';
  }
  if (!all.trim()) return { removed: 0, replaced: false, skipped };
  const { content, removed } = stripContent(all, rectPt);
  if (!removed) return { removed: 0, replaced: false, skipped };
  const bytes = new TextEncoder().encode(content);
  const dict = PDFDict.withContext(pdfDoc.context);
  dict.set(PDFName.of('Length'), pdfDoc.context.obj(String(bytes.length)));
  const stream = PDFRawStream.of(dict, bytes);
  const ref = pdfDoc.context.register(stream);
  page.node.set(PDFName.of('Contents'), ref);
  return { removed, replaced: true, skipped };
}
