// Ink layer: freehand pen / highlighter strokes, shapes and position-anchored
// comments that sit on top of a PDF page.
//
// Everything is stored in PDF user-space points (origin bottom-left, y up,
// unrotated page space). That is the one space that survives zoom, page
// rotation and export without drifting: the on-screen preview maps points
// through the live PDF.js viewport, and the flatten step hands the same points
// straight to pdf-lib. Nothing is stored in canvas pixels.

export const PALETTE = ['#111827', '#dc2626', '#1d4ed8', '#059669', '#fde047', '#7c3aed'];

/** Transparent highlighter family: laid over the text at 35% with multiply. */
export const HL_PALETTE = ['#fde047', '#86efac', '#f9a8d4', '#67e8f9', '#fdba74'];

/** Neon pen family: each colour is drawn as a halo plus a bright core. */
export const NEON_PALETTE = ['#22d3ee', '#a855f7', '#f472b6', '#4ade80', '#facc15'];

/** Stroke widths in PDF points, per tool and weight. */
/** Glow build-up for the neon pen: [width factor, opacity], brightest core last. */
export const NEON_PASSES = [[5, 0.08], [2.6, 0.16], [1.35, 0.35], [0.55, 0.95]];
export const NEON_CORE_MIX = 0.82;

export const WEIGHTS = {
  pen: [1.6, 2.6, 4.4],
  brush: [9, 14, 20],
  hl: [10, 15, 22],
  neon: [2.4, 3.6, 5.2],
  shape: [1.2, 2, 3.2],
};

export const PIN_R = 9;

export function lighten(c, k = 0.6) {
  return { type: 'RGB', red: c.red + (1 - c.red) * k, green: c.green + (1 - c.green) * k, blue: c.blue + (1 - c.blue) * k };
}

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

/**
 * Variable-width brush: a filled ribbon around the sampled points. Each point
 * carries its own width (`w`, in PDF points), so a fast stroke tapers and a
 * slow one swells. The outline is smoothed the same way as the pen path, and
 * the two ends come back as discs so the tip reads round, not cut off.
 */
export function brushRibbon(pts, map = (p) => p, scale = 1) {
  if (!pts || !pts.length) return { d: '', ends: [] };
  const raw = pts.map(map);
  const rawW = pts.map((p) => Math.max(0.6, (p.w || p.width || 2) * scale));
  if (raw.length === 1) {
    const r = rawW[0] / 2;
    return {
      d: `M ${r2(raw[0].x - r)} ${r2(raw[0].y)} a ${r2(r)} ${r2(r)} 0 1 0 ${r2(r * 2)} 0 a ${r2(r)} ${r2(r)} 0 1 0 ${r2(-r * 2)} 0 Z`,
      ends: [],
    };
  }
  // resample so the outline follows the hand instead of the event rate
  const maxStep = Math.max(1.2, 2 * scale);
  const P = [raw[0]], W = [rawW[0]];
  for (let i = 1; i < raw.length; i++) {
    const a = raw[i - 1], b = raw[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.ceil(d / maxStep));
    for (let k = 1; k <= n; k++) {
      P.push({ x: a.x + (b.x - a.x) * (k / n), y: a.y + (b.y - a.y) * (k / n) });
      W.push(rawW[i - 1] + (rawW[i] - rawW[i - 1]) * (k / n));
    }
  }
  // soften the width curve so the outline swells and tapers instead of flaring
  for (let pass = 0; pass < 6; pass++) {
    const W2 = W.slice();
    for (let i = 1; i < W.length - 1; i++) W2[i] = (W[i - 1] + W[i] * 2 + W[i + 1]) / 4;
    for (let i = 0; i < W.length; i++) W[i] = W2[i];
  }
  const left = [], right = [];
  for (let i = 0; i < P.length; i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
    let dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    const hw = Math.max(0.4, W[i] / 2);
    left.push({ x: P[i].x - dy * hw, y: P[i].y + dx * hw });
    right.push({ x: P[i].x + dy * hw, y: P[i].y - dx * hw });
  }
  const side = (arr) => {
    let d = `M ${r2(arr[0].x)} ${r2(arr[0].y)}`;
    for (let i = 1; i < arr.length - 1; i++) {
      const mx = (arr[i].x + arr[i + 1].x) / 2, my = (arr[i].y + arr[i + 1].y) / 2;
      d += ` Q ${r2(arr[i].x)} ${r2(arr[i].y)} ${r2(mx)} ${r2(my)}`;
    }
    const last = arr[arr.length - 1];
    return d + ` L ${r2(last.x)} ${r2(last.y)}`;
  };
  let d = side(left);
  for (let i = right.length - 1; i >= 0; i--) d += ` L ${r2(right[i].x)} ${r2(right[i].y)}`;
  d += ' Z';
  const n = P.length - 1;
  return { d, ends: [{ x: P[0].x, y: P[0].y, r: W[0] / 2 }, { x: P[n].x, y: P[n].y, r: W[n] / 2 }] };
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
  if (it.type === 'stroke' || it.type === 'brush') {
    const tol = Math.max(6, (it.width || 2) / 2 + pad);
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
      if (it.type === 'stroke' && it.tool === 'neon') {
        // glow: two wide low-opacity passes under a bright core, so it reads
        // as light in any viewer without needing a blur filter
        const d = smoothPath(it.pts, flip);
        const core = lighten(col, NEON_CORE_MIX);
        for (const [k, op] of NEON_PASSES) {
          page.drawSvgPath(d, {
            x: 0, y: H, borderColor: k <= 0.6 ? core : col, borderWidth: it.width * k,
            borderOpacity: op, borderLineCap: LineCapStyle.Round,
          });
        }
      } else if (it.type === 'stroke') {
        page.drawSvgPath(smoothPath(it.pts, flip), {
          x: 0, y: H,
          borderColor: col,
          borderWidth: it.width,
          borderOpacity: it.tool === 'hl' ? 0.35 : 1,
          borderLineCap: LineCapStyle.Round,
          blendMode: it.tool === 'hl' ? BlendMode.Multiply : undefined,
        });
      } else if (it.type === 'brush') {
        const halo = brushRibbon(it.pts, flip, 1.45);
        page.drawSvgPath(halo.d, { x: 0, y: H, color: col, opacity: 0.18, borderWidth: 0 });
        for (const e of halo.ends) page.drawEllipse({ x: e.x, y: e.y, xScale: e.r, yScale: e.r, color: col, opacity: 0.18 });
        const body = brushRibbon(it.pts, flip, 1);
        page.drawSvgPath(body.d, { x: 0, y: H, color: col, borderWidth: 0 });
        for (const e of body.ends) page.drawEllipse({ x: e.x, y: e.y, xScale: e.r, yScale: e.r, color: col });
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
