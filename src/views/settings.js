import { h, fmtBytes } from '../core/util.js';
import { setLang, getLang } from '../core/i18n.js';
import { setTheme, getTheme } from '../core/theme.js';
import * as db from '../core/db.js';
import { toastOk, toastErr, toast } from '../ui/toast.js';
import { confirmDialog } from '../ui/dialog.js';

export async function mount(root) {
  const ai = (await db.getSetting('ai', { provider: 'none', baseUrl: '', model: '', apiKey: '' })) || {};
  const est = await db.storageEstimate();

  const themeSeg = h('div', { class: 'seg' }, ['light', 'dark', 'system'].map(m =>
    h('button', { class: getTheme() === m ? 'on' : '', text: m === 'light' ? 'فاتح' : m === 'dark' ? 'داكن' : 'النظام', onclick: (e) => {
      setTheme(m); [...themeSeg.children].forEach(b => b.classList.remove('on')); e.currentTarget.classList.add('on');
    } })));

  const langSeg = h('div', { class: 'seg' }, [
    h('button', { class: getLang() === 'ar' ? 'on' : '', text: 'العربية', onclick: (e) => { setLang('ar'); localStorage.setItem('pdfstudio.lang', 'ar'); [...langSeg.children].forEach(b => b.classList.remove('on')); e.currentTarget.classList.add('on'); window.dispatchEvent(new CustomEvent('app:langchange')); } }),
    h('button', { class: getLang() === 'en' ? 'on' : '', text: 'English', onclick: (e) => { setLang('en'); localStorage.setItem('pdfstudio.lang', 'en'); [...langSeg.children].forEach(b => b.classList.remove('on')); e.currentTarget.classList.add('on'); window.dispatchEvent(new CustomEvent('app:langchange')); } }),
  ]);

  const provider = h('select', { class: 'select' }, [
    h('option', { value: 'none', text: 'بدون AI (كل أدوات PDF تعمل)' }),
    h('option', { value: 'ollama', text: 'Ollama محلي (http://localhost:11434)' }),
    h('option', { value: 'openai', text: 'متوافق مع OpenAI API (مفتاح المستخدم)' }),
  ]);
  provider.value = ai.provider || 'none';
  const baseUrl = h('input', { class: 'input', value: ai.baseUrl || '', placeholder: 'https://api.openai.com/v1 أو http://localhost:11434' });
  const model = h('input', { class: 'input', value: ai.model || '', placeholder: 'مثال: llama3.1 أو gpt-4o-mini' });
  const apiKey = h('input', { class: 'input', type: 'password', value: ai.apiKey || '', placeholder: 'المفتاح يُخزَّن محليًا في متصفحك فقط' });
  const status = h('div', { class: 'hint', text: '' });

  async function saveAi() {
    await db.setSetting('ai', { provider: provider.value, baseUrl: baseUrl.value.trim(), model: model.value.trim(), apiKey: apiKey.value.trim() });
    toastOk('تم حفظ إعدادات AI محليًا');
  }

  async function testConnection() {
    status.textContent = 'جاري الاختبار…';
    try {
      const p = provider.value;
      if (p === 'none') { status.textContent = 'لا يوجد مزوّد مختار.'; return; }
      const base = (baseUrl.value || (p === 'ollama' ? 'http://localhost:11434' : '')).replace(/\/$/, '');
      if (!base) throw new Error('أدخل عنوان API');
      if (p === 'ollama') {
        const r = await fetch(base + '/api/tags', { method: 'GET' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json();
        status.textContent = 'متصل. النماذج المتاحة: ' + (j.models || []).map(m => m.name).slice(0, 6).join(', ') || 'لا نماذج';
      } else {
        const r = await fetch(base + '/models', { headers: apiKey.value ? { Authorization: 'Bearer ' + apiKey.value } : {} });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json();
        status.textContent = 'متصل. عدد النماذج: ' + (j.data?.length ?? '؟');
      }
    } catch (e) {
      status.textContent = 'فشل الاتصال: ' + (e?.message || e) + ' — تأكد أن الخدمة تعمل وأن CORS مسموح.';
    }
  }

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
        h('h3', { text: 'مساعد AI (اختياري)' }),
        h('p', { class: 'hint', text: 'أدوات PDF كلها تعمل بدون AI. المزوّد الخارجي اختياري تمامًا وبمفتاحك أنت. الاشتراك في ChatGPT لا يعني أن OpenAI API مجانية؛ الفوترة منفصلة.' }),
        h('div', { class: 'field', style: { marginTop: '10px' } }, [h('label', { text: 'المزوّد' }), provider]),
        h('div', { class: 'field' }, [h('label', { text: 'API Base URL' }), baseUrl]),
        h('div', { class: 'field' }, [h('label', { text: 'Model' }), model]),
        h('div', { class: 'field' }, [h('label', { text: 'API Key' }), apiKey]),
        h('p', { class: 'hint', text: 'تنبيه أمان: أي مفتاح يُخزَّن في المتصفح يمكن قراءته من الجهاز نفسه. استخدم مفتاحًا محدود الصلاحية، ولا تستخدم مفاتيح حساسة.' }),
        h('div', { class: 'row' }, [
          h('button', { class: 'btn btn-primary', text: 'حفظ', onclick: saveAi }),
          h('button', { class: 'btn', text: 'اختبار الاتصال', onclick: testConnection }),
        ]),
        status,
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
