// Arabic text into a real PDF (embedded font, real shaping).
// fontkit (inside pdf-lib) already applies Arabic joining and returns glyphs in
// visual order for a pure Arabic run, so each run is drawn with pdf-lib's
// drawText. Mixed lines are split into directional runs with bidi-js and the
// runs are placed left to right in visual order.
import bidiFactory from '../../vendor/bidi/bidi.mjs';

const bidi = bidiFactory();

// Characters that must be mirrored inside right-to-left runs.
const MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<' };
const mirror = (ch) => MIRROR[ch] || ch;

/** Directional runs of a line, in visual order. Odd level = right-to-left run. */
export function visualRuns(text, base = 'rtl') {
  const embedding = bidi.getEmbeddingLevels(text, base);
  const levels = embedding.levels;
  const order = Array.from({ length: text.length }, (_, i) => i);
  for (const [start, end] of bidi.getReorderSegments(text, embedding)) {
    const part = order.slice(start, end + 1).reverse();
    order.splice(start, part.length, ...part);
  }
  const runs = [];
  for (const idx of order) {
    const level = levels[idx];
    if (!runs.length || runs[runs.length - 1].level !== level) runs.push({ level, chars: [] });
    runs[runs.length - 1].chars.push(text[idx]);
  }
  return runs.map(r => ({ level: r.level, rtl: r.level % 2 === 1, text: r.chars.join('') }));
}

/**
 * Draw one line of (possibly mixed) Arabic text into a pdf-lib page.
 * Runs are laid out in visual order; RTL runs are handed to pdf-lib in logical
 * order because fontkit reverses them itself.
 */
export function drawTextLine(page, font, text, { x, y, size, color, align = 'right' }) {
  // Split runs so that Arabic punctuation never travels through a Latin run:
  // fontkit lays a Latin run out with Latin shaping and picks the wrong glyph.
  const runs = [];
  for (const r of visualRuns(text)) {
    if (r.rtl) { runs.push(r); continue; }
    let buf = '';
    let bufAscii = true;
    for (const ch of r.text) {
      const ascii = ch.charCodeAt(0) < 128;
      if (buf && ascii !== bufAscii) { runs.push({ rtl: !bufAscii, text: buf }); buf = ''; }
      bufAscii = ascii;
      buf += ch;
    }
    if (buf) runs.push({ rtl: !bufAscii, text: buf });
  }
  const drawn = runs.map(r => {
    const logical = r.rtl ? r.text.split('').reverse().map(mirror).join('') : r.text;
    return { logical, width: font.widthOfTextAtSize(logical, size) };
  });
  const total = drawn.reduce((a, r) => a + r.width, 0);
  let cursor = align === 'right' ? x - total : align === 'center' ? x - total / 2 : x;
  for (const r of drawn) {
    if (r.logical.trim()) page.drawText(r.logical, { x: cursor, y, size, font, color });
    cursor += r.width;
  }
  return total;
}
