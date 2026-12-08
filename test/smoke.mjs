import puppeteer from 'puppeteer-core';

const URL_BASE = process.env.BASE || 'http://127.0.0.1:8765';
const shot = (p, name) => p.screenshot({ path: `test/shots/${name}.png`, fullPage: false });

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--window-size=1440,900', '--font-render-hinting=none'],
  defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));
page.on('requestfailed', (r) => errors.push('REQFAIL: ' + r.url() + ' ' + (r.failure()?.errorText || '')));

await page.goto(URL_BASE + '/', { waitUntil: 'networkidle2' });
await page.waitForSelector('#viewRoot .page', { timeout: 15000 });
await new Promise(r => setTimeout(r, 700));
await shot(page, '01-home-light');

// dark theme
await page.evaluate(() => document.querySelector('#btnTheme').click());
await new Promise(r => setTimeout(r, 500));
const themeNow = await page.evaluate(() => document.documentElement.dataset.theme);
await shot(page, '02-home-dark');
await page.evaluate(() => document.querySelector('#btnTheme').click());

// creator
await page.evaluate(() => { location.hash = '#/creator'; });
await new Promise(r => setTimeout(r, 1400));
await shot(page, '03-creator');

// open a real PDF through the app API
const opened = await page.evaluate(async () => {
  const res = await fetch('/test/fixtures/arabic-test.pdf');
  const blob = await res.blob();
  const file = new File([blob], 'arabic-test.pdf', { type: 'application/pdf' });
  await window.PDFStudio.openFiles([file], { goReader: false });
  const st = window.PDFStudio.state;
  const tab = st.tabs.find(t => t.id === st.activeTabId);
  return { tabs: st.tabs.length, pages: tab?.numPages, name: tab?.name };
});
await page.evaluate(() => { location.hash = '#/reader'; });
await new Promise(r => setTimeout(r, 2500));
await shot(page, '04-reader');

// search inside document
const search = await page.evaluate(async () => {
  const mod = await import('/src/pdf/session.js');
  const st = window.PDFStudio.state;
  const tab = st.tabs.find(t => t.id === st.activeTabId);
  const pages = await mod.fullText(tab);
  return pages.map(p => ({ page: p.page, hasPhysics: p.text.includes('الفيزياء'), sample: p.text.slice(0, 60) }));
});

// page manager
await page.evaluate(() => { location.hash = '#/pages'; });
await new Promise(r => setTimeout(r, 1800));
await shot(page, '05-pages');

// files + settings
await page.evaluate(() => { location.hash = '#/files'; });
await new Promise(r => setTimeout(r, 900));
await shot(page, '06-files');
await page.evaluate(() => { location.hash = '#/settings'; });
await new Promise(r => setTimeout(r, 700));
await shot(page, '07-settings');

console.log(JSON.stringify({ themeNow, opened, search, errors }, null, 1));
await browser.close();
