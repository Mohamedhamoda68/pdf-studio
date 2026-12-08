import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], defaultViewport: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } });
const page = await browser.newPage();
const errs = [];
page.on('pageerror', e => errs.push(String(e).slice(0, 160)));
for (const [name, hash] of [['home', '#/'], ['tool', '#/ocr'], ['files', '#/files'], ['settings', '#/settings']]) {
  await page.goto('http://127.0.0.1:8765/' + hash, { waitUntil: 'networkidle2' });
  await new Promise(r => setTimeout(r, 700));
  await page.screenshot({ path: `test/shots/ui-mob-${name}.png` });
}
// open a real PDF then capture the reader on mobile
await page.goto('http://127.0.0.1:8765/#/', { waitUntil: 'networkidle2' });
await page.waitForSelector('#viewRoot .page');
await page.evaluate(async () => {
  const res = await fetch('/test/fixtures/arabic-test.pdf');
  const blob = await res.blob();
  await window.PDFStudio.openFiles([new File([blob], 'arabic-test.pdf', { type: 'application/pdf' })], { goReader: true });
});
await new Promise(r => setTimeout(r, 2500));
await page.screenshot({ path: 'test/shots/ui-mob-reader.png' });
// sidebar drawer open
await page.tap('#btnMenu');
await new Promise(r => setTimeout(r, 600));
await page.screenshot({ path: 'test/shots/ui-mob-drawer.png' });
console.log(JSON.stringify({ errors: errs.slice(0, 5) }));
await browser.close();
