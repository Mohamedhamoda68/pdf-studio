import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const html = `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
<style>
body{font-family:'Cairo','Noto Sans Arabic',sans-serif;padding:40px;color:#111}
h1{font-size:30px} h2{font-size:20px;color:#2f62ff}
p{font-size:14px;line-height:1.9}
table{border-collapse:collapse;width:100%;margin-top:16px}
td,th{border:1px solid #888;padding:6px;font-size:13px}
.pb{page-break-after:always}
</style></head><body>
<h1>اختبار الطباعة العربية — PDF STUDIO</h1>
<h2>الفقرة الأولى</h2>
<p>هذا ملف اختبار حقيقي يحتوي على نص عربي متصل الحروف، مع أرقام ١٢٣ و456 وكلمات إنجليزية مثل PDF Studio.</p>
<p>الجملة الثانية: يتعلّم الطالب الرياضيات والفيزياء في المدرسة الثانوية، ويحتاج إلى تنظيم وقته.</p>
<h2>جدول تجريبي</h2>
<table><tr><th>المادة</th><th>الدرجة</th><th>الملاحظات</th></tr>
<tr><td>الرياضيات</td><td>95</td><td>ممتاز</td></tr>
<tr><td>اللغة العربية</td><td>88</td><td>جيد جدًا</td></tr>
<tr><td>العلوم</td><td>92</td><td>ممتاز</td></tr></table>
<div class="pb"></div>
<h1>الصفحة الثانية</h1>
<p>صفحة ثانية للاختبار: البحث عن كلمة «الفيزياء» يجب أن يجدها في الصفحة الأولى والثانية.</p>
<p>English paragraph: The quick brown fox jumps over the lazy dog. Search for "fox" should find this line.</p>
<div class="pb"></div>
<h1>الصفحة الثالثة</h1>
<p>صفحة ثالثة: بسم الله الرحمن الرحيم. الفيزياء علم الطبيعة.</p>
</body></html>`;

const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'] });
const page = await browser.newPage();
await page.setContent(html, { waitUntil: 'load' });
await new Promise(r => setTimeout(r, 400));
const pdf = await page.pdf({ format: 'A4', printBackground: true });
fs.writeFileSync('test/fixtures/arabic-test.pdf', pdf);
console.log('fixture bytes', pdf.length);
await browser.close();
