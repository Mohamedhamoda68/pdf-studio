import { h } from '../core/util.js';
import { t } from '../core/i18n.js';
import { ICONS, icon } from '../ui/states.js';

// Every tool section states plainly what it will do and what already works.
// Nothing here pretends to be functional: no fake buttons, no fake results.
const INFO = {
  editor: {
    icon: ICONS.edit, title: 'محرر PDF', state: 'قيد التنفيذ',
    body: 'تحرير النصوص والصور داخل الصفحة نفسها: اختيار عنصر، تعديله، وحفظ التغيير في الملف.',
    works: ['فتح الملف وعرضه بدقة (القارئ)', 'إدارة الصفحات: حذف، تكرار، تدوير، استخراج', 'التصدير والحفظ'],
    missing: ['محرر الطبقات فوق الصفحة', 'تعديل نص موجود داخل PDF'],
  },
  designer: {
    icon: ICONS.pages, title: 'مصمم الصفحات', state: 'قيد التنفيذ',
    body: 'مصمم صفحات تفاعلي بالسحب والإفلات مع طبقات ومحاذاة وشبكة.',
    works: ['محرك القوالب (17 قالبًا) داخل منشئ PDF', 'مقاسات واتجاهات وهوامش'],
    missing: ['سحب وإفلات حر للعناصر', 'شبكة محاذاة ومغناطيس'],
  },
  analysis: {
    icon: ICONS.chart, title: 'تحليل المستند', state: 'قيد التنفيذ',
    body: 'قياس توزيع العناصر والهوامش والخطوط لكل صفحة، وكشف الصفحات الفارغة والمكررة.',
    works: ['عدد الصفحات والمقاسات', 'بحث نصي داخل المستند'],
    missing: ['إحصاءات الخطوط والألوان', 'كشف التكرار'],
  },
  chat: {
    icon: ICONS.spark, title: 'مساعد AI', state: 'قيد التنفيذ',
    body: 'محادثة مع المستند مع إحالة كل إجابة إلى رقم الصفحة.',
    works: ['بحث نصي محلي داخل المستند'],
    missing: ['مزوّد AI (محلي أو بمفتاح المستخدم)', 'تلخيص وأسئلة على المستند'],
  },
  ocr: {
    icon: ICONS.scan, title: 'OCR Studio', state: 'قيد التنفيذ',
    body: 'التعرف على النص من الصفحات الممسوحة والصور، عربي وإنجليزي، مع إنشاء طبقة نص قابلة للبحث.',
    works: ['ملفات اللغة العربية والإنجليزية محمّلة داخل التطبيق', 'عرض الصفحات بدقة عالية للتعرف'],
    missing: ['واجهة التشغيل والمراجعة', 'حفظ الطبقة داخل الملف'],
  },
  text: {
    icon: ICONS.type, title: 'ذكاء النصوص', state: 'قيد التنفيذ',
    body: 'تصحيح وتوحيد المصطلحات وتحليل الأسلوب، بقواعد محلية أولًا.',
    works: ['استخراج النص من المستند'],
    missing: ['قواعد التصحيح', 'توحيد المصطلحات', 'ترتيب استخراج النص العربي المنطقي (قيد التنفيذ: النص المستخرج من ملفات مولّدة بخطوط عربية بيتنسخ بالترتيب البصري)'],
  },
  images: {
    icon: ICONS.image, title: 'الصور والعناصر', state: 'قيد التنفيذ',
    body: 'استخراج الصور من المستند وإدارتها، وإدراج صور جديدة.',
    works: ['إدراج صور داخل منشئ الصفحات'],
    missing: ['استخراج صور المستند', 'معرض صور مع الاستبدال'],
  },
  annotate: {
    icon: ICONS.note, title: 'التعليقات', state: 'قيد التنفيذ',
    body: 'تظليل وملاحظات ورسم حر وطوابع وتوقيع، مع حفظها داخل الملف.',
    works: ['تحديد النص في القارئ'],
    missing: ['أدوات التظليل والرسم', 'حفظ التعليقات في PDF'],
  },
  tables: {
    icon: ICONS.table, title: 'الجداول والمعادلات', state: 'قيد التنفيذ',
    body: 'إنشاء جداول ومعادلات وإدراجها، واستخراج الجداول من ملفات موجودة.',
    works: ['إدراج جدول داخل قوالب المنشئ'],
    missing: ['محرر خلايا كامل', 'استخراج الجداول'],
  },
  convert: {
    icon: ICONS.swap, title: 'التحويل', state: 'جزئي',
    body: 'PDF إلى صور ونص، والتحويل من صيغ أخرى إلى PDF.',
    works: ['PDF إلى PNG أو JPG (ZIP) من زر التصدير', 'PDF إلى نص TXT'],
    missing: ['Word وExcel وPowerPoint', 'صور إلى PDF'],
  },
  compress: {
    icon: ICONS.zip, title: 'الضغط والتحسين', state: 'قيد التنفيذ',
    body: 'إعادة ترميز الصور داخل الملف مع مقارنة الحجم قبل وبعد.',
    works: ['حجم الملف الحالي في شريط الحالة'],
    missing: ['إعادة الترميز', 'مقارنة قبل وبعد'],
  },
  forms: {
    icon: ICONS.form, title: 'النماذج', state: 'قيد التنفيذ',
    body: 'إنشاء وتعبئة حقول النماذج (AcroForm) وحفظ القيم.',
    works: ['فتح ملفات تحتوي نماذج'],
    missing: ['قراءة الحقول وتعبئتها', 'إنشاء حقول جديدة'],
  },
  security: {
    icon: ICONS.lock, title: 'الأمان', state: 'قيد التنفيذ',
    body: 'كلمة مرور وتشفير وصلاحيات وعلامة مائية.',
    works: ['علامة مائية من إدارة الصفحات'],
    missing: ['التشفير وكلمة المرور', 'تحديد الصلاحيات'],
  },
  print: {
    icon: ICONS.print, title: 'استوديو الطباعة', state: 'جزئي',
    body: 'إعداد الطباعة: الحجم، الهوامش، عدة صفحات في ورقة.',
    works: ['الطباعة من زر الطباعة في الشريط العلوي عبر المتصفح'],
    missing: ['إعداد الصفحات المتعددة', 'معاينة قبل الطباعة'],
  },
};

export function mountPlaceholder(root, route) {
  const info = INFO[route] || { icon: ICONS.folder, title: t('nav.' + route), state: 'قيد التنفيذ', body: '', works: [], missing: [] };
  const stateClass = info.state === 'جزئي' ? 'badge warn' : 'badge accent';
  root.append(h('div', { class: 'page' }, [
    h('div', { class: 'page-head' }, [
      h('div', {}, [h('h1', { text: info.title }), h('p', { text: 'هذا القسم لم يكتمل بعد، وما تحته هو حالته الفعلية.' })]),
    ]),
    h('div', { class: 'tool-hero' }, [
      h('span', { class: 'tool-ico', html: icon(info.icon, 24) }),
      h('div', { class: 'tool-body' }, [
        h('h2', {}, [h('span', { text: info.title }), h('span', { class: stateClass, text: info.state })]),
        h('p', { text: info.body }),
      ]),
    ]),
    h('div', { class: 'tool-grid', style: { marginTop: '16px' } }, [
      h('div', { class: 'card' }, [
        h('div', { class: 'card-head' }, [h('h3', { text: 'متاح الآن' })]),
        h('ul', { class: 'tool-facts' }, info.works.map(w => h('li', {}, [h('span', { class: 'tf-ico', html: icon(ICONS.check, 16) }), h('span', { text: w })]))),
      ]),
      h('div', { class: 'card' }, [
        h('div', { class: 'card-head' }, [h('h3', { text: 'لم يُبنَ بعد' })]),
        h('ul', { class: 'tool-facts' }, info.missing.map(w => h('li', { class: 'off' }, [h('span', { class: 'tf-ico', html: icon(ICONS.dot, 16) }), h('span', { text: w })]))),
      ]),
    ]),
  ]));
  return () => {};
}
