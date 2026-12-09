import { h, pickFiles, download } from '../core/util.js';
import { getTab } from '../core/store.js';
import { toastOk, toastErr, toastWarn } from '../ui/toast.js';
import { emptyState, ICONS } from '../ui/states.js';

const abs = (p) => new URL(p, location.href).href;

let workerPromise = null;
async function getWorker(onProgress) {
  if (workerPromise) return workerPromise;
  workerPromise = (async () => {
    const mod = await import('../../vendor/tesseract/tesseract.esm.min.js');
    const createWorker = mod.createWorker || mod.default?.createWorker;
    const worker = await createWorker('ara+eng', 1, {
      workerPath: abs('vendor/tesseract/worker.min.js'),
      corePath: abs('vendor/tesseract/core/tesseract-core-simd-lstm.wasm.js'),
      langPath: abs('vendor/tesseract/lang'),
      cacheMethod: 'none',
      workerBlobURL: false,
      logger: (m) => onProgress?.(m),
    });
    return worker;
  })();
  return workerPromise;
}

export async function mount(root) {
  const tab = getTab();
  let sourceCanvas = null;
  let sourceLabel = '';
  let busy = false;

  const outBox = h('div', { class: 'card', style: { marginTop: '16px' } }, [
    emptyState({ iconPath: ICONS.scan, title: 'لا يوجد نص بعد', body: 'اختر صفحة من المستند المفتوح أو صورة، ثم اضغط «استخراج النص».' }),
  ]);
  const status = h('span', { class: 'small muted', text: '' });
  const bar = h('div', { class: 'skeleton', style: { height: '6px', width: '0%', marginTop: '10px', display: 'none' } });

  async function pageCanvas(num, dpi = 300) {
    const page = await tab.pdfjsDoc.getPage(num);
    const vp = page.getViewport({ scale: dpi / 72, rotation: tab.rotation });
    const c = document.createElement('canvas');
    c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return c;
  }

  async function runOcr() {
    if (busy) return;
    if (!sourceCanvas) return toastWarn('اختر صفحة أو صورة أولًا');
    busy = true;
    outBox.replaceChildren(h('div', { class: 'loading-inline' }, [h('span', { class: 'spinner' }), h('span', { text: 'جارٍ التعرف على النص… أول مرة بيحمّل نموذج اللغة العربية (محليًا).' })]));
    bar.style.display = 'block'; bar.style.width = '4%';
    try {
      const worker = await getWorker((m) => {
        if (m?.status === 'recognizing text') {
          const pct = Math.round((m.progress || 0) * 100);
          bar.style.width = Math.max(6, pct) + '%';
          status.textContent = 'التعرف: ' + pct + '%';
        } else if (m?.status) status.textContent = m.status;
      });
      const { data } = await worker.recognize(sourceCanvas);
      const text = (data.text || '').trim();
      bar.style.width = '100%';
      status.textContent = `انتهى · ثقة ${Math.round(data.confidence || 0)}% · ${text.length} حرف`;
      if (!text) {
        outBox.replaceChildren(emptyState({ iconPath: ICONS.alert, title: 'لم يُعثر على نص', body: 'الصفحة قد تكون فارغة أو الصورة غير واضحة.' }));
      } else {
        const area = h('textarea', { class: 'textarea', style: { minHeight: '260px', direction: 'rtl', textAlign: 'right', fontSize: '13px' } });
        area.value = text;
        outBox.replaceChildren(
          h('div', { class: 'card-head' }, [
            h('h3', { text: 'النص المستخرج' }),
            h('div', { class: 'row' }, [
              h('button', { class: 'btn btn-sm', text: 'نسخ', onclick: async () => { try { await navigator.clipboard.writeText(area.value); toastOk('تم النسخ'); } catch { toastErr('تعذر النسخ'); } } }),
              h('button', { class: 'btn btn-sm', text: 'تنزيل TXT', onclick: () => download(new Blob([area.value], { type: 'text/plain;charset=utf-8' }), (tab?.name || 'ocr') + '-نص.txt') }),
            ]),
          ]),
          area,
        );
      }
      toastOk('تم التعرف على النص');
    } catch (e) {
      console.error(e);
      outBox.replaceChildren(emptyState({ iconPath: ICONS.alert, title: 'تعذر التعرف', body: String(e?.message || e) }));
      toastErr('تعذر التعرف على النص');
    } finally {
      busy = false;
      setTimeout(() => { bar.style.display = 'none'; }, 600);
    }
  }

  const pageSelect = h('select', { class: 'select', style: { maxWidth: '180px' } },
    tab ? Array.from({ length: tab.numPages }, (_, i) => h('option', { value: String(i + 1), text: 'صفحة ' + (i + 1) })) : []);
  if (tab) pageSelect.value = String(tab.currentPage || 1);

  const pickPage = async () => {
    if (!tab) return;
    sourceLabel = 'صفحة ' + pageSelect.value;
    sourceCanvas = await pageCanvas(Number(pageSelect.value));
    status.textContent = `جاهز: ${sourceLabel} · ${sourceCanvas.width}×${sourceCanvas.height}`;
  };

  const pickImage = async () => {
    const files = await pickFiles({ accept: 'image/*' });
    if (!files.length) return;
    const img = new Image();
    img.src = URL.createObjectURL(files[0]);
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    sourceCanvas = c; sourceLabel = files[0].name;
    status.textContent = `جاهز: ${sourceLabel} · ${c.width}×${c.height}`;
  };

  const hero = h('div', { class: 'tool-hero' }, [
    h('span', { class: 'tool-ico', html: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V5h3M20 8V5h-3M4 16v3h3M20 16v3h-3"/><path d="M7 12h10"/></svg>' }),
    h('div', { class: 'tool-body' }, [
      h('h2', {}, [h('span', { text: 'OCR Studio' }), h('span', { class: 'badge accent', text: 'يعمل محليًا' })]),
      h('p', { text: 'استخراج نص عربي وإنجليزي من صفحة في المستند أو من صورة. النموذج والمحرك داخل التطبيق، والصورة لا تُرفع لأي خادم.' }),
    ]),
  ]);

  const controls = h('div', { class: 'card', style: { marginTop: '16px' } }, [
    h('div', { class: 'row wrap', style: { gap: '10px' } }, [
      tab ? pageSelect : null,
      tab ? h('button', { class: 'btn', text: 'اختيار الصفحة', onclick: pickPage }) : null,
      h('button', { class: 'btn', text: 'صورة من الجهاز', onclick: pickImage }),
      h('button', { class: 'btn btn-primary', text: 'استخراج النص', onclick: runOcr }),
    ]),
    status, bar,
    tab ? null : h('p', { class: 'hint', style: { marginTop: '10px' }, text: 'مفيش مستند مفتوح. تقدر تختار صورة، أو تفتح PDF الأول.' }),
  ]);

  root.append(h('div', { class: 'page' }, [
    h('div', { class: 'page-head' }, [h('div', {}, [h('h1', { text: 'OCR Studio' }), h('p', { text: 'تعرف على النص من صفحة أو صورة، بالعربي والإنجليزي، داخل المتصفح.' })])]),
    hero, controls, outBox,
  ]));

  if (tab) { try { await pickPage(); } catch {} }
  return () => {};
}
