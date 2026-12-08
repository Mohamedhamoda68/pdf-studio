import { h, fmtBytes, fmtDate, download, pickFiles } from '../core/util.js';
import * as db from '../core/db.js';
import { toastOk, toastErr } from '../ui/toast.js';
import { confirmDialog } from '../ui/dialog.js';
import { openLibraryFile } from '../pdf/session.js';
import { openFiles, refreshStatus } from '../main.js';
import { emptyState, ICONS } from '../ui/states.js';

export async function mount(root) {
  let mode = 'all'; // all | favorites | trash
  let query = '';

  const listBox = h('div', { class: 'grid', style: { gap: '8px' } });
  const searchInput = h('input', { class: 'input', placeholder: 'ابحث بالاسم…', oninput: (e) => { query = e.target.value.toLowerCase(); paint(); } });

  const tabs = h('div', { class: 'seg' }, [
    h('button', { class: 'on', text: 'الكل', onclick: (e) => setMode('all', e) }),
    h('button', { text: 'المفضلة', onclick: (e) => setMode('favorites', e) }),
    h('button', { text: 'السلة', onclick: (e) => setMode('trash', e) }),
  ]);

  function setMode(m, ev) {
    mode = m;
    [...tabs.children].forEach(b => b.classList.toggle('on', b === ev.currentTarget));
    paint();
  }

  let cache = [];
  async function refresh() {
    cache = await db.listFiles({ includeTrashed: true });
    paint();
  }

  function paint() {
    listBox.innerHTML = '';
    let items = cache;
    if (mode === 'favorites') items = items.filter(f => f.favorite && !f.trashed);
    else if (mode === 'trash') items = items.filter(f => f.trashed);
    else items = items.filter(f => !f.trashed);
    if (query) items = items.filter(f => (f.name || '').toLowerCase().includes(query));
    if (!items.length) {
      listBox.append(h('div', { class: 'card' }, [emptyState({
        iconPath: mode === 'trash' ? ICONS.folder : ICONS.file,
        title: query ? 'لا نتائج مطابقة' : (mode === 'trash' ? 'السلة فارغة' : mode === 'favorites' ? 'لا مفضلة بعد' : 'لا توجد ملفات'),
        body: query ? 'جرّب كلمة أخرى من اسم الملف.' : (mode === 'trash' ? 'الملفات التي تحذفها تبقى هنا حتى تحذفها نهائيًا.' : 'افتح ملف PDF من جهازك، وسيظهر في المكتبة تلقائيًا.'),
        actions: query || mode !== 'all' ? [] : [h('button', { class: 'btn btn-primary btn-sm', onclick: async () => { const f = await pickFiles({ accept: '.pdf,application/pdf' }); if (f.length) openFiles(f); } }, ['فتح PDF'])],
      })]));
      return;
    }
    for (const f of items) {
      const row = h('div', { class: 'file-row' }, [
        h('div', { class: 'file-ico', html: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 2h7l5 5v15a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Z" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M13 2v5h5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>' }),
        h('div', { class: 'file-meta' }, [
          h('div', { class: 'file-name', text: f.name }),
          h('div', { class: 'file-sub', text: `${f.pages || '—'} صفحة · ${fmtBytes(f.size)} · ${fmtDate(f.updatedAt)}` }),
        ]),
        h('div', { class: 'row' }, [
          f.trashed
            ? h('button', { class: 'btn btn-sm', text: 'استرجاع', onclick: async (e) => { e.stopPropagation(); await db.restoreFile(f.id); toastOk('تم الاسترجاع'); refresh(); } })
            : h('button', { class: 'icon-btn', title: 'مفضلة', html: '<svg viewBox="0 0 24 24" width="17" height="17"><path d="M12 4l2.5 5.2 5.5.8-4 3.9 1 5.6-5-2.7-5 2.7 1-5.6-4-3.9 5.5-.8Z" fill="' + (f.favorite ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>', onclick: async (e) => { e.stopPropagation(); await db.toggleFavorite(f.id); refresh(); } }),
          h('button', { class: 'icon-btn', title: 'تنزيل', html: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><path d="M8 11l4 4 4-4"/><path d="M5 19h14"/></svg>', onclick: async (e) => { e.stopPropagation(); const rec = await db.getFile(f.id); if (rec?.bytes) download(rec.bytes, rec.name); } }),
          h('button', { class: 'icon-btn', title: 'حذف', html: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4 7h16"/><path d="M9 7V5h6v2"/><path d="M6 7l1 13h10l1-13"/></svg>', onclick: async (e) => {
            e.stopPropagation();
            if (f.trashed) {
              if (await confirmDialog('حذف الملف نهائيًا؟ لا يمكن التراجع.', { danger: true, okLabel: 'حذف نهائي' })) { await db.deleteFileForever(f.id); toastOk('تم الحذف'); refresh(); }
            } else { await db.trashFile(f.id); toastOk('نُقل إلى السلة'); refresh(); }
          } }),
        ]),
      ]);
      if (!f.trashed) {
        row.onclick = async () => {
          try { await openLibraryFile(f.id); location.hash = '#/reader'; refreshStatus(); }
          catch (e) { toastErr(String(e.message || e)); }
        };
      }
      listBox.append(row);
    }
  }

  root.append(h('div', { class: 'page' }, [
    h('div', { class: 'page-head' }, [
      h('div', {}, [h('h1', { text: 'ملفاتي' }), h('p', { text: 'كل شيء محفوظ محليًا في متصفحك (IndexedDB). لا يُرفع أي ملف إلى خادم.' })]),
      h('div', { class: 'row' }, [
        h('button', { class: 'btn', onclick: async () => { const f = await pickFiles({ accept: '.pdf,application/pdf' }); if (f.length) { await openFiles(f, { goReader: false }); refresh(); } } }, ['إضافة ملف']),
      ]),
    ]),
    h('div', { class: 'row between wrap', style: { marginBottom: '12px' } }, [tabs, h('div', { style: { width: '260px' } }, [searchInput])]),
    listBox,
  ]));

  await refresh();
  return () => {};
}
