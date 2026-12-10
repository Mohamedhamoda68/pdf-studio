import { h, fmtBytes } from '../core/util.js';
import { setLang, getLang } from '../core/i18n.js';
import { setTheme, getTheme } from '../core/theme.js';
import * as db from '../core/db.js';
import { toastOk } from '../ui/toast.js';
import { confirmDialog } from '../ui/dialog.js';

export async function mount(root) {
  const est = await db.storageEstimate();

  const themeSeg = h('div', { class: 'seg' }, ['light', 'dark', 'system'].map(m =>
    h('button', { class: getTheme() === m ? 'on' : '', text: m === 'light' ? 'فاتح' : m === 'dark' ? 'داكن' : 'النظام', onclick: (e) => {
      setTheme(m); [...themeSeg.children].forEach(b => b.classList.remove('on')); e.currentTarget.classList.add('on');
    } })));

  const langSeg = h('div', { class: 'seg' }, [
    h('button', { class: getLang() === 'ar' ? 'on' : '', text: 'العربية', onclick: (e) => { setLang('ar'); localStorage.setItem('pdfstudio.lang', 'ar'); [...langSeg.children].forEach(b => b.classList.remove('on')); e.currentTarget.classList.add('on'); window.dispatchEvent(new CustomEvent('app:langchange')); } }),
    h('button', { class: getLang() === 'en' ? 'on' : '', text: 'English', onclick: (e) => { setLang('en'); localStorage.setItem('pdfstudio.lang', 'en'); [...langSeg.children].forEach(b => b.classList.remove('on')); e.currentTarget.classList.add('on'); window.dispatchEvent(new CustomEvent('app:langchange')); } }),
  ]);

  const about = h('div', { class: 'card' }, [
    h('h3', { text: 'عن التطبيق' }),
    h('p', { class: 'small muted', text: 'PDF STUDIO — نسخة 0.1 (مرحلة النواة). كل المعالجة تتم داخل المتصفح. لا حسابات، لا اشتراكات، لا علامات مائية.' }),
    h('p', { class: 'hint', text: 'المكتبات: PDF.js (Apache-2.0)، pdf-lib/cantoo fork (MIT)، fontkit (MIT)، Konva (MIT)، Tesseract.js (Apache-2.0)، HarfBuzz (MIT)، JSZip (MIT/GPL)، خطوط Cairo وTajawal وNoto (SIL OFL).' }),
  ]);

  root.append(h('div', { class: 'page' }, [
    h('div', { class: 'page-head' }, [h('div', {}, [h('h1', { text: 'الإعدادات' }), h('p', { text: 'كل الإعدادات محفوظة في متصفحك فقط.' })])]),

    h('section', { class: 'section' }, [
      h('div', { class: 'card' }, [
        h('h3', { text: 'المظهر واللغة' }),
        h('div', { class: 'field', style: { marginTop: '12px' } }, [h('label', { text: 'المظهر' }), themeSeg]),
        h('div', { class: 'field' }, [h('label', { text: 'اللغة' }), langSeg]),
      ]),
    ]),

    h('section', { class: 'section' }, [
      h('div', { class: 'card' }, [
        h('h3', { text: 'التخزين' }),
        h('p', { class: 'small muted', text: est ? `المستخدم: ${fmtBytes(est.usage)} من ${fmtBytes(est.quota)}` : 'غير متاح' }),
        h('p', { class: 'hint', text: 'التخزين في المتصفح محدود وقد يمسحه المتصفح عند نقص المساحة. صدّر نسخة احتياطية للملفات المهمة.' }),
        h('div', { class: 'row', style: { marginTop: '8px' } }, [
          h('button', { class: 'btn btn-danger', text: 'حذف كل البيانات المحلية', onclick: async () => {
            if (!(await confirmDialog('سيتم حذف كل الملفات والمشروعات والإعدادات المحلية نهائيًا. متابعة؟', { danger: true, okLabel: 'حذف الكل' }))) return;
            await db.db.clear('files'); await db.db.clear('projects'); await db.db.clear('chats'); await db.db.clear('settings');
            toastOk('تم حذف البيانات المحلية');
          } }),
        ]),
      ]),
    ]),

    h('section', { class: 'section' }, [about]),
  ]));
  return () => {};
}
