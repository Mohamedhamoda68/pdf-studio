// Extract the images embedded in the open PDF at their own pixel size, and
// download them as PNG files (individually or as one zip). Everything happens
// in the browser; nothing is uploaded.
import { h, download } from '../core/util.js';
import { getTab } from '../core/store.js';
import { toastOk, toastErr, toastWarn } from '../ui/toast.js';
import { renderPageBitmap } from '../pdf/raster.js';

const MAX_PAGES = 200;

/* ---------- tiny zip writer (store, no compression) ---------- */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function makeZip(files) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.bytes);
    const local = new Uint8Array(30 + name.length);
    const dv = new DataView(local.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint16(4, 20, true);
    dv.setUint16(6, 0, true);
    dv.setUint16(8, 0, true);
    dv.setUint16(10, 0, true);
    dv.setUint16(12, 0, true);
    dv.setUint32(14, crc, true);
    dv.setUint32(18, f.bytes.length, true);
    dv.setUint32(22, f.bytes.length, true);
    dv.setUint16(26, name.length, true);
    dv.setUint16(28, 0, true);
    local.set(name, 30);
    parts.push(local, f.bytes);
    const cd = new Uint8Array(46 + name.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, f.bytes.length, true);
    cv.setUint32(24, f.bytes.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cd.set(name, 46);
    central.push(cd);
    offset += local.length + f.bytes.length;
  }
  const cdSize = central.reduce((a, c) => a + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  const total = offset + cdSize + end.length;
  const out = new Uint8Array(total);
  let p = 0;
  for (const part of parts) { out.set(part, p); p += part.length; }
  for (const c of central) { out.set(c, p); p += c.length; }
  out.set(end, p);
  return out;
}

/* ---------- image conversion ---------- */

function toCanvas(img) {
  const { width, height, kind, data } = img;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!data) {
    const src = img.bitmap || (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap ? img : null);
    if (src) { ctx.drawImage(src, 0, 0); return canvas; }
    return null;
  }
  const out = ctx.createImageData(width, height);
  if (kind === 3) {
    out.data.set(data);
  } else if (kind === 2) {
    for (let i = 0, j = 0; i < width * height; i++, j += 3) {
      out.data[i * 4] = data[j];
      out.data[i * 4 + 1] = data[j + 1];
      out.data[i * 4 + 2] = data[j + 2];
      out.data[i * 4 + 3] = 255;
    }
  } else if (kind === 1) {
    // 1 bit per pixel, row padded to a byte
    const rowBytes = (width + 7) >> 3;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const bit = (data[y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1;
        const v = bit ? 255 : 0;
        const i = (y * width + x) * 4;
        out.data[i] = out.data[i + 1] = out.data[i + 2] = v;
        out.data[i + 3] = 255;
      }
    }
  } else {
    return null;
  }
  ctx.putImageData(out, 0, 0);
  return canvas;
}

function canvasToBytes(canvas) {
  return new Promise((res) => canvas.toBlob(async (blob) => res(new Uint8Array(await blob.arrayBuffer())), 'image/png'));
}

export async function mount(root) {
  const wrap = h('div', { class: 'page' });
  root.append(wrap);
  wrap.append(h('h2', { style: { margin: '0 0 6px' }, text: 'الصور' }));
  wrap.append(h('p', { class: 'small muted', style: { margin: '0 0 14px' }, text: 'كل صورة مدمجة في الملف، بكسلها الأصلي، تنزيلها PNG منفردة أو كلها في ملف ZIP. الاستخراج بيحصل في المتصفح؛ مفيش رفع لأي حاجة.' }));
  const tab = getTab();
  if (!tab) {
    wrap.append(h('div', { class: 'card' }, [
      h('h3', { style: { margin: '0 0 6px' }, text: 'افتح ملف PDF الأول' }),
      h('p', { class: 'small muted', style: { margin: '0', text: 'الأداة بتشتغل على الملف المفتوح في القارئ.' } }),
    ]));
    return () => {};
  }

  const status = h('div', { class: 'small muted', style: { marginTop: '10px' }, text: 'جاري البحث عن الصور…' });
  const grid = h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '14px', marginTop: '12px' } });
  const zipBtn = h('button', { class: 'btn btn-primary', text: 'تنزيل الكل ZIP', style: { display: 'none' } });
  const card = h('div', { class: 'card' }, [h('div', { class: 'row', style: { gap: '8px', alignItems: 'center' } }, [zipBtn]), grid, status]);
  wrap.append(card);

  const found = [];
  try {
    const pdfjs = await import('../../vendor/pdfjs/pdf.min.mjs');
    const OPS = pdfjs.OPS;
    const pages = Math.min(tab.numPages, MAX_PAGES);
    const seen = new Set();
    for (let i = 1; i <= pages; i++) {
      const page = await tab.pdfjsDoc.getPage(i);
      const ops = await page.getOperatorList();
      {
        const vp0 = page.getViewport({ scale: 0.2 });
        const scratch = document.createElement('canvas');
        scratch.width = Math.max(1, Math.ceil(vp0.width));
        scratch.height = Math.max(1, Math.ceil(vp0.height));
        try { await renderPageBitmap(page, vp0, scratch, { background: '#fff' }).promise; } catch { /* keep going */ }
      }
      for (let k = 0; k < ops.fnArray.length; k++) {
        const fn = ops.fnArray[k];
        let img = null;
        let key = null;
        if (fn === OPS.paintImageXObject || fn === OPS.paintJpegXObject) {
          const id = ops.argsArray[k]?.[0];
          if (typeof id !== 'string' || seen.has(id)) continue;
          seen.add(id);
          img = await new Promise((res) => {
            try { page.objs.get(id, res); } catch { res(null); }
            setTimeout(() => res(null), 800);
          });
          key = id;
        } else if (fn === OPS.paintInlineImageXObject) {
          img = ops.argsArray[k]?.[0];
        }
        if (!img || !img.width) continue;
        const canvas = toCanvas(img);
        if (!canvas) continue;
        found.push({ page: i, w: img.width, h: img.height, canvas, key });
      }
      status.textContent = `فحصت ${i} من ${pages} صفحة — لقيت ${found.length} صورة…`;
    }

    if (!found.length) {
      status.textContent = 'مفيش صور مدمجة في الملف ده.';
      toastWarn('مفيش صور مدمجة');
      return () => {};
    }

    status.textContent = `لقيت ${found.length} صورة في ${found[found.length - 1].page} صفحة.`;
    const zipFiles = [];
    for (let i = 0; i < found.length; i++) {
      const f = found[i];
      const thumb = h('canvas', { style: { width: '100%', borderRadius: '8px', border: '1px solid rgba(15,23,42,.12)', background: '#fff' } });
      const scale = Math.min(1, 300 / f.w);
      thumb.width = f.w;
      thumb.height = f.h;
      thumb.style.height = 'auto';
      thumb.getContext('2d').drawImage(f.canvas, 0, 0);
      const name = `page-${f.page}-image-${i + 1}-${f.w}x${f.h}.png`;
      const btn = h('button', { class: 'btn btn-sm', text: 'تنزيل PNG' });
      btn.onclick = async () => {
        const bytes = await canvasToBytes(f.canvas);
        download(new Blob([bytes], { type: 'image/png' }), name, 'image/png');
      };
      grid.append(h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } }, [
        thumb,
        h('div', { class: 'small muted', text: `صفحة ${f.page} · ${f.w}×${f.h} بكسل` }),
        btn,
      ]));
      zipFiles.push({ name, bytes: await canvasToBytes(f.canvas) });
    }
    zipBtn.style.display = 'inline-flex';
    zipBtn.onclick = () => {
      const zip = makeZip(zipFiles);
      download(new Blob([zip], { type: 'application/zip' }), (tab.name || 'document').replace(/\.pdf$/i, '') + '-images.zip', 'application/zip');
    };
    toastOk(`تم استخراج ${found.length} صورة`);
  } catch (e) {
    console.error(e);
    status.textContent = 'تعذر الاستخراج: ' + (e?.message || e);
    toastErr('تعذر الاستخراج');
  }

  wrap.append(h('p', { class: 'small muted', style: { marginTop: '12px' }, text: 'حدود: الصور بتتصدّر PNG بعد فك الضغط — لو الأصل JPEG بيتعاد ترميزه PNG (نفس البكسلات، حجم أكبر). الصور اللي بترسم كأوامر متجهة (vector) مش صور مدمجة، فمش بتظهر هنا. الصور المدمجة جوّه Form XObject بتتقرأ عادي.' }));
  return () => {};
}
