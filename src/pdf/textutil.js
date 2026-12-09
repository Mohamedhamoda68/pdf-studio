/* Text reconstruction for PDF.js items: geometric spacing + Arabic visual→logical order. */
const AR = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const LAT = /[A-Za-z0-9]/;
export const hasArabic = (s) => AR.test(s || '');
const rev = (s) => Array.from(s).reverse().join('');
const cls = (w) => (AR.test(w) ? 'rtl' : LAT.test(w) ? 'ltr' : 'neutral');

/** Group raw pdf.js items into lines by baseline (top → bottom). */
export function groupLines(items) {
  const lines = [];
  for (const it of items) {
    if (!it || typeof it.str !== 'string' || !it.str.length) continue;
    const y = it.transform ? it.transform[5] : 0;
    const hgt = it.height || 10;
    let line = lines.find(l => Math.abs(l.y - y) <= Math.max(2.5, hgt * 0.35));
    if (!line) { line = { y, items: [] }; lines.push(line); }
    line.items.push({ str: it.str, x: it.transform ? it.transform[4] : 0, width: it.width || 0, height: hgt, dir: it.dir });
  }
  lines.sort((a, b) => b.y - a.y);
  for (const l of lines) l.items.sort((a, b) => a.x - b.x);
  return lines;
}

/** Merge a line's items into words using horizontal gaps. */
export function buildWords(items) {
  const words = [];
  let cur = null;
  for (const it of items) {
    if (!it.str || !it.str.trim()) { cur = null; continue; }
    const h = it.height || 10;
    const gap = cur ? Math.abs(it.x - (cur.x + cur.w)) : 999;
    if (!cur || gap > h * 0.28) { cur = { x: it.x, w: it.width || 0, text: it.str }; words.push(cur); }
    else { cur.text += it.str; cur.w = it.x + (it.width || 0) - cur.x; }
  }
  return words.map(w => w.text.normalize('NFKC'));
}

/** Reorder words of one line into logical reading order. */
export function wordsToLogical(words) {
  if (!words.length) return '';
  const runs = [];
  for (const w of words) {
    const c = cls(w);
    if (!runs.length) runs.push({ dir: c, words: [w] });
    else if (c === 'neutral' || runs[runs.length - 1].dir === c) runs[runs.length - 1].words.push(w);
    else runs.push({ dir: c, words: [w] });
  }
  const firstStrong = runs.find(r => r.dir !== 'neutral');
  const rtlBase = firstStrong ? firstStrong.dir === 'rtl' : true;
  const ordered = rtlBase ? [...runs].reverse() : runs;
  return ordered
    .map(r => (r.dir === 'rtl' ? [...r.words].reverse().map(rev).join(' ') : r.words.join(' ')))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// A space inside an Arabic word is a PDF.js artefact: the letter before it is
// still in a joining form (initial/medial), which means it expects the next
// letter to continue the same word. Drop those spaces, keep real word breaks.
const FOUR_FORM_STARTS = [0xFE89, 0xFE8F, 0xFE95, 0xFE99, 0xFE9D, 0xFEA1, 0xFEA5, 0xFEB1, 0xFEB5,
  0xFEB9, 0xFEBD, 0xFEC1, 0xFEC5, 0xFEC9, 0xFECD, 0xFED1, 0xFED5, 0xFED9, 0xFEDD, 0xFEE1, 0xFEE5,
  0xFEE9, 0xFEF1];
function joinsForward(cp) {
  for (const b of FOUR_FORM_STARTS) if (cp === b + 2 || cp === b + 3) return true;
  return false;
}
export function dropJoiningSpaces(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === ' ' && i > 0) {
      const cp = s.codePointAt(i - 1);
      if (joinsForward(cp)) continue;
    }
    out += c;
  }
  return out;
}

export function lineText(items) {
  // Two shapes of Arabic PDF exist in the wild:
  //  - glyph-per-form (presentation forms, stored in visual order): old tools and
  //    our own fontkit export. The run must be reversed back to logical order.
  //  - base letters stored in logical order: LibreOffice, Word, most modern tools.
  //    Reversing those would mirror the sentence, so direction is decided per line.
  const list = items.filter((it) => it && it.str);
  let forms = 0;
  let base = 0;
  for (const it of list) {
    for (const ch of it.str) {
      const cp = ch.codePointAt(0);
      if (cp >= 0xfe70 && cp <= 0xfefc) forms++;
      else if (cp >= 0x0621 && cp <= 0x064a) base++;
    }
  }
  const visualOrder = forms > base;

  // Right-to-left visual order reads left to right on the page; logical order
  // starts at the right margin. Sorting the items the matching way keeps both
  // shapes in reading order without reversing characters twice.
  // Visual order: sort left to right and reverse afterwards. Logical order: keep
  // the content-stream order, which already reads right to left.
  const ordered = list;

  let vis = '';
  let prevEnd = null;
  for (const it of ordered) {
    const str = it.str;
    const h = it.height || 10;
    const gap = visualOrder ? it.x - prevEnd : prevEnd - it.x;
    if (prevEnd !== null && gap > h * 0.22 && !/\s$/.test(vis) && !/^\s/.test(str)) vis += ' ';
    vis += str;
    prevEnd = it.x + (it.width || 0);
  }
  if (!visualOrder) {
    return dropJoiningSpaces(vis).normalize('NFKC').replace(/\s+/g, ' ').trim();
  }
  // visual -> logical: reverse each maximal right-to-left run, leave Latin
  // and digits in place, then fold presentation forms to base letters.
  const chars = Array.from(vis);
  let out = '';
  let i = 0;
  while (i < chars.length) {
    if (AR.test(chars[i])) {
      let j = i;
      while (j < chars.length && (AR.test(chars[j]) || chars[j] === ' ')) j++;
      let end = j;
      while (end > i && chars[end - 1] === ' ') end--;
      out += chars.slice(i, end).reverse().join('') + chars.slice(end, j).join('');
      i = j;
    } else { out += chars[i]; i += 1; }
  }
  out = dropJoiningSpaces(out);
  return out.normalize('NFKC').replace(/\s+/g, ' ').trim();
}

export function pageText(items) {
  return groupLines(items).map(l => lineText(l.items)).filter(Boolean).join('\n');
}

/** Normalize for search: fold presentation forms, drop diacritics, collapse spaces. */
export function normForSearch(s) {
  return (s || '').normalize('NFKC').replace(/[\u064B-\u0652\u0670\u0640]/g, '').replace(/\s+/g, '').toLowerCase().trim();
}
