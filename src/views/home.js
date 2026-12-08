import { h, $, fmtBytes, fmtDate, pickFiles } from '../core/util.js';
import { t } from '../core/i18n.js';
import * as db from '../core/db.js';
import { openFiles } from '../main.js';
import { toast, toastOk, toastErr } from '../ui/toast.js';
import { openModal, promptText } from '../ui/dialog.js';
import { mergePdfs, splitEvery } from '../pdf/ops.js';
import { openPdfBytes } from '../pdf/session.js';
import { emptyState, ICONS } from '../ui/states.js';

const iconSvg = (p) => `<svg viewBox="0 0 24 24" width="20" height="20">${p}</svg>`;
const I = {
  open: '<path d="M3.5 7a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  plus: '<path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  merge: '<path d="M7 4v6a4 4 0 0 0 4 4h6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M7 20v-6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M14 11l3 3-3 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  split: '<path d="M12 3v6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M8 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><rect x="5" y="13" width="6" height="8" rx="1" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="13" y="13" width="6" height="8" rx="1" fill="none" stroke="currentColor" stroke-width="1.5"/>',
  compress: '<path d="M12 3v6M9 6l3 3 3-3M12 21v-6M9 18l3-3 3 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  ocr: '<path d="M4 8V5h3M20 8V5h-3M4 16v3h3M20 16v3h-3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M7 12h10" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  swap: '<path d="M4 8h13l-3-3M20 16H7l3 3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  pages: '<rect x="3" y="5" width="8" height="14" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="13" y="5" width="8" height="14" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
};

function tile(icon, title, desc, onclick) {
  return h('button', { class: 'tile', onclick }, [
    h('span', { class: 'tile-icon', html: iconSvg(icon) }),
    h('span', { class: 'tile-title', text: title }),
    h('span', { class: 'tile-desc', text: desc }),
  ]);
}

export async function mergeDialog() {
  const files = await pickFiles({ accept: '.pdf,application/pdf' });
  if (files.length < 1) return;
  if (files.length === 1) return toast('اختر ملفين على الأقل للدمج', 'warn');
  try {
    const list = [];
    for (const f of files) list.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    const bytes = await mergePdfs(list);
    const tab = await openPdfBytes(bytes, { name: 'مدموج-' + new Date().toISOString().slice(0, 10) + '.pdf' });
    toastOk(`تم دمج ${files.length} ملفات في مستند من ${tab.numPages} صفحة`);
    location.hash = '#/reader';
  } catch (e) { toastErr('تعذر الدمج: ' + (e?.message || e)); }
}

export async function splitDialog() {
  const tab = window.PDFStudio?.state?.tabs?.find(t => t.id === window.PDFStudio.state.activeTabId);
  if (!tab) return toast('افتح مستندًا أولًا', 'warn');
  const val = await promptText({ title: 'تقسيم المستند', label: `كل كام صفحة؟ (المستند ${tab.numPages} صفحة)`, value: '10' });
  const n = Number(val);
  if (!n || n < 1) return;
  try {
    const parts = await splitEvery(tab.bytes, n);
    const JSZip = window.JSZip;
    const zip = new JSZip();
    for (const p of parts) zip.file(`${tab.name}-${p.from}-${p.to}.pdf`, p.bytes);
    const blob = await zip.generateAsync({ type: 'blob' });
    const { download } = await import('../core/util.js');
    download(blob, `${tab.name}-split.zip`);
    toastOk(`تم التقسيم إلى ${parts.length} ملفات`);
  } catch (e) { toastErr('تعذر التقسيم: ' + (e?.message || e)); }
}

export async function mount(root) {
  const files = await db.listFiles();
  const projects = await db.listProjects();

  const hero = h('div', { class: 'page-head' }, [
    h('div', {}, [
      h('h1', { text: 'PDF STUDIO' }),
      h('p', { text: 'محرر ومنشئ وقارئ PDF يعمل داخل متصفحك. ملفاتك لا تُرفع إلى أي خادم.' }),
    ]),
    h('div', { class: 'row wrap' }, [
      h('button', { class: 'btn btn-primary', onclick: async () => { const f = await pickFiles({ accept: '.pdf,application/pdf' }); if (f.length) openFiles(f); } }, ['فتح PDF']),
      h('button', { class: 'btn', onclick: () => (location.hash = '#/creator') }, ['مستند جديد']),
    ]),
  ]);

  const quick = h('div', { class: 'grid grid-4' }, [
    tile(I.open, 'فتح PDF', 'من جهازك أو من المكتبة', async () => { const f = await pickFiles({ accept: '.pdf,application/pdf' }); if (f.length) openFiles(f); }),
    tile(I.plus, 'منشئ الصفحات', 'ورق مسطر، مربعات، مخططات', () => (location.hash = '#/creator')),
    tile(I.merge, 'دمج ملفات', 'اجمع عدة PDF في ملف واحد', mergeDialog),
    tile(I.split, 'تقسيم', 'قسّم الملف إلى أجزاء', splitDialog),
    tile(I.pages, 'إدارة الصفحات', 'ترتيب، حذف، تدوير، استخراج', () => (location.hash = '#/pages')),
    tile(I.ocr, 'OCR', 'نص من صور وصفحات ممسوحة', () => (location.hash = '#/ocr')),
    tile(I.swap, 'تحويل', 'PDF إلى صور ونص والعكس', () => (location.hash = '#/convert')),
    tile(I.compress, 'ضغط', 'تقليل الحجم مع مقارنة', () => (location.hash = '#/compress')),
  ]);

  const recentWrap = h('div', { class: 'grid grid-2' });
  const recents = files.slice(0, 6);
  if (!recents.length) {
    recentWrap.append(h('div', { class: 'card' }, [emptyState({
      iconPath: ICONS.file,
      title: 'لا توجد ملفات بعد',
      body: 'افتح ملف PDF من جهازك وسيظهر هنا تلقائيًا، ويمكنك الرجوع إليه في أي وقت.',
      actions: [h('button', { class: 'btn btn-primary btn-sm', onclick: async () => { const f = await pickFiles({ accept: '.pdf,application/pdf' }); if (f.length) openFiles(f); } }, ['فتح PDF'])],
    })]));
  }
  for (const f of recents) {
    recentWrap.append(h('button', {
      class: 'card clickable', style: { textAlign: 'start' },
      onclick: async () => {
        const { openLibraryFile } = await import('../pdf/session.js');
        try { await openLibraryFile(f.id); location.hash = '#/reader'; } catch (e) { toastErr(String(e.message || e)); }
      },
    }, [
      h('div', { class: 'row between' }, [h('strong', { text: f.name }), f.favorite ? h('span', { class: 'badge accent', text: 'مفضّل' }) : null]),
      h('div', { class: 'small muted', text: `${f.pages || '—'} صفحة · ${fmtBytes(f.size)} · ${fmtDate(f.updatedAt)}` }),
    ]));
  }

  const projectWrap = h('div', { class: 'grid grid-2' });
  if (!projects.length) projectWrap.append(h('div', { class: 'card' }, [emptyState({
    iconPath: ICONS.pages,
    title: 'لا توجد مشروعات محفوظة',
    body: 'ابدأ مستندًا جديدًا من منشئ الصفحات، وسيُحفظ مشروعك هنا للمتابعة لاحقًا.',
    actions: [h('button', { class: 'btn btn-sm', onclick: () => (location.hash = '#/creator') }, ['مستند جديد'])],
  })]));
  for (const p of projects.slice(0, 4)) {
    projectWrap.append(h('button', {
      class: 'card clickable', style: { textAlign: 'start' },
      onclick: () => { location.hash = '#/creator?id=' + p.id; },
    }, [
      h('strong', { text: p.name }),
      h('div', { class: 'small muted', text: `${p.pages?.length || 0} صفحة · ${fmtDate(p.updatedAt)}` }),
    ]));
  }

  root.append(h('div', { class: 'page' }, [
    hero,
    h('section', { class: 'section' }, [h('div', { class: 'section-head' }, [h('h2', { text: 'أدوات سريعة' })]), quick]),
    h('section', { class: 'section' }, [h('div', { class: 'section-head' }, [h('h2', { text: 'الملفات الأخيرة' }), h('button', { class: 'btn btn-ghost btn-sm', onclick: () => (location.hash = '#/files') }, ['كل الملفات'])]), recentWrap]),
    h('section', { class: 'section' }, [h('div', { class: 'section-head' }, [h('h2', { text: 'المشروعات المفتوحة' })]), projectWrap]),
  ]));
  return () => {};
}
