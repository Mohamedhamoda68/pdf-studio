import fs from 'node:fs';
import { PDFDocument, rgb, PDFHexString, beginText, endText, setFontAndSize, setTextMatrix, showText } from '../vendor/pdf-lib/pdf-lib.esm.min.js';
import * as fk from '../vendor/pdf-lib/fontkit.es.min.js';
const fontkit = fk.default || fk;
const doc = await PDFDocument.create();
doc.registerFontkit(fontkit);
const font = await doc.embedFont(fs.readFileSync('assets/fonts/pdf/Cairo-Regular.ttf'), { subset: false });
const page = doc.addPage([595, 842]);
const key = page.node.newFontDictionary('Ar1', font.ref);
const rightX = 535;
const lines = ['العربية اختبار', 'الفيزياء والرياضيات في المدرسة', 'اختبار PDF 123 صفحة', 'بسم الله الرحمن الرحيم'];
let y = 780;
for (const t of lines) {
  const w = font.widthOfTextAtSize(t, 20);
  page.drawText(t, { x: rightX - w, y, size: 20, font, color: rgb(0,0,0) });
  y -= 40;
}
y -= 20;
for (const t of lines) {
  const hex = font.encodeText(t).toString();
  const groups = hex.slice(1, -1).match(/.{4}/g) || [];
  const w = font.widthOfTextAtSize(t, 20);
  page.pushOperators(beginText(), setFontAndSize(key, 20), setTextMatrix(1, 0, 0, 1, rightX - w, y), showText(PDFHexString.of(groups.reverse().join(''))), endText());
  y -= 40;
}
const bytes = await doc.save();
fs.writeFileSync('/tmp/ar3.pdf', bytes);
console.log('saved', bytes.length);
