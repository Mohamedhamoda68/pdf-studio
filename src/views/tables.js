// Tables: find tables drawn with real rules on a page, read the text inside each
// cell, and hand it back as an HTML preview plus CSV.
//
// The path coordinates PDF.js reports come from the content stream *before* the
// page's transform matrix is applied, while text coordinates are already in page
// space - so the walker below tracks the CTM (save/restore/transform) and moves
// every segment into page space before looking for a grid.
import { h, download } from '../core/util.js';
import { getTab } from '../core/store.js';
import { toastOk, toastErr, toastWarn } from '../ui/toast.js';
import { fixArabicExtraction } from '../pdf/arfix.js';

const TOL = 2.5;
const IDENT = [1, 0, 0, 1, 0, 0];

function mul(m, c) {
  return [
    m[0] * c[0] + m[1] * c[2],
    m[0] * c[1] + m[1] * c[3],
    m[2] * c[0] + m[3] * c[2],
    m[2] * c[1] + m[3] * c[3],
    m[4] * c[0] + m[5] * c[2] + c[4],
    m[4] * c[1] + m[5] * c[3] + c[5],
  ];
}

const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

function flatPath(el) {
  if (!el) return null;
  if (Array.isArray(el) || ArrayBuffer.isView(el)) return Array.from(el);
  if (typeof el === 'object') {
    const keys = Object.keys(el).filter((k) => /^\d+$/.test(k)).map(Number).sort((a, b) => a - b);
    if (keys.length) return keys.map((k) => el[k]);
  }
  return null;
}

export function collectSegments(ops, OPS) {
  const hz = [], vt = [];
  let ctm = IDENT.slice();
  const stack = [];
  const push = (x1, y1, x2, y2) => {
    const [ax, ay] = apply(ctm, x1, y1);
    const [bx, by] = apply(ctm, x2, y2);
    if (Math.abs(ay - by) < 0.6 && Math.abs(bx - ax) > 3) hz.push({ y: ay, a: Math.min(ax, bx), b: Math.max(ax, bx) });
    else if (Math.abs(ax - bx) < 0.6 && Math.abs(by - ay) > 3) vt.push({ x: ax, a: Math.min(ay, by), b: Math.max(ay, by) });
  };
  for (let k = 0; k < ops.fnArray.length; k++) {
    const fn = ops.fnArray[k];
    const args = ops.argsArray[k];
    if (fn === OPS.save) { stack.push(ctm.slice()); continue; }
    if (fn === OPS.restore) { ctm = stack.pop() || IDENT.slice(); continue; }
    if (fn === OPS.transform) {
      const n = Array.from(args || []).slice(0, 6);
      if (n.length === 6) ctm = mul(n, ctm);
      continue;
    }
    if (fn === OPS.rectangle) {
      const [x, y, w, hh] = Array.from(args || []);
      if ([x, y, w, hh].every((v) => typeof v === 'number')) {
        push(x, y, x + w, y); push(x, y + hh, x + w, y + hh);
        push(x, y, x, y + hh); push(x + w, y, x + w, y + hh);
      }
      continue;
    }
    if (fn !== OPS.constructPath || !args) continue;
    const list = Array.isArray(args[1]) ? args[1] : [args[1]];
    for (const el of list) {
      const flat = flatPath(el);
      if (!flat) continue;
      let i = 0, cx = 0, cy = 0, sx = 0, sy = 0;
      while (i < flat.length) {
        const op = flat[i++];
        if (op === 0) { cx = flat[i++]; cy = flat[i++]; sx = cx; sy = cy; }
        else if (op === 1) { const nx = flat[i++], ny = flat[i++]; push(cx, cy, nx, ny); cx = nx; cy = ny; }
        else if (op === 2) { i += 6; }
        else if (op === 3) {
          const x = flat[i++], y = flat[i++], w = flat[i++], hh = flat[i++];
          push(x, y, x + w, y); push(x, y + hh, x + w, y + hh); push(x, y, x, y + hh); push(x + w, y, x + w, y + hh);
        } else if (op === 4) { push(cx, cy, sx, sy); cx = sx; cy = sy; }
        else break;
      }
    }
  }
  return { h: hz, v: vt };
}

function cluster(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const out = [];
  for (const v of sorted) if (!out.length || Math.abs(v - out[out.length - 1]) > TOL) out.push(v);
  return out;
}

export function buildGrid(segs, pageBox) {
  const near = (a, b) => Math.abs(a - b) < TOL;
  if (pageBox) {
    segs = {
      h: segs.h.filter((l) => (l.b - l.a) < pageBox.w * 0.9),
      v: segs.v.filter((l) => (l.b - l.a) < pageBox.h * 0.9),
    };
  }
  const hKeep = segs.h.filter((l) => segs.v.some((v) => near(v.x, l.a)) && segs.v.some((v) => near(v.x, l.b)));
  const vKeep = segs.v.filter((l) => segs.h.some((hh) => near(hh.y, l.a)) && segs.h.some((hh) => near(hh.y, l.b)));
  if (hKeep.length < 2 || vKeep.length < 2) return null;
  segs = { h: hKeep, v: vKeep };
  const xs = cluster(segs.v.map((s) => s.x));
  let ys = cluster(segs.h.map((s) => s.y)).sort((a, b) => b - a);
  if (xs.length < 2 || ys.length < 2) return null;
  if ((xs.length - 1) * (ys.length - 1) > 900) return null;
  // a band much taller than the median band is page text that happens to sit
  // between two rules, not a table row
  const heights = ys.slice(0, -1).map((y, i) => y - ys[i + 1]);
  const med = heights.slice().sort((a, b) => a - b)[Math.floor(heights.length / 2)] || 0;
  if (med > 0) {
    const keep = [ys[0]];
    for (let i = 1; i < ys.length; i++) {
      const last = keep[keep.length - 1];
      if (last - ys[i] <= med * 2.6) keep.push(ys[i]);
    }
    if (keep.length >= 2) ys = keep;
  }
  return { xs, ys };
}

function cellOf(grid, x, y) {
  for (let r = 0; r < grid.ys.length - 1; r++) {
    if (y <= grid.ys[r] + TOL && y >= grid.ys[r + 1] - TOL) {
      for (let c = 0; c < grid.xs.length - 1; c++) {
        if (x >= grid.xs[c] - TOL && x <= grid.xs[c + 1] + TOL) return { r, c };
      }
    }
  }
  return null;
}

export async function mount(root) {
  const wrap = h('div', { class: 'page' });
  root.append(wrap);
  wrap.append(h('h2', { style: { margin: '0 0 6px' }, text: 'الجداول' }));
  wrap.append(h('p', { class: 'small muted', style: { margin: '0 0 14px' }, text: 'بيدوّر على الجداول المرسومة بخطوط حقيقية في الصفحة، بيقرأ نص كل خلية، وبيطلّعه جدول HTML + CSV تقدر تنسخه أو تنزّله. مش صورة.' }));
  const tab = getTab();
  if (!tab) {
    wrap.append(h('div', { class: 'card' }, [h('h3', { text: 'افتح ملف PDF الأول' })]));
    return () => {};
  }

  const status = h('div', { class: 'small muted', style: { marginTop: '10px' }, text: 'جاري البحث عن جداول…' });
  const out = h('div', {});
  wrap.append(h('div', { class: 'card' }, [out, status]));

  try {
    const pdfjs = await import('../../vendor/pdfjs/pdf.min.mjs');
    const OPS = pdfjs.OPS;
    const found = [];
    const n = Math.min(tab.numPages, 100);
    for (let i = 1; i <= n; i++) {
      const page = await tab.pdfjsDoc.getPage(i);
      const ops = await page.getOperatorList();
      const segs = collectSegments(ops, OPS);
      const grid = buildGrid(segs, { w: page.view[2] - page.view[0], h: page.view[3] - page.view[1] });
      if (!grid) continue;
      const tc = await page.getTextContent();
      const rows = grid.ys.length - 1, cols = grid.xs.length - 1;
      const cells = Array.from({ length: rows }, () => Array.from({ length: cols }, () => []));
      let placed = 0;
      for (const it of tc.items) {
        if (!it.str || !it.str.trim()) continue;
        const pos = cellOf(grid, it.transform[4], it.transform[5]);
        if (!pos) continue;
        cells[pos.r][pos.c].push({ x: it.transform[4], w: it.width || 0, str: it.str });
        placed++;
      }
      if (placed < 2) continue;
      const isRtlTable = cells.flat().some((c) => c.some((o) => /[\u0600-\u06FF\uFB50-\uFEFF]/.test(o.str)));
      const table = cells.map((r) => r.map((c) => {
        const sorted = c.sort((a, b) => a.x - b.x);
        const joined = sorted.map((o) => o.str).join('');
        const rtl = /[\u0600-\u06FF\uFB50-\uFEFF]/.test(joined);
        const seq = rtl ? sorted.slice().reverse() : sorted;
        let out2 = '';
        for (let i = 0; i < seq.length; i++) {
          if (i) {
            // a real word space is the gap left after the previous glyph advance
            const prev = seq[i - 1], cur = seq[i];
            const gap = rtl ? prev.x - (cur.x + cur.w) : cur.x - (prev.x + prev.w);
            if (gap > 1.4) out2 += ' ';
          }
          out2 += seq[i].str;
        }
        return fixArabicExtraction(out2.replace(/\s+/g, ' ').trim());
      }));
      // an RTL table reads right to left, so its first column is the rightmost one
      const ordered = isRtlTable ? table.map((r) => r.slice().reverse()) : table;
      found.push({ page: i, table: ordered, rows, cols, rtl: isRtlTable });
      status.textContent = `فحصت ${i} من ${n} صفحة — لقيت ${found.length} جدول…`;
    }

    if (!found.length) {
      status.textContent = 'مفيش جدول مرسوم بخطوط اتلقى في الصفحات اللي اتفحصت.';
      toastWarn('مفيش جداول مرسومة بخطوط');
      return () => {};
    }

    status.textContent = `لقيت ${found.length} جدول في ${found.length} صفحة.`;
    for (const t of found) {
      const csvBtn = h('button', { class: 'btn btn-sm', text: 'تنزيل CSV' });
      csvBtn.onclick = () => {
        const esc = (v) => '"' + String(v).replace(/"/g, '""') + '"';
        const csv = t.table.map((r) => r.map(esc).join(',')).join('\n');
        download(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }), `page-${t.page}-table.csv`, 'text/csv');
      };
      const htmlBtn = h('button', { class: 'btn btn-sm', text: 'تنزيل HTML' });
      htmlBtn.onclick = () => {
        const esc = (c) => String(c).replace(/&/g, '&amp;').replace(/</g, '&lt;');
        const html = `<!doctype html><meta charset="utf-8"><table border="1" dir="rtl">${t.table.map((r) => '<tr>' + r.map((c) => `<td>${esc(c)}</td>`).join('') + '</tr>').join('')}</table>`;
        download(new Blob([html], { type: 'text/html;charset=utf-8' }), `page-${t.page}-table.html`, 'text/html');
      };
      out.append(h('div', { style: { marginBottom: '18px' } }, [
        h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', marginBottom: '6px' } }, [
          h('strong', { text: `جدول في صفحة ${t.page}` }),
          h('span', { class: 'small muted', text: `${t.rows} صف × ${t.cols} عمود${t.rtl ? ' · الأعمدة بترتيب القراءة من اليمين' : ''}` }),
          csvBtn, htmlBtn,
        ]),
        h('div', { style: { overflowX: 'auto' } }, [
          h('table', { class: 'table', style: { borderCollapse: 'collapse', width: '100%', fontSize: '13px' } }, [
            h('tbody', {}, t.table.map((r) => h('tr', {}, r.map((c) => h('td', { style: { border: '1px solid rgba(15,23,42,.14)', padding: '6px 8px', textAlign: 'right' }, text: c || '—' }))))),
          ]),
        ]),
      ]));
    }
    toastOk(`لقيت ${found.length} جدول`);
  } catch (e) {
    console.error(e);
    status.textContent = 'تعذر التحليل: ' + (e?.message || e);
    toastErr('تعذر قراءة الجداول');
  }

  wrap.append(h('p', { class: 'small muted', style: { marginTop: '12px' }, text: 'حدود: بيكشف الجداول اللي ليها خطوط (حدود خلايا). الجداول المرسومة بالمسافات من غير خطوط مش بتتكشف. الخلايا المدمجة بتطلع في أول مربع. نص الخلية بيترتّب حسب مواضع الحروف على الصفحة.' }));
  return () => {};
}
