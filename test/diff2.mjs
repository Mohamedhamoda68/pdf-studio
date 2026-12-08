import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import crypto from 'node:crypto';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'], defaultViewport: { width: 1280, height: 900 } });
const page = await browser.newPage();
await page.goto('http://127.0.0.1:8765/', { waitUntil: 'networkidle2' });
await page.waitForSelector('#viewRoot .page');
await page.evaluate(async () => {
  const res = await fetch('/test/fixtures/arabic-test.pdf');
  const blob = await res.blob();
  await window.PDFStudio.openFiles([new File([blob], 'arabic-test.pdf', { type: 'application/pdf' })], { goReader: true });
});
await new Promise(r => setTimeout(r, 3000));
const out = await page.evaluate(async () => {
  const st = window.PDFStudio.state;
  const tab = st.tabs.find(t => t.id === st.activeTabId);
  const viewerCanvas = document.querySelector('.pdf-page canvas');
  const p = await tab.pdfjsDoc.getPage(1);
  const scale = viewerCanvas.width / p.getViewport({ scale: 1 }).width;
  const vp = p.getViewport({ scale });
  const mk = async () => { const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height); await p.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; return c; };
  const r1 = await mk(), r2 = await mk();
  const diffOf = (ca, cb) => {
    const W = Math.min(ca.width, cb.width), H = Math.min(ca.height, cb.height);
    const a = ca.getContext('2d').getImageData(0, 0, W, H).data;
    const b = cb.getContext('2d').getImageData(0, 0, W, H).data;
    let d = 0; for (let i = 0; i < a.length; i += 4) d += Math.abs(a[i] - b[i]) + Math.abs(a[i+1] - b[i+1]) + Math.abs(a[i+2] - b[i+2]);
    return +(d / (a.length / 4)).toFixed(3);
  };
  return {
    refVsRef: diffOf(r1, r2),
    viewerVsRef: diffOf(viewerCanvas, r1),
    viewerPng: viewerCanvas.toDataURL('image/png'),
    refPng: r1.toDataURL('image/png'),
    spans: document.querySelectorAll('.textLayer span').length,
  };
});
const vbuf = Buffer.from(out.viewerPng.split(',')[1], 'base64');
const rbuf = Buffer.from(out.refPng.split(',')[1], 'base64');
const stamp = Date.now();
fs.writeFileSync(`/downloads/v-${stamp}.png`, vbuf);
fs.writeFileSync(`/downloads/r-${stamp}.png`, rbuf);
console.log(JSON.stringify({ refVsRef: out.refVsRef, viewerVsRef: out.viewerVsRef, spans: out.spans, vSha: crypto.createHash('sha256').update(vbuf).digest('hex').slice(0,12), rSha: crypto.createHash('sha256').update(rbuf).digest('hex').slice(0,12), files: [`/downloads/v-${stamp}.png`, `/downloads/r-${stamp}.png`] }));
await browser.close();
