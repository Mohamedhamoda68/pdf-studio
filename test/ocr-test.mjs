import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], defaultViewport: { width: 1280, height: 900 } });
const page = await browser.newPage();
const errs = [];
page.on('pageerror', e => errs.push(String(e).slice(0, 200)));
page.on('console', async m => { if (m.type() === 'error') { const a = m.args(); const v = await Promise.all(a.map(x => x.jsonValue().catch(() => x.toString()))); errs.push(JSON.stringify(v).slice(0, 240)); } });
await page.goto('http://127.0.0.1:8765/#/', { waitUntil: 'networkidle2' });
await page.waitForSelector('#viewRoot .page');
await page.evaluate(async () => {
  const res = await fetch('/test/fixtures/arabic-test.pdf');
  const blob = await res.blob();
  await window.PDFStudio.openFiles([new File([blob], 'arabic-test.pdf', { type: 'application/pdf' })], { goReader: true });
});
await new Promise(r => setTimeout(r, 2500));
await page.evaluate(() => { location.hash = '#/ocr'; });
await new Promise(r => setTimeout(r, 2000));
await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'استخراج النص'); b?.click(); });
let text = null;
for (let i = 0; i < 40; i++) {
  await new Promise(r => setTimeout(r, 2000));
  text = await page.evaluate(() => document.querySelector('.page textarea')?.value || null);
  if (text) break;
}
const status = await page.evaluate(() => [...document.querySelectorAll('.page .small.muted')].map(e => e.textContent).join(' | '));
await page.screenshot({ path: 'test/shots/ui-ocr-result.png' });
console.log(JSON.stringify({ gotText: !!text, chars: text ? text.length : 0, head: text ? text.slice(0, 200) : null, status: status.slice(0, 200), errors: errs.slice(0, 3) }, null, 1));
await browser.close();
