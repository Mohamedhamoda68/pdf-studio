import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], defaultViewport: { width: 1200, height: 800 } });
const page = await browser.newPage();
await page.goto('http://127.0.0.1:8765/#/', { waitUntil: 'networkidle2' });
await page.waitForSelector('#viewRoot .page');
await page.evaluate(async () => {
  const res = await fetch('/test/fixtures/arabic-test.pdf');
  const blob = await res.blob();
  await window.PDFStudio.openFiles([new File([blob], 'arabic-test.pdf', { type: 'application/pdf' })], { goReader: true });
});
await new Promise(r => setTimeout(r, 2200));
const out = await page.evaluate(async () => {
  const st = window.PDFStudio.state;
  const tab = st.tabs.find(t => t.id === st.activeTabId);
  const { textOfPage } = await import('/src/pdf/session.js');
  const { normForSearch } = await import('/src/pdf/textutil.js');
  const results = {};
  for (const q of ['اختبار الطباعة', 'الفيزياء', 'الصفحة الثانية', 'بسم الله']) {
    const nq = normForSearch(q);
    const hits = [];
    for (let n = 1; n <= tab.numPages; n++) {
      const { text } = await textOfPage(tab, n);
      if (normForSearch(text).includes(nq)) hits.push(n);
    }
    results[q] = hits;
  }
  return results;
});
console.log(JSON.stringify(out));
await browser.close();
