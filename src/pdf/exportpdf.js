// Vector PDF export for creator projects: real text with an embedded Arabic
// font (Cairo / Tajawal), vector shapes, and embedded images.
import { PDFDocument, rgb } from '../../vendor/pdf-lib/pdf-lib.esm.min.js';
import * as fk from '../../vendor/pdf-lib/fontkit.es.min.js';
import { drawTextLine } from './arabicpdf.js';
import { createPdfCtx } from './canvastopdf.js';
import { drawTemplate } from './templates.js';

const fontkit = fk.default || fk;

const FONT_FILES = {
  'Cairo:400': 'assets/fonts/pdf/Cairo-Regular.ttf',
  'Cairo:700': 'assets/fonts/pdf/Cairo-Bold.ttf',
  'Tajawal:400': 'assets/fonts/pdf/Tajawal-Regular.ttf',
  'Tajawal:700': 'assets/fonts/pdf/Tajawal-Bold.ttf',
};

function hex(color, fallback = [0, 0, 0]) {
  if (!color || typeof color !== 'string') return fallback;
  const m = color.trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return fallback;
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
const col = (c, fallback) => rgb(...hex(c, fallback));

async function bytesOf(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('font ' + url + ' ' + res.status);
  return new Uint8Array(await res.arrayBuffer());
}

/** Greedy word wrap that measures with the embedded font. */
export function wrapLine(font, text, size, maxWidth) {
  if (!maxWidth || maxWidth <= 0) return [text];
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? cur + ' ' + w : w;
    if (font.widthOfTextAtSize(next, size) <= maxWidth || !cur) cur = next;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

export async function exportProjectPdf(project, { onProgress = null } = {}) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const fontCache = new Map();
  const getFont = async (family = 'Cairo', weight = 400) => {
    const key = (FONT_FILES[family + ':' + (Number(weight) >= 600 ? '700' : '400')] ? family : 'Cairo') + ':' + (Number(weight) >= 600 ? '700' : '400');
    if (!fontCache.has(key)) fontCache.set(key, await pdf.embedFont(await bytesOf(FONT_FILES[key]), { subset: false }));
    return fontCache.get(key);
  };
  const imageCache = new Map();
  const templateFonts = { 400: await getFont('Cairo', 400), 700: await getFont('Cairo', 700) };
  const fontForTemplate = (fontSpec) => {
    const weight = Number((String(fontSpec).match(/^\s*(\d{3})/) || [])[1] || 400);
    return weight >= 600 ? templateFonts[700] : templateFonts[400];
  };

  let pageIndex = 0;
  for (const page of project.pages) {
    pageIndex += 1;
    onProgress?.({ page: pageIndex, total: project.pages.length });
    const p = pdf.addPage([page.width, page.height]);
    const H = page.height;
    const bg = page.background?.color || '#ffffff';
    p.drawRectangle({ x: 0, y: 0, width: page.width, height: H, color: col(bg, [1, 1, 1]) });
    if (page.template && page.template.id && page.template.id !== 'blank') {
      try { drawTemplate(createPdfCtx(p, H, fontForTemplate), page.template, page); } catch (e) { console.warn('template skipped', e); }
    }

    for (const el of page.elements || []) {
      const x = el.x || 0;
      const top = H - (el.y || 0);
      if (el.type === 'text') {
        const font = await getFont(el.fontFamily, el.fontWeight);
        const size = el.fontSize || 16;
        const lh = size * (el.lineHeight || 1.35);
        const lines = String(el.text ?? '').split('\n').flatMap(l => wrapLine(font, l, size, el.w));
        const anchorX = el.align === 'center' ? x + (el.w || 0) / 2 : el.align === 'left' ? x : x + (el.w || 0);
        lines.forEach((line, i) => {
          const baseline = top - size * 0.86 - i * lh;
          drawTextLine(p, font, line, { x: anchorX, y: baseline, size, color: col(el.fill), align: el.align === 'center' ? 'center' : el.align === 'left' ? 'left' : 'right' });
        });
      } else if (el.type === 'rect') {
        p.drawRectangle({
          x, y: top - (el.h || 0), width: el.w || 0, height: el.h || 0,
          color: el.fill && el.fill !== 'transparent' ? col(el.fill) : undefined,
          borderColor: el.stroke ? col(el.stroke) : undefined,
          borderWidth: el.strokeWidth || 0,
        });
      } else if (el.type === 'ellipse') {
        p.drawEllipse({
          x: x + (el.w || 0) / 2, y: top - (el.h || 0) / 2, xScale: (el.w || 0) / 2, yScale: (el.h || 0) / 2,
          color: el.fill && el.fill !== 'transparent' ? col(el.fill) : undefined,
          borderColor: el.stroke ? col(el.stroke) : undefined,
          borderWidth: el.strokeWidth || 0,
        });
      } else if (el.type === 'line') {
        p.drawLine({ start: { x, y: top }, end: { x: x + (el.w || 0), y: top }, thickness: el.strokeWidth || 1, color: col(el.stroke) });
      } else if (el.type === 'table') {
        const rows = Math.max(1, el.rows || 3);
        const cols = Math.max(1, el.cols || 2);
        const w = el.w || 300, h = el.h || 120;
        const rh = h / rows, cw = w / cols;
        const stroke = el.stroke ? col(el.stroke) : rgb(0.6, 0.65, 0.74);
        p.drawRectangle({ x, y: top - h, width: w, height: h, borderColor: stroke, borderWidth: el.strokeWidth || 1 });
        for (let r = 1; r < rows; r++) p.drawLine({ start: { x, y: top - r * rh }, end: { x: x + w, y: top - r * rh }, thickness: el.strokeWidth || 1, color: stroke });
        for (let c = 1; c < cols; c++) p.drawLine({ start: { x: x + c * cw, y: top }, end: { x: x + c * cw, y: top - h }, thickness: el.strokeWidth || 1, color: stroke });
        if (el.headerFill && el.headerFill !== 'transparent') p.drawRectangle({ x, y: top - rh, width: w, height: rh, color: col(el.headerFill) });
      } else if (el.type === 'image' && el.src) {
        try {
          if (!imageCache.has(el.src)) {
            const b64 = el.src.split(',')[1];
            const bin = atob(b64);
            const u8 = new Uint8Array(bin.length);
            for (let k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k);
            imageCache.set(el.src, el.src.startsWith('data:image/png') ? await pdf.embedPng(u8) : await pdf.embedJpg(u8));
          }
          const img = imageCache.get(el.src);
          p.drawImage(img, { x, y: top - (el.h || 0), width: el.w || 0, height: el.h || 0 });
        } catch { /* unsupported image: skipped, reported by the caller */ }
      }
    }
  }
  pdf.setTitle(project.name || 'PDF Studio');
  pdf.setProducer('PDF STUDIO');
  return pdf.save();
}
