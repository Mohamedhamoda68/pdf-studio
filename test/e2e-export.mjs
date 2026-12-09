import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], defaultViewport: { width: 1400, height: 900 } });
const page = await browser.newPage();
const errs = [];
page.on('pageerror', e => errs.push(String(e).slice(0, 200)));
page.on('console', async m => { if (m.type() === 'error') { const a = m.args(); const vals = await Promise.all(a.map(x => x.jsonValue().catch(() => x.toString()))); errs.push('console: ' + JSON.stringify(vals).slice(0, 300)); } });
const client = await page.createCDPSession();
await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: '/tmp/dl' });
await page.goto('http://127.0.0.1:8765/#/creator', { waitUntil: 'networkidle2' });
await new Promise(r => setTimeout(r, 2500));
// add a text element and set Arabic content through the inspector
const added = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'نص');
  if (!btn) return { ok: false, why: 'no text button' };
  btn.click();
  return { ok: true };
});
await new Promise(r => setTimeout(r, 800));
const edited = await page.evaluate(() => {
  const fields = [...document.querySelectorAll('#inspector textarea, #inspector input[type="text"]')];
  const info = fields.map(f => f.tagName + ':' + (f.value || '').slice(0, 20));
  const target = fields.find(f => f.tagName === 'TEXTAREA') || fields[0];
  if (!target) return { ok: false, fields: info };
  target.value = 'اختبار تصدير عربي PDF 123';
  target.dispatchEvent(new Event('input', { bubbles: true }));
  target.dispatchEvent(new Event('change', { bubbles: true }));
  return { ok: true, fields: info, set: target.value };
});
await new Promise(r => setTimeout(r, 800));
// open export dialog and choose the text PDF
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'تصدير PDF');
  b?.click();
});
await new Promise(r => setTimeout(r, 600));
const chose = await page.evaluate(() => {
  const b = [...document.querySelectorAll('.modal button')].find(x => x.textContent.includes('PDF نصي'));
  if (!b) return { ok: false, modal: document.querySelector('.modal')?.innerText?.slice(0, 120) };
  b.click();
  return { ok: true };
});
await new Promise(r => setTimeout(r, 5000));
const toast = await page.evaluate(() => document.querySelector('.toast')?.innerText || null);
console.log('TOAST:', toast);
const files = fs.readdirSync('/tmp/dl');
console.log(JSON.stringify({ added, edited, chose, files, errors: errs.slice(0, 4) }, null, 1));
if (files.length) {
  const f = '/tmp/dl/' + files[0];
  const buf = fs.readFileSync(f);
  console.log('pdf size', buf.length, 'header', buf.slice(0, 8).toString());
}
await browser.close();
