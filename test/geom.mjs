import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], defaultViewport: { width: 1280, height: 860 } });
const page = await browser.newPage();
await page.goto('http://127.0.0.1:8765/#/ocr', { waitUntil: 'networkidle2' });
await page.waitForSelector('.tool-hero');
const desktop = await page.evaluate(() => {
  const w = (sel) => { const e = document.querySelector(sel); return e ? Math.round(e.getBoundingClientRect().width) : null; };
  return { page: w('.page'), hero: w('.tool-hero'), grid: w('.page .grid-2'), cards: [...document.querySelectorAll('.page .grid-2 > .card')].map(c => Math.round(c.getBoundingClientRect().width)), root: w('#viewRoot'), inspector: w('.inspector') };
});
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await new Promise(r => setTimeout(r, 700));
const mob = await page.evaluate(() => {
  const over = [];
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1)) {
      over.push({ tag: el.tagName.toLowerCase(), cls: el.className && el.className.toString().slice(0, 40), l: Math.round(r.left), r: Math.round(r.right) });
    }
  }
  const w = (sel) => { const e = document.querySelector(sel); return e ? Math.round(e.getBoundingClientRect().width) : null; };
  return { vw: window.innerWidth, doc: document.documentElement.scrollWidth, body: w('body'), app: w('.app'), main: w('.main'), root: w('#viewRoot'), page: w('.page'), topbar: w('.topbar'), topbarScroll: document.querySelector('.topbar').scrollWidth, offenders: over.slice(0, 8) };
});
console.log(JSON.stringify({ desktop, mob }, null, 1));
await browser.close();
