// Document analysis: real numbers read from the open file - page sizes,
// rotation, text volume, embedded images, fonts and metadata. Nothing here is
// estimated: every value comes from PDF.js on the file that is open.
import { h, download, fmtBytes } from '../core/util.js';
import { getTab } from '../core/store.js';
import { toastOk, toastErr, toastWarn } from '../ui/toast.js';

const MAX_PAGES_DEEP = 60;

function mm(pt) { return Math.round((pt / 72) * 25.4); }

export async function mount(root) {
  const wrap = h('div', { class: 'page' });
  root.append(wrap);
  const tab = getTab();
  wrap.append(h('h2', { style: { margin: '0 0 6px' }, text: 'تحليل المستند' }));
  wrap.append(h('p', { class: 'small muted', style: { margin: '0 0 14px' }, text: 'أرقام مقروءة من الملف المفتوح نفسه: المقاسات، الدوران، حجم النص، الصور المدمجة، الخطوط، والبيانات الوصفية.' }));

  if (!tab) {
    wrap.append(h('div', { class: 'card' }, [
      h('h3', { style: { margin: '0 0 6px' }, text: 'افتح ملف PDF الأول' }),
      h('p', { class: 'small muted', style: { margin: '0', text: 'التحليل بيشتغل على الملف المفتوح في القارئ.' } }),
    ]));
    return () => {};
  }

  const status = h('div', { class: 'small muted', style: { marginTop: '10px' }, text: 'جاري القراءة…' });
  const body = h('div', {});
  const card = h('div', { class: 'card' }, [body, status]);
  wrap.append(card);

  try {
    let meta = {};
    try { meta = (await tab.pdfjsDoc.getMetadata())?.info || {}; } catch { meta = {}; }
    const pages = [];
    const deep = Math.min(tab.numPages, MAX_PAGES_DEEP);
    let images = 0, fonts = new Set(), chars = 0, words = 0, encrypted = false;
    try { encrypted = !!(await tab.pdfjsDoc.getData()).length && !!(tab.pdfjsDoc.getMetadata && tab.pdfjsDoc.isEncrypted); } catch { encrypted = false; }

    for (let i = 1; i <= deep; i++) {
      const page = await tab.pdfjsDoc.getPage(i);
      const vp = page.getViewport({ scale: 1 });
      let pageChars = 0, pageWords = 0, pageImages = 0;
      try {
        const tc = await page.getTextContent();
        let pageText = '';
        for (const it of tc.items) {
          if (!it.str) continue;
          pageText += it.str;
          if (it.hasEOL) pageText += '\n';
        }
        pageChars = pageText.replace(/\s/g, '').length;
        pageWords = pageText.trim() ? pageText.trim().split(/\s+/).length : 0;
      } catch { /* text layer unreadable: leave zeros */ }
      try {
        const ops = await page.getOperatorList();
        const OPS = (await import('../../vendor/pdfjs/pdf.min.mjs')).OPS;
        for (let k = 0; k < ops.fnArray.length; k++) {
          const fn = ops.fnArray[k];
          if (fn === OPS.paintImageXObject || fn === OPS.paintJpegXObject || fn === OPS.paintInlineImageXObject) pageImages++;
          else if (fn === OPS.setFont) {
            const name = ops.argsArray[k]?.[0];
            if (typeof name === 'string') fonts.add(name.split('+').pop());
          }
        }
      } catch { /* operator list unavailable for this page */ }
      chars += pageChars; words += pageWords; images += pageImages;
      pages.push({ n: i, w: vp.width, h: vp.height, rot: page.rotate || 0, chars: pageChars, words: pageWords, images: pageImages });
      status.textContent = `قرأت ${i} من ${deep} صفحة…`;
    }

    const sizes = [...new Set(pages.map((p) => `${mm(p.w)}×${mm(p.h)} مم`))];
    const rots = [...new Set(pages.map((p) => p.rot))];
    const rows = [
      ['عدد الصفحات', String(tab.numPages) + (deep < tab.numPages ? ` (اتحلّل ${deep})` : '')],
      ['حجم الملف', fmtBytes(tab.bytes.length)],
      ['مقاسات الصفحات', sizes.join(' · ') || '—'],
      ['الدوران', rots.map((r) => r + '°').join(' · ') || '0°'],
      ['إجمالي الحروف', String(chars)],
      ['إجمالي الكلمات', String(words)],
      ['صور مدمجة', String(images)],
      ['خطوط', fonts.size ? [...fonts].slice(0, 8).join(' · ') + (fonts.size > 8 ? ` (+${fonts.size - 8})` : '') : '—'],
      ['مشفّر', encrypted ? 'نعم' : 'لا (أو مش مقروء من الطبقة دي)'],
      ['العنوان', meta.Title || '—'],
      ['المؤلف', meta.Author || '—'],
      ['المنتج', meta.Producer || '—'],
      ['المنشئ', meta.Creator || '—'],
    ];

    body.append(h('table', { class: 'table', style: { width: '100%', borderCollapse: 'collapse' } }, [
      h('tbody', {}, rows.map(([k, v]) => h('tr', {}, [
        h('th', { style: { textAlign: 'right', padding: '6px 8px', width: '170px', color: 'var(--muted, #64748b)', fontWeight: '600' }, text: k }),
        h('td', { style: { padding: '6px 8px' }, text: v }),
      ]))),
    ]));

    const head = h('div', { class: 'row', style: { gap: '8px', marginTop: '14px', marginBottom: '6px', alignItems: 'center' } }, [
      h('h3', { style: { margin: '0' }, text: 'تفصيل الصفحات' }),
    ]);
    const csvBtn = h('button', { class: 'btn btn-sm', text: 'تنزيل CSV' });
    csvBtn.onclick = () => {
      const lines = ['page,width_pt,height_pt,width_mm,height_mm,rotation,chars,words,images'];
      for (const p of pages) lines.push([p.n, Math.round(p.w), Math.round(p.h), mm(p.w), mm(p.h), p.rot, p.chars, p.words, p.images].join(','));
      download(new Blob([lines.join('\n')], { type: 'text/csv' }), (tab.name || 'document').replace(/\.pdf$/i, '') + '-analysis.csv', 'text/csv');
    };
    head.append(csvBtn);
    body.append(head);
    body.append(h('div', { style: { overflowX: 'auto' } }, [
      h('table', { class: 'table', style: { width: '100%', borderCollapse: 'collapse', fontSize: '13px' } }, [
        h('thead', {}, [h('tr', {}, ['صفحة', 'العرض', 'الارتفاع', 'دوران', 'حروف', 'كلمات', 'صور'].map((t) => h('th', { style: { textAlign: 'right', padding: '6px 8px', borderBottom: '1px solid rgba(15,23,42,.12)' }, text: t })))]),
        h('tbody', {}, pages.map((p) => h('tr', {}, [
          h('td', { style: { padding: '5px 8px' }, text: String(p.n) }),
          h('td', { style: { padding: '5px 8px' }, text: `${mm(p.w)} مم` }),
          h('td', { style: { padding: '5px 8px' }, text: `${mm(p.h)} مم` }),
          h('td', { style: { padding: '5px 8px' }, text: p.rot + '°' }),
          h('td', { style: { padding: '5px 8px' }, text: String(p.chars) }),
          h('td', { style: { padding: '5px 8px' }, text: String(p.words) }),
          h('td', { style: { padding: '5px 8px' }, text: String(p.images) }),
        ]))),
      ]),
    ]));
    status.textContent = `تم تحليل ${deep} صفحة من ${tab.numPages}.`;
    toastOk('تم التحليل');
  } catch (e) {
    console.error(e);
    status.textContent = 'تعذر إكمال التحليل: ' + (e?.message || e);
    toastErr('تعذر التحليل');
  }

  wrap.append(h('p', { class: 'small muted', style: { marginTop: '12px' }, text: 'حدود: أرقام النص بتتقرأ من طبقة النص؛ الملفات الممسوحة (صور) هتطلع صفر حروف. الخطوط بتتقرأ من أسماء الخطوط داخل الملف، مش من اسم العائلة الحقيقي. الملفات الأكبر من ٦٠ صفحة بتتحلّل أول ٦٠ صفحة.' }));
  return () => {};
}
