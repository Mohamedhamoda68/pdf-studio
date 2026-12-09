// Ink layer: freehand pen / highlighter strokes, shapes and position-anchored
// comments that sit on top of a PDF page.
//
// Everything is stored in PDF user-space points (origin bottom-left, y up,
// unrotated page space). That is the one space that survives zoom, page
// rotation and export without drifting: the on-screen preview maps points
// through the live PDF.js viewport, and the flatten step hands the same points
// straight to pdf-lib. Nothing is stored in canvas pixels.

export const PALETTE = ['#111827', '#dc2626', '#1d4ed8', '#059669', '#fde047', '#7c3aed'];

/** Stroke widths in PDF points, per tool and weight. */
export const WEIGHTS = {
  pen: [1.6, 2.6, 4.4],
  hl: [10, 15, 22],
  shape: [1.2, 2, 3.2],
};

export const PIN_R = 9;

export function hexToRgb(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return { type: 'RGB', red: ((n >> 16) & 255) / 255, green: ((n >> 8) & 255) / 255, blue: (n & 255) / 255 };
}

/* ---------- coordinate mapping (viewport <-> PDF user space) ---------- */

export function viewportToPdf(vp, px, py) {
  const [a, b, c, d, e, f] = vp.transform;
  const det = a * d - b * c || 1;
  const ia = d / det, ib = -b / det, ic = -c / det, id = a / det;
  const ie = -(ia * e + ic * f), iff = -(ib * e + id * f);
  return { x: ia * px + ic * py + ie, y: ib * px + id * py + iff };
}

export function pdfToViewport(vp, x, y) {
  const [a, b, c, d, e, f] = vp.transform;
  return { x: a * x + c * y + e, y: b * x + d * y + f };
}

/** Pixels per PDF point for a viewport, whatever its rotation. */
export function viewportScale(vp) {
  const [a, b] = vp.transform;
  return Math.hypot(a, b) || 1;
}

/* ---------- path building ---------- */

const r2 = (n) => Math.round(n * 100) / 100;

/**
 * Smooth polyline through the sampled points: a quadratic curve whose control
 * point is each sample and whose end point is the midpoint to the next sample.
 * That is what keeps a fast pen stroke from looking like a chain of corners.
 */
export function smoothPath(points, map = (p) => p) {
  if (!points || !points.length) return '';
  const pts = points.map(map);
  if (pts.length === 1) return `M ${r2(pts[0].x)} ${r2(pts[0].y)} l 0.01 0`;
  let d = `M ${r2(pts[0].x)} ${r2(pts[0].y)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) / 2;
    const my = (pts[i].y + pts[i + 1].y) / 2;
    d += ` Q ${r2(pts[i].x)} ${r2(pts[i].y)} ${r2(mx)} ${r2(my)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${r2(last.x)} ${r2(last.y)}`;
  return d;
}

/** Arrow: shaft plus two head strokes, as separate sub-paths. */
export function arrowPath(it, map = (p) => p) {
  const a = map({ x: it.x0, y: it.y0 });
  const b = map({ x: it.x1, y: it.y1 });
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const head = Math.min(Math.max(6, len * 0.28), 18);
  const spread = 0.42;
  const h1 = { x: b.x - head * Math.cos(ang - spread), y: b.y - head * Math.sin(ang - spread) };
  const h2 = { x: b.x - head * Math.cos(ang + spread), y: b.y - head * Math.sin(ang + spread) };
  return `M ${r2(a.x)} ${r2(a.y)} L ${r2(b.x)} ${r2(b.y)} M ${r2(h1.x)} ${r2(h1.y)} L ${r2(b.x)} ${r2(b.y)} L ${r2(h2.x)} ${r2(h2.y)}`;
}

export function rectOf(it) {
  return { x: Math.min(it.x0, it.x1), y: Math.min(it.y0, it.y1), w: Math.abs(it.x1 - it.x0), h: Math.abs(it.y1 - it.y0) };
}

/* ---------- hit testing (PDF space) ---------- */

function segDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - x1) * dx + (py - y1) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/** Is (x,y) on this item? Coordinates are PDF points. */
export function hitItem(it, x, y, pad = 4) {
  if (it.type === 'stroke') {
    const tol = Math.max(4, it.width / 2 + pad);
    if (it.pts.length === 1) return Math.hypot(x - it.pts[0].x, y - it.pts[0].y) <= tol;
    for (let i = 1; i < it.pts.length; i++) {
      if (segDist(x, y, it.pts[i - 1].x, it.pts[i - 1].y, it.pts[i].x, it.pts[i].y) <= tol) return true;
    }
    return false;
  }
  if (it.type === 'pin') return Math.hypot(x - it.x, y - it.y) <= PIN_R + pad;
  if (it.type === 'line') return segDist(x, y, it.x0, it.y0, it.x1, it.y1) <= Math.max(4, it.width + pad);
  if (it.type === 'image') {
    return x >= it.x && x <= it.x + it.w && y >= it.y && y <= it.y + it.h;
  }
  if (it.type === 'text') {
    // width is approximated here; the editor measures it exactly for the outline
    const size = it.size || 14;
    const w = it.w || String(it.text || '').length * size * 0.55;
    // y up: baseline at it.y, ascenders above it, descenders slightly below
    return x >= it.x - 2 && x <= it.x + w + 2 && y >= it.y - size * 0.3 && y <= it.y + size * 0.95;
  }
  const rc = rectOf(it);
  const inside = x >= rc.x && x <= rc.x + rc.w && y >= rc.y && y <= rc.y + rc.h;
  if (it.type === 'ellipse') {
    const cx = rc.x + rc.w / 2, cy = rc.y + rc.h / 2;
    const rx = Math.max(0.5, rc.w / 2), ry = Math.max(0.5, rc.h / 2);
    const v = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
    return v <= 1.08;
  }
  return inside;
}

/** Topmost item at a point on a page, or null. */
export function itemAt(items, page, x, y, pad = 4) {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.page !== page) continue;
    if (hitItem(it, x, y, pad)) return it;
  }
  return null;
}

/* ---------- flatten into the PDF ---------- */

/**
 * Draw every item into a copy of the document and return the new bytes.
 * Strokes become stroked vector paths (not bitmaps), so they stay sharp at any
 * zoom and keep their place on a page that carries a /Rotate entry.
 */
export async function flattenInk(tab, items, { onProgress } = {}) {
  const { PDFDocument, rgb, BlendMode, LineCapStyle, StandardFonts } = await import('../../vendor/pdf-lib/pdf-lib.esm.min.js');
  const fk = await import('../../vendor/pdf-lib/fontkit.es.min.js');
  const { drawTextLine } = await import('./arabicpdf.js');
  const doc = await PDFDocument.load(tab.bytes.slice(0));
  doc.registerFontkit(fk.default || fk);
  const raw = await (await fetch(new URL('assets/fonts/pdf/Cairo-Regular.ttf', location.href))).arrayBuffer();
  const font = await doc.embedFont(raw, { subset: false });
  const helv = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages = doc.getPages();
  for (let i = 0; i < pages.length; i++) {
    onProgress?.(i + 1, pages.length);
    const page = pages[i];
    const H = page.getHeight();
    const flip = (p) => ({ x: p.x, y: H - p.y });
    let pinNo = 0;
    for (const it of items) {
      if (it.page !== i + 1) continue;
      const col = hexToRgb(it.color);
      if (it.type === 'stroke') {
        page.drawSvgPath(smoothPath(it.pts, flip), {
          x: 0, y: H,
          borderColor: col,
          borderWidth: it.width,
          borderOpacity: it.tool === 'hl' ? 0.35 : 1,
          borderLineCap: LineCapStyle.Round,
          blendMode: it.tool === 'hl' ? BlendMode.Multiply : undefined,
        });
      } else if (it.type === 'rect' || it.type === 'drect') {
        const rc = rectOf(it);
        page.drawRectangle({
          x: rc.x, y: rc.y, width: rc.w, height: rc.h,
          borderColor: col, borderWidth: it.width,
          borderDashArray: it.type === 'drect' ? [6, 4] : undefined,
        });
      } else if (it.type === 'ellipse') {
        const rc = rectOf(it);
        page.drawEllipse({
          x: rc.x + rc.w / 2, y: rc.y + rc.h / 2,
          xScale: Math.max(1, rc.w / 2), yScale: Math.max(1, rc.h / 2),
          borderColor: col, borderWidth: it.width,
          borderDashArray: it.dashed ? [6, 4] : undefined,
        });
      } else if (it.type === 'line') {
        page.drawSvgPath(arrowPath(it, flip), {
          x: 0, y: H, borderColor: col, borderWidth: it.width, borderLineCap: LineCapStyle.Round,
        });
      } else if (it.type === 'text') {
        // the on-screen anchor is the baseline start of the line and the text
        // grows to the right from it, so the export must not flip y or right-align
        drawTextLine(page, font, it.text || '', {
          x: it.x, y: it.y, size: it.size || 14, color: col, align: 'left',
        });
      } else if (it.type === 'image' && it.bytes) {
        const bytes = Uint8Array.from(it.bytes);
        const img = /png/i.test(it.mime) ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
        page.drawImage(img, { x: it.x, y: it.y, width: it.w, height: it.h });
      } else if (it.type === 'pin') {
        pinNo += 1;
        const cy = it.y;   // item coords are already PDF user space (y up), same as pdf-lib
        page.drawEllipse({
          x: it.x, y: cy, xScale: PIN_R, yScale: PIN_R,
          color: col, borderColor: rgb(1, 1, 1), borderWidth: 1.4,
        });
        const label = String(pinNo);
        const nw = helv.widthOfTextAtSize(label, 10);
        page.drawText(label, { x: it.x - nw / 2, y: cy - 3.6, size: 10, font: helv, color: rgb(1, 1, 1) });
        const text = (it.text || '').trim();
        if (text) {
          const size = 9;
          const tw = font.widthOfTextAtSize(text, size);
          const padX = 4, padY = 3;
          let tx = it.x - PIN_R - 6;          // note sits to the left of the badge
          if (tx - tw - padX * 2 < 2) tx = it.x + PIN_R + 6 + tw + padX;  // no room: flip to the right
          const boxX = tx - tw - padX;
          page.drawRectangle({
            x: boxX, y: cy - size / 2 - padY, width: tw + padX * 2, height: size + padY * 2,
            color: rgb(1, 1, 1), opacity: 0.92, borderColor: col, borderWidth: 0.6,
          });
          drawTextLine(page, font, text, {
            x: tx, y: cy - size / 2 + 0.4, size,
            color: { type: 'RGB', red: 0.07, green: 0.09, blue: 0.15 }, align: 'right',
          });
        }
      }
    }
  }
  return doc.save();
}
