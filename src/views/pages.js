import { h, download, pickFiles } from '../core/util.js';
import { getTab, emit } from '../core/store.js';
import * as ops from '../pdf/ops.js';
import { replaceTabBytes, openPdfBytes } from '../pdf/session.js';
import { toast, toastOk, toastErr, toastWarn } from '../ui/toast.js';
import { promptText, confirmDialog, openModal } from '../ui/dialog.js';
import { refreshStatus, openFiles } from '../main.js';
import { renderPageBitmap } from '../pdf/raster.js';
import { emptyState, ICONS } from '../ui/states.js';

const svg = (p, w = 17) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}">${p}</svg>`;

export async function mount(root) {
  const tab = getTab();
  if (!tab) {
    root.append(h('div', { class: 'page' }, [emptyState({
      iconPath: ICONS.pages,
      title: 'افتح مستندًا لإدارة صفحاته',
      body: 'إدارة الصفحات تحتاج مستندًا مفتوحًا: حذف، تكرار، تدوير، استخراج، إدراج صفحة، علامة مائية، وترقيم.',
      actions: [h('button', { class: 'btn btn-primary', onclick: async () => { const f = await pickFiles({ accept: '.pdf,application/pdf' }); if (f.length) openFiles(f); } }, ['فتح PDF'])],
    })]));
    return () => {};
  }

  let selected = new Set();
  let busy = false;

  const grid = h('div', { class: 'pm-grid' });
  const countLabel = h('span', { class: 'small muted' });

  const toolbar = h('div', { class: 'pm-toolbar' }, [
    h('button', { class: 'btn btn-sm', text: 'تحديد الكل', onclick: () => { selected = new Set(Array.from({ length: tab.numPages }, (_, i) => i + 1)); paint(); } }),
    h('button', { class: 'btn btn-sm', text: 'إلغاء التحديد', onclick: () => { selected.clear(); paint(); } }),
    h('span', { class: 'divider' }),
    h('button', { class: 'btn btn-sm', html: svg('<path d="M4 12a8 8 0 1 1 2.4 5.7" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M4 7v5h5" fill="none" stroke="currentColor" stroke-width="1.7"/>') + ' يمين', onclick: () => applySel(sel => ops.rotatePages(tab.bytes, sel, 90)) }),
    h('button', { class: 'btn btn-sm', html: svg('<path d="M20 12a8 8 0 1 0-2.4 5.7" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M20 7v5h-5" fill="none" stroke="currentColor" stroke-width="1.7"/>') + ' يسار', onclick: () => applySel(sel => ops.rotatePages(tab.bytes, sel, -90)) }),
    h('button', { class: 'btn btn-sm', text: 'تكرار', onclick: async () => {
      const sel = selArray();
      if (!sel.length) return toastWarn('اختر صفحة أولًا');
      let bytes = tab.bytes;
      for (const n of [...sel].sort((a, b) => b - a)) bytes = await ops.duplicatePage(bytes, n, true);
      await applyBytes(bytes, 'تم التكرار');
    } }),
    h('button', { class: 'btn btn-sm btn-danger', text: 'حذف', onclick: async () => {
      const sel = selArray();
      if (!sel.length) return toastWarn('اختر صفحة أولًا');
      if (sel.length >= tab.numPages) return toastErr('لا يمكن حذف كل الصفحات');
      if (!(await confirmDialog(`حذف ${sel.length} صفحة؟`, { danger: true, okLabel: 'حذف' }))) return;
      const bytes = await ops.deletePages(tab.bytes, sel);
      selected.clear();
      await applyBytes(bytes, 'تم حذف الصفحات');
    } }),
    h('button', { class: 'btn btn-sm', text: 'استخراج', onclick: async () => {
      const sel = selArray();
      if (!sel.length) return toastWarn('اختر صفحة أولًا');
      try {
        const bytes = await ops.extractPages(tab.bytes, sel);
        download(new Blob([bytes], { type: 'application/pdf' }), `${tab.name}-مستخرج.pdf`);
        toastOk(`تم استخراج ${sel.length} صفحة`);
      } catch (e) { toastErr(String(e.message || e)); }
    } }),
    h('button', { class: 'btn btn-sm', text: 'إدراج صفحة فارغة', onclick: async () => {
      const at = await promptText({ title: 'إدراج صفحة فارغة', label: 'بعد أي صفحة؟ (0 = البداية)', value: String(tab.currentPage) });
      if (at === null) return;
      const bytes = await ops.insertBlankPage(tab.bytes, Number(at) || 0);
      await applyBytes(bytes, 'تمت الإضافة');
    } }),
    h('button', { class: 'btn btn-sm', text: 'ترقيم الصفحات', onclick: numberDialog }),
    h('button', { class: 'btn btn-sm', text: 'علامة مائية', onclick: watermarkDialog }),
    h('span', { class: 'spacer' }),
    countLabel,
  ]);

  const page = h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } }, [
    h('div', { class: 'page-head', style: { padding: '16px 18px 0', marginBottom: '10px' } }, [
      h('div', {}, [h('h1', { text: 'إدارة الصفحات' }), h('p', { text: `${tab.name} · ${tab.numPages} صفحة` })]),
    ]),
    toolbar,
    h('div', { style: { flex: '1', overflow: 'auto' } }, [grid]),
  ]);
  root.append(page);

  function selArray() { return Array.from(selected).sort((a, b) => a - b); }

  function paint() {
    countLabel.textContent = selected.size ? `${selected.size} محددة` : 'لم يتم تحديد شيء';
    grid.querySelectorAll('.pm-item').forEach(el => {
      const n = Number(el.dataset.page);
      el.classList.toggle('on', selected.has(n));
    });
  }

  async function applySel(fn) {
    const sel = selArray();
    if (!sel.length) return toastWarn('اختر صفحة أولًا');
    const bytes = await fn(sel);
    await applyBytes(bytes, 'تم التطبيق');
  }

  async function applyBytes(bytes, msg) {
    if (busy) return;
    busy = true;
    try {
      await replaceTabBytes(tab.id, bytes);
      toastOk(msg);
      emit('tabs');
      refreshStatus();
      await renderGrid();
    } catch (e) { toastErr('فشلت العملية: ' + (e?.message || e)); }
    finally { busy = false; }
  }

  async function renderGrid() {
    grid.innerHTML = '';
    for (let n = 1; n <= tab.numPages; n++) {
      const canvas = document.createElement('canvas');
      const item = h('div', {
        class: 'pm-item', dataset: { page: n }, draggable: 'true',
        onclick: (e) => {
          if (e.ctrlKey || e.metaKey) { selected.has(n) ? selected.delete(n) : selected.add(n); }
          else { selected = new Set([n]); }
          paint();
        },
        ondragstart: (e) => { e.dataTransfer.setData('text/plain', String(n)); item.classList.add('dragging'); },
        ondragend: () => item.classList.remove('dragging'),
        ondragover: (e) => { e.preventDefault(); item.classList.add('drop-target'); },
        ondragleave: () => item.classList.remove('drop-target'),
        ondrop: async (e) => {
          e.preventDefault(); item.classList.remove('drop-target');
          const from = Number(e.dataTransfer.getData('text/plain'));
          const to = n;
          if (!from || from === to) return;
          const order = Array.from({ length: tab.numPages }, (_, i) => i + 1);
          const [moved] = order.splice(from - 1, 1);
          order.splice(to - 1, 0, moved);
          const bytes = await ops.reorderPages(tab.bytes, order);
          await applyBytes(bytes, 'تم الترتيب');
        },
      }, [
        h('div', { class: 'pm-check', text: '✓' }),
        canvas,
        h('div', { class: 'pm-label', text: 'صفحة ' + n }),
      ]);
      grid.append(item);
      try {
        const p = await tab.pdfjsDoc.getPage(n);
        const vp = p.getViewport({ scale: 1, rotation: tab.rotation });
        const v2 = p.getViewport({ scale: 150 / vp.width, rotation: tab.rotation });
        canvas.width = Math.floor(v2.width); canvas.height = Math.floor(v2.height);
        await renderPageBitmap(p, v2, canvas).promise;
      } catch (e) { canvas.replaceWith(h('div', { class: 'small muted', text: 'تعذر العرض' })); }
    }
    paint();
  }

  function numberDialog() {
    const pos = h('select', { class: 'select' }, [
      h('option', { value: 'bottom-center', text: 'أسفل الوسط' }),
      h('option', { value: 'bottom-right', text: 'أسفل اليمين' }),
      h('option', { value: 'bottom-left', text: 'أسفل اليسار' }),
      h('option', { value: 'top-center', text: 'أعلى الوسط' }),
    ]);
    const start = h('input', { class: 'input', type: 'number', value: '1' });
    const tpl = h('input', { class: 'input', value: '{n} / {total}' });
    const scope = h('select', { class: 'select' }, [h('option', { value: 'all', text: 'كل الصفحات' }), h('option', { value: 'sel', text: 'الصفحات المحددة' })]);
    openModal({
      title: 'ترقيم الصفحات',
      body: h('div', {}, [
        h('div', { class: 'field' }, [h('label', { text: 'الموضع' }), pos]),
        h('div', { class: 'field' }, [h('label', { text: 'يبدأ من' }), start]),
        h('div', { class: 'field' }, [h('label', { text: 'الصيغة ({n} رقم الصفحة، {total} الإجمالي)' }), tpl]),
        h('div', { class: 'field' }, [h('label', { text: 'النطاق' }), scope]),
      ]),
      actions: [
        { label: 'إلغاء', kind: 'btn-ghost' },
        { label: 'تطبيق', kind: 'btn-primary', onClick: async () => {
          try {
            const pages = scope.value === 'sel' ? selArray() : null;
            if (scope.value === 'sel' && !pages.length) { toastWarn('اختر صفحات أولًا'); return true; }
            const bytes = await ops.addPageNumbers(tab.bytes, { pages, position: pos.value, startAt: Number(start.value) || 1, template: tpl.value || '{n}' });
            await applyBytes(bytes, 'تمت إضافة الترقيم');
          } catch (e) { toastErr(String(e.message || e)); }
        } },
      ],
    });
  }

  function watermarkDialog() {
    const text = h('input', { class: 'input', value: 'DRAFT' });
    const size = h('input', { class: 'input', type: 'number', value: '64' });
    const op = h('input', { class: 'input', type: 'number', value: '0.15', step: '0.05', min: '0.02', max: '1' });
    openModal({
      title: 'علامة مائية',
      body: h('div', {}, [
        h('div', { class: 'field' }, [h('label', { text: 'النص' }), text]),
        h('div', { class: 'field' }, [h('label', { text: 'حجم الخط' }), size]),
        h('div', { class: 'field' }, [h('label', { text: 'الشفافية (0.02 - 1)' }), op]),
        h('p', { class: 'hint', text: 'النص العربي في العلامة المائية يحتاج خطًا عربيًا مضمّنًا، وهذا يُضاف في نسخة لاحقة. حاليًا العلامة المائية تدعم الحروف اللاتينية والأرقام.' }),
      ]),
      actions: [
        { label: 'إلغاء', kind: 'btn-ghost' },
        { label: 'تطبيق', kind: 'btn-primary', onClick: async () => {
          try {
            const bytes = await ops.addWatermark(tab.bytes, { text: text.value, fontSize: Number(size.value), opacity: Number(op.value) });
            await applyBytes(bytes, 'تمت إضافة العلامة المائية');
          } catch (e) { toastErr(String(e.message || e)); }
        } },
      ],
    });
  }

  await renderGrid();
  return () => {};
}
