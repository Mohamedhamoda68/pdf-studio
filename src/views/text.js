// Text: pull the text layer out of the open PDF, page by page, as lines that
// keep their reading order on the page, with copy and download (TXT).
import { h, download } from '../core/util.js';
import { getTab } from '../core/store.js';
import { toastOk, toastErr, toastWarn } from '../ui/toast.js';
import { fixArabicExtraction } from '../pdf/arfix.js';

const MAX_PAGES = 400;

/** Group text items into visual lines (same baseline band), ordered left to right. */
function itemsToLines(items) {
  const rows = [];
  for (const it of items) {
    if (!it.str) continue;
    const y = it.transform[5];
    const x = it.transform[4];
    let row = rows.find((r) => Math.abs(r.y - y) < 3);
    if (!row) { row = { y, items: [] }; rows.push(row); }
    row.items.push({ x, w: it.width || 0, str: it.str });
  }
  rows.sort((a, b) => b.y - a.y);
  return rows.map((r) => {
    const raw = r.items.map((i) => i.str).join('');
    const visualOrder = /[\uFB50-\uFDFF\uFE70-\uFEFF]/.test(raw);
    const items = r.items.sort((a, b) => (visualOrder ? b.x - a.x : a.x - b.x));
    let line = '';
    for (let i = 0; i < items.length; i++) {
      if (i) {
        const gap = items[i].x - (items[i - 1].x + items[i - 1].w);
        if (gap > 1.4) line += ' ';
      }
      line += items[i].str;
    }
    return line.replace(/\s+/g, ' ').trim();
  }).filter(Boolean);
}

export async function mount(root) {
  const wrap = h('div', { class: 'page' });
  root.append(wrap);
  wrap.append(h('h2', { style: { margin: '0 0 6px' }, text: 'النصوص' }));
  wrap.append(h('p', { class: 'small muted', style: { margin: '0 0 14px' }, text: 'سحب النص من الملف المفتوح صفحة بصفحة، سطور بترتيب قراءتها على الصفحة، مع نسخ وتنزيل TXT. النص بيتقرأ من طبقة النص في الملف؛ الملفات الممسوحة صور مالهاش طبقة نص.' }));
  const tab = getTab();
  if (!tab) {
    wrap.append(h('div', { class: 'card' }, [
      h('h3', { style: { margin: '0 0 6px' }, text: 'افتح ملف PDF الأول' }),
      h('p', { class: 'small muted', style: { margin: '0' }, text: 'الأداة بتشتغل على الملف المفتوح في القارئ.' }),
    ]));
    return () => {};
  }

  const status = h('div', { class: 'small muted', style: { marginTop: '10px' }, text: 'جاري قراءة النص…' });
  const out = h('div', {});
  const copyBtn = h('button', { class: 'btn btn-sm', text: 'نسخ الكل' });
  const txtBtn = h('button', { class: 'btn btn-sm', text: 'تنزيل TXT' });
  const bar = h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', marginBottom: '10px' } }, [copyBtn, txtBtn]);
  wrap.append(h('div', { class: 'card' }, [bar, out, status]));

  const pages = [];
  try {
    const n = Math.min(tab.numPages, MAX_PAGES);
    let presentationForms = 0;
    for (let i = 1; i <= n; i++) {
      const page = await tab.pdfjsDoc.getPage(i);
      const tc = await page.getTextContent();
      const lines = itemsToLines(tc.items).map(fixArabicExtraction);
      const text = lines.join('\n');
      if (/[\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text)) presentationForms++;
      pages.push({ n: i, lines, text });
      status.textContent = `قرأت ${i} من ${n} صفحة…`;
    }

    const totalChars = pages.reduce((a, p) => a + p.text.replace(/\s/g, '').length, 0);
    const totalWords = pages.reduce((a, p) => a + (p.text.trim() ? p.text.trim().split(/\s+/).length : 0), 0);
    status.textContent = `${pages.length} صفحة · ${totalChars} حرف · ${totalWords} كلمة` + (presentationForms ? ` · ${presentationForms} صفحة فيها حروف بأشكال العرض (ترتيب النسخ منها مش منطقي — قيد التنفيذ)` : '');

    for (const p of pages) {
      const ta = h('textarea', { class: 'textarea', style: { width: '100%', minHeight: '120px', fontFamily: 'Cairo, Tajawal, sans-serif', direction: 'auto', textAlign: 'start' } });
      ta.value = p.text;
      out.append(h('div', { style: { marginBottom: '14px' } }, [
        h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', marginBottom: '4px' } }, [
          h('strong', { text: `صفحة ${p.n}` }),
          h('span', { class: 'small muted', text: `${p.lines.length} سطر · ${p.text.replace(/\s/g, '').length} حرف` }),
        ]),
        ta,
      ]));
    }

    copyBtn.onclick = async () => {
      const all = pages.map((p) => p.text).join('\n\n');
      try { await navigator.clipboard.writeText(all); toastOk('اتنسخ الكل'); }
      catch { toastErr('المتصفح منع النسخ — حدد النص وانسخه بنفسك'); }
    };
    txtBtn.onclick = () => {
      const all = pages.map((p) => `--- صفحة ${p.n} ---\n${p.text}`).join('\n\n');
      download(new Blob([all], { type: 'text/plain;charset=utf-8' }), (tab.name || 'document').replace(/\.pdf$/i, '') + '.txt', 'text/plain');
    };
    toastOk('تم قراءة النص');
  } catch (e) {
    console.error(e);
    status.textContent = 'تعذر قراءة النص: ' + (e?.message || e);
    toastErr('تعذر القراءة');
  }

  wrap.append(h('p', { class: 'small muted', style: { marginTop: '12px' }, text: 'حدود: السطور بتتجمّع حسب خط الأساس وتترتب من الشمال لليمين، فالجداول والأعمدة المتجاورة بتطلع سطر واحد. الملفات الممسوحة صور مالهاش نص. الملفات المولّدة بخطوط عربية بتخزّن الحروف بأشكال العرض والترتيب البصري، فالنص المنسوخ منها بيطلع مش منطقي — ده البند المسجّل «قيد التنفيذ».' }));
  return () => {};
}
