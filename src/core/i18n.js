import { $, $$ } from './util.js';

const DICT = {
  ar: {
    'app.name': 'PDF STUDIO',
    'nav.group.workspace': 'مساحة العمل',
    'nav.group.tools': 'الأدوات',
    'nav.group.manage': 'الإدارة',
    'nav.home': 'الرئيسية',
    'nav.reader': 'قارئ PDF',
    'nav.editor': 'محرر PDF',
    'nav.ink': 'الحبر والرسم',
    'nav.creator': 'منشئ PDF',
    'nav.designer': 'مصمم الصفحات',
    'nav.analysis': 'تحليل المستند',
    'nav.chat': 'مساعد AI',
    'nav.ocr': 'OCR Studio',
    'nav.text': 'ذكاء النصوص',
    'nav.images': 'الصور والعناصر',
    'nav.pages': 'إدارة الصفحات',
    'nav.annotate': 'التعليقات',
    'nav.tables': 'الجداول والمعادلات',
    'nav.convert': 'التحويل',
    'nav.compress': 'الضغط والتحسين',
    'nav.forms': 'النماذج',
    'nav.security': 'الأمان',
    'nav.print': 'استوديو الطباعة',
    'nav.files': 'ملفاتي',
    'nav.settings': 'الإعدادات',
    'nav.newProject': 'مشروع جديد',
    'action.save': 'حفظ',
    'action.export': 'تصدير',
    'action.open': 'فتح',
    'action.openPdf': 'فتح PDF',
    'action.new': 'جديد',
    'action.close': 'إغلاق',
    'action.cancel': 'إلغاء',
    'action.apply': 'تطبيق',
    'action.delete': 'حذف',
    'action.duplicate': 'تكرار',
    'action.rotate': 'تدوير',
    'action.undo': 'تراجع',
    'action.redo': 'إعادة',
    'action.zoomIn': 'تكبير',
    'action.zoomOut': 'تصغير',
    'action.fitWidth': 'ملء العرض',
    'action.fitPage': 'ملء الصفحة',
    'action.search': 'بحث',
    'action.print': 'طباعة',
    'action.settings': 'إعدادات',
    'status.saved': 'محفوظ',
    'status.unsaved': 'تغييرات غير محفوظة',
    'status.saving': 'جاري الحفظ…',
    'status.savedAt': 'محفوظ',
    'inspector.title': 'الخصائص',
    'drop.hint': 'أفلت ملفات PDF أو الصور هنا',
    'common.none': 'لا يوجد',
    'common.loading': 'جاري التحميل…',
    'common.pages': 'صفحات',
    'common.page': 'صفحة',
    'common.of': 'من',
    'common.ready': 'جاهز',
    'common.partial': 'جزئي',
    'common.notAvailable': 'غير متاح',
    'common.retry': 'إعادة المحاولة',
  },
  en: {
    'app.name': 'PDF STUDIO',
    'nav.group.workspace': 'Workspace',
    'nav.group.tools': 'Tools',
    'nav.group.manage': 'Manage',
    'nav.home': 'Home',
    'nav.reader': 'PDF Reader',
    'nav.editor': 'PDF Editor',
    'nav.ink': 'Ink & Draw',
    'nav.creator': 'PDF Creator',
    'nav.designer': 'Page Designer',
    'nav.analysis': 'Document Analysis',
    'nav.chat': 'AI Assistant',
    'nav.ocr': 'OCR Studio',
    'nav.text': 'Text Intelligence',
    'nav.images': 'Images & Elements',
    'nav.pages': 'Page Manager',
    'nav.annotate': 'Comments',
    'nav.tables': 'Tables & Equations',
    'nav.convert': 'Converter',
    'nav.compress': 'Compressor',
    'nav.forms': 'Forms',
    'nav.security': 'Security',
    'nav.print': 'Print Studio',
    'nav.files': 'My Files',
    'nav.settings': 'Settings',
    'nav.newProject': 'New project',
    'action.save': 'Save',
    'action.export': 'Export',
    'action.open': 'Open',
    'action.openPdf': 'Open PDF',
    'action.new': 'New',
    'action.close': 'Close',
    'action.cancel': 'Cancel',
    'action.apply': 'Apply',
    'action.delete': 'Delete',
    'action.duplicate': 'Duplicate',
    'action.rotate': 'Rotate',
    'action.undo': 'Undo',
    'action.redo': 'Redo',
    'action.zoomIn': 'Zoom in',
    'action.zoomOut': 'Zoom out',
    'action.fitWidth': 'Fit width',
    'action.fitPage': 'Fit page',
    'action.search': 'Search',
    'action.print': 'Print',
    'action.settings': 'Settings',
    'status.saved': 'Saved',
    'status.unsaved': 'Unsaved changes',
    'status.saving': 'Saving…',
    'status.savedAt': 'Saved',
    'inspector.title': 'Properties',
    'drop.hint': 'Drop PDF or image files here',
    'common.none': 'None',
    'common.loading': 'Loading…',
    'common.pages': 'pages',
    'common.page': 'Page',
    'common.of': 'of',
    'common.ready': 'Ready',
    'common.partial': 'Partial',
    'common.notAvailable': 'Not available',
    'common.retry': 'Retry',
  }
};

let lang = 'ar';
const listeners = new Set();

export const getLang = () => lang;
export const getDir = () => (lang === 'ar' ? 'rtl' : 'ltr');
export function t(key, vars) {
  let s = DICT[lang]?.[key] ?? DICT.en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, v);
  return s;
}
export function setLang(next) {
  lang = next === 'en' ? 'en' : 'ar';
  const html = document.documentElement;
  html.lang = lang; html.dir = getDir();
  document.body?.classList.toggle('lang-en', lang === 'en');
  translateDom(document);
  listeners.forEach(fn => fn(lang));
  window.dispatchEvent(new CustomEvent('app:lang', { detail: lang }));
}
export function onLangChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function translateDom(root = document) {
  $$('[data-i18n]', root).forEach(el => { el.textContent = t(el.dataset.i18n); });
  $$('[data-i18n-title]', root).forEach(el => { el.title = t(el.dataset.i18nTitle); });
  $$('[data-i18n-ph]', root).forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
}
