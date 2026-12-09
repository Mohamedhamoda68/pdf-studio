import fs from 'node:fs';
import { PDFDocument, rgb, PDFHexString, beginText, endText, setFontAndSize, setTextMatrix, showText } from '../vendor/pdf-lib/pdf-lib.esm.min.js';
import * as fk from '../vendor/pdf-lib/fontkit.es.min.js';
const fontkit = fk.default || fk;

const doc = await PDFDocument.create();
doc.registerFontkit(fontkit);
const font = await doc.embedFont(fs.readFileSync('assets/fonts/pdf/Cairo-Regular.ttf'), { subset: false });
const page = doc.addPage([595, 842]);
const key = page.node.newFontDictionary('Ar1', font.ref);

function drawRtlLine(page, key, font, text, x, y, size) {
  const hex = font.encodeText(text).toString();          // <000100020003...> shaped, logical order
  const groups = hex.slice(1, -1).match(/.{4}/g) || [];
  const visual = groups.reverse().join('');              // right-to-left visual order
  const width = font.widthOfTextAtSize(text, size);
  page.pushOperators(
    beginText(),
    setFontAndSize(key, size),
    setTextMatrix(1, 0, 0, 1, x + Math.max(0, width * 0), y),
    showText(PDFHexString.of(visual)),
    endText(),
  );
  return width;
}

drawRtlLine(page, key, font, 'اختبار الطباعة العربية', 60, 760, 24);
drawRtlLine(page, key, font, 'الفيزياء والرياضيات في المدرسة الثانوية', 60, 720, 18);
drawRtlLine(page, key, font, 'بسم الله الرحمن الرحيم', 60, 680, 20);
const w = font.widthOfTextAtSize('اختبار الطباعة العربية', 24);
console.log('measured width of first line at 24pt:', Math.round(w));
const bytes = await doc.save();
fs.writeFileSync('/tmp/ar2.pdf', bytes);
console.log('saved', bytes.length, 'bytes');
