// Replay the Canvas-2D template drawing calls onto a pdf-lib page so template
// backgrounds (ruled paper, grids, dotted paper, forms) are real vectors in the
// exported PDF instead of disappearing.
import { rgb } from '../../vendor/pdf-lib/pdf-lib.esm.min.js';
import { drawTextLine } from './arabicpdf.js';

function colour(value, fallback = [0, 0, 0]) {
  if (typeof value !== 'string') return rgb(...fallback);
  const m = value.trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return rgb(...fallback);
  const n = parseInt(m[1], 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/**
 * @param page pdf-lib page
 * @param H page height in points (canvas y runs downwards, PDF y runs upwards)
 * @param getFont (weight) => pdf-lib font, must be synchronous
 */
export function createPdfCtx(page, H, getFont) {
  const state = { strokeStyle: '#000000', fillStyle: '#000000', lineWidth: 1, font: '400 12px Cairo', textAlign: 'start', direction: 'rtl' };
  const stack = [];
  let path = [];

  const ctx = {
    save() { stack.push({ ...state }); },
    restore() { const s = stack.pop(); if (s) Object.assign(state, s); },
    beginPath() { path = []; },
    moveTo(x, y) { path.push({ t: 'line', pts: [[x, y]] }); },
    lineTo(x, y) { const p = path[path.length - 1]; if (p && p.t === 'line') p.pts.push([x, y]); },
    arc(x, y, r) { path.push({ t: 'circle', x, y, r }); },
    closePath() {},
    setLineDash() {},
    strokeRect(x, y, w, h) {
      page.drawRectangle({ x, y: H - y - h, width: w, height: h, borderColor: colour(state.strokeStyle), borderWidth: state.lineWidth });
    },
    stroke() {
      for (const seg of path) {
        if (seg.t === 'line') {
          for (let i = 1; i < seg.pts.length; i++) {
            const [x1, y1] = seg.pts[i - 1];
            const [x2, y2] = seg.pts[i];
            page.drawLine({ start: { x: x1, y: H - y1 }, end: { x: x2, y: H - y2 }, thickness: state.lineWidth, color: colour(state.strokeStyle) });
          }
        } else if (seg.t === 'circle') {
          page.drawCircle({ x: seg.x, y: H - seg.y, size: seg.r, borderColor: colour(state.strokeStyle), borderWidth: state.lineWidth });
        }
      }
    },
    fill() {
      for (const seg of path) {
        if (seg.t === 'circle') page.drawCircle({ x: seg.x, y: H - seg.y, size: seg.r, color: colour(state.fillStyle) });
      }
    },
    fillText(str, x, y) {
      const font = getFont(state.font);
      if (!font) return;
      const size = Number((state.font.match(/(\d+(?:\.\d+)?)px/) || [])[1] || 12);
      const align = state.textAlign === 'center' ? 'center' : state.textAlign === 'left' ? 'left' : 'right';
      drawTextLine(page, font, String(str), { x, y: H - y, size, color: colour(state.fillStyle), align });
    },
  };

  for (const prop of ['strokeStyle', 'fillStyle', 'lineWidth', 'font', 'textAlign', 'textBaseline', 'direction']) {
    Object.defineProperty(ctx, prop, {
      get: () => state[prop],
      set: (v) => { state[prop] = v; },
    });
  }
  return ctx;
}
