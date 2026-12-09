// Print studio: put several pages on one A4 sheet (2-up, 4-up) or impose a
// booklet that prints double-sided and folds.
import { h, download } from '../core/util.js';
import { getTab } from '../core/store.js';
import { toastOk, toastErr } from '../ui/toast.js';
import { ICONS, icon } from '../ui/states.js';

const A4 = { w: 595.28, h: 841.89 };

export async function impose(tab, { mode = '2up', margin = 18, gap = 10, onProgress } = {}) {
  const { PDFDocument } = await import('../../vendor/pdf-lib/pdf-lib.esm.min.js');
  const src = await PDFDocument.load(tab.bytes.slice(0));
  const out = await PDFDocument.create();
  const indices = src.getPageIndices();

  let sheets;
  if (mode === 'booklet') {
    const pages = [...indices];
    while (pages.length % 4) pages.push(null);
    sheets = [];
    for (let i = 0; i < pages.length / 2; i += 2) {
      sheets.push([pages[pages.length - 1 - i], pages[i], pages[i + 1], pages[pages.length - 2 - i]]);
    }
  } else {
    const per = mode === '4up' ? 4 : 2;
    sheets = [];
    for (let i = 0; i < indices.length; i += per) sheets.push(indices.slice(i, i + per));
  }

  const cols = 2;
  const rows = mode === '2up' ? 1 : 2;
  const cellW = (A4.w - margin * 2 - gap * (cols - 1)) / cols;
  const cellH = (A4.h - margin * 2 - gap * (rows - 1)) / rows;

  for (let s = 0; s < sheets.length; s++) {
    onProgress?.(s + 1, sheets.length);
    const sheet = out.addPage([A4.w, A4.h]);
    const group = sheets[s];
    for (let k = 0; k < group.length; k++) {
      const idx = group[k];
      if (idx === null || idx === undefined) continue;
      const [copied] = await out.copyPages(src, [idx]);
      const { width, height } = copied.getSize();
      const col = k % cols;
      const row = Math.floor(k / cols);
      const x = margin + col * (cellW + gap);
      const y = A4.h - margin - (row + 1) * cellH - row * gap;
      const scale = Math.min(cellW / width, cellH / height);
      const dw = width * scale;
      const dh = height * scale;
      const embedded = await out.embedPage(copied);
      sheet.drawPage(embedded, { x: x + (cellW - dw) / 2, y: y + (cellH - dh) / 2, width: dw, height: dh });
    }
  }
  return out.save();
}

export async function mount(root) {
  const tab = getTab();
  const wrap = h('div', { class: 'page' });
  root.append(wrap);
  wrap.append(h('div', { style: { marginBottom: '18px' } }, [
    h('h2', { style: { margin: '0 0 6px' }, text: 'استوديو الطباعة' }),
    h('p', { class: 'small muted', style: { margin: '0' }, text: 'رتّب الصفحات على ورق A4: صفحتين أو أربع في الورقة، أو كتيّب يُطبع على الوشين ويُطوى.' }),
  ]));
  if (!tab) {
    wrap.append(h('div', { class: 'card' }, [
      h('h3', { style: { margin: '0 0 6px' }, text: 'افتح ملف PDF الأول' }),
      h('p', { class: 'small muted', style: { margin: '0' }, text: 'الترتيب بيشتغل على المستند المفتوح في القارئ.' }),
    ]));
    return () => {};
  }

  const modeSel = h('select', { class: 'input', style: { maxWidth: '230px' } }, [
    h('option', { value: '2up', text: 'صفحتين في الورقة' }),
    h('option', { value: '4up', text: '٤ صفحات في الورقة' }),
    h('option', { value: 'booklet', text: 'كتيّب (طبع على الوشين)' }),
  ]);
  const marginSel = h('select', { class: 'input', style: { maxWidth: '170px' } }, [
    h('option', { value: '10', text: 'هامش صغير' }),
    h('option', { value: '18', text: 'هامش متوسط', selected: true }),
    h('option', { value: '28', text: 'هامش كبير' }),
  ]);
  const status = h('div', { class: 'small muted', style: { marginTop: '10px' } });
  const dlBtn = h('button', { class: 'btn btn-primary', text: 'تنزيل ملف الطباعة', style: { display: 'none' } });
  let outBytes = null;

  const runBtn = h('button', { class: 'btn btn-primary', text: 'ترتيب الصفحات' });
  runBtn.onclick = async () => {
    if (runBtn.disabled) return;
    runBtn.disabled = true;
    const old = runBtn.textContent;
    runBtn.textContent = 'جاري الترتيب…';
    try {
      outBytes = await impose(tab, { mode: modeSel.value, margin: Number(marginSel.value), onProgress: (s, t) => { status.textContent = `ورقة ${s} من ${t}…`; } });
      status.textContent = `تم تجهيز ${tab.numPages} صفحة على ورق A4 (${modeSel.options[modeSel.selectedIndex].text}).`;
      dlBtn.style.display = 'inline-flex';
      toastOk('تم ترتيب الصفحات');
    } catch (e) { toastErr(e?.message || 'فشل الترتيب'); } finally {
      runBtn.disabled = false;
      runBtn.textContent = old;
    }
  };
  dlBtn.onclick = () => {
    if (!outBytes) return;
    download(new Blob([outBytes], { type: 'application/pdf' }), (tab.name || 'document').replace(/\.pdf$/i, '') + '-print.pdf', 'application/pdf');
  };

  wrap.append(h('div', { class: 'card' }, [
    h('div', { class: 'row', style: { gap: '10px', alignItems: 'center' } }, [
      h('span', { style: { display: 'inline-flex', width: '20px', height: '20px', color: 'var(--accent, #2563eb)' }, html: icon(ICONS.print || ICONS.file, 20) }),
      h('h3', { style: { margin: '0' }, text: 'ترتيب الورق' }),
    ]),
    h('p', { class: 'small muted', style: { margin: '6px 0 12px' }, text: `${tab.name} (${tab.numPages} صفحة)` }),
    h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', alignItems: 'center' } }, [modeSel, marginSel, runBtn, dlBtn]),
    status,
    h('p', { class: 'small muted', style: { marginTop: '12px' }, text: 'الصفحات بتتنقل كما هي (نص ورسومات) مش صور. الكتيّب بيرتّب حسب الطي: أول ورقة فيها الأولى والأخيرة، وبعدها الثانية وقبل الأخيرة، وهكذا.' }),
  ]));
  return () => {};
}
