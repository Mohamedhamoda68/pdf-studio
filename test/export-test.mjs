import fs from 'node:fs';
import path from 'node:path';
// node-side fetch shim so the browser module can load fonts from the project
globalThis.fetch = async (url) => {
  const p = path.resolve(process.cwd(), String(url));
  const buf = fs.readFileSync(p);
  return { ok: true, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
};
const { exportProjectPdf } = await import('../src/pdf/exportpdf.js');

const W = 595.28, H = 841.89;
const project = {
  name: 'تقرير عربي',
  doc: { size: 'A4', orientation: 'portrait', width: W, height: H, margin: 40 },
  pages: [{
    width: W, height: H,
    background: { type: 'color', color: '#ffffff' },
    template: { id: 'blank', color: '#c9d2e3', opts: {} },
    elements: [
      { id: 't1', type: 'text', x: 40, y: 60, w: 515, h: 40, text: 'تقرير عربي كامل من PDF STUDIO', fontFamily: 'Tajawal', fontWeight: '700', fontSize: 26, fill: '#151922', align: 'right', lineHeight: 1.3 },
      { id: 't2', type: 'text', x: 40, y: 120, w: 515, h: 120, text: 'هذا نص عربي حقيقي داخل ملف PDF بخط مضمّن، مع كلمات إنجليزية مثل PDF Studio وأرقام 123 و456، ويجب أن يلتف النص على أكثر من سطر عند الحاجة إلى ذلك داخل عرض العنصر المحدد.', fontFamily: 'Cairo', fontWeight: '400', fontSize: 13, fill: '#333a45', align: 'right', lineHeight: 1.6 },
      { id: 'r1', type: 'rect', x: 40, y: 250, w: 240, h: 70, fill: '#eef2ff', stroke: '#2f62ff', strokeWidth: 1.5 },
      { id: 't3', type: 'text', x: 40, y: 268, w: 240, h: 30, text: 'ملاحظة داخل مربع', fontFamily: 'Cairo', fontWeight: '700', fontSize: 14, fill: '#2f62ff', align: 'center', lineHeight: 1.3 },
      { id: 'tb', type: 'table', x: 40, y: 350, w: 515, h: 160, rows: 4, cols: 3, stroke: '#9aa7bd', strokeWidth: 1, headerFill: '#eef2f9' },
      { id: 'l1', type: 'line', x: 40, y: 540, w: 515, h: 2, stroke: '#151922', strokeWidth: 1 },
      { id: 't4', type: 'text', x: 40, y: 560, w: 515, h: 30, text: 'بسم الله الرحمن الرحيم', fontFamily: 'Cairo', fontWeight: '400', fontSize: 18, fill: '#151922', align: 'center', lineHeight: 1.3 },
    ],
  }],
};
const bytes = await exportProjectPdf(project, { onProgress: (p) => console.log('page', p.page, '/', p.total) });
fs.writeFileSync('/tmp/project.pdf', bytes);
console.log('exported', bytes.length, 'bytes');
