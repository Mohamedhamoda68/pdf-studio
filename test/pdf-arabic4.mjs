import fs from 'node:fs';
import { PDFDocument, rgb } from '../vendor/pdf-lib/pdf-lib.esm.min.js';
import * as fk from '../vendor/pdf-lib/fontkit.es.min.js';
import { drawTextLine, visualRuns } from '../src/pdf/arabicpdf.js';
const fontkit = fk.default || fk;
const doc = await PDFDocument.create();
doc.registerFontkit(fontkit);
const font = await doc.embedFont(fs.readFileSync('assets/fonts/pdf/Cairo-Regular.ttf'), { subset: false });
const page = doc.addPage([595, 842]);
const lines = [
  'اختبار الطباعة العربية',
  'اختبار PDF 123 صفحة',
  'الفيزياء والرياضيات في المدرسة الثانوية',
  'بسم الله الرحمن الرحيم',
  'الملاحظات: ممتاز (95) و جيد جدًا (88)',
  'PDF STUDIO — تقرير عربي كامل',
];
let y = 780;
for (const t of lines) {
  drawTextLine(page, font, t, { x: 535, y, size: 18, color: rgb(0, 0, 0), align: 'right' });
  y -= 42;
}
// left-aligned block to prove alignment works
drawTextLine(page, font, 'سطر بمحاذاة يسار', { x: 60, y: 500, size: 16, color: rgb(0.1, 0.2, 0.6), align: 'left' });
drawTextLine(page, font, 'سطر في الوسط', { x: 297, y: 460, size: 16, color: rgb(0.1, 0.2, 0.6), align: 'center' });
console.log('runs sample:', JSON.stringify(visualRuns('اختبار PDF 123 صفحة')));
const bytes = await doc.save();
fs.writeFileSync('/tmp/ar4.pdf', bytes);
console.log('saved', bytes.length);
