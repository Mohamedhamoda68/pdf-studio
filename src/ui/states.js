import { h } from '../core/util.js';

const svg = (p, w = 22) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;

export const ICONS = {
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/>',
  pages: '<rect x="3" y="5" width="8" height="14" rx="1.5"/><rect x="13" y="5" width="8" height="14" rx="1.5"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/>',
  alert: '<path d="M12 8v5"/><path d="M12 17h.01"/><circle cx="12" cy="12" r="9"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  dot: '<circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8Z"/>',
  scan: '<path d="M4 8V5h3M20 8V5h-3M4 16v3h3M20 16v3h-3"/><path d="M7 12h10"/>',
  swap: '<path d="M4 8h13l-3-3M20 16H7l3 3"/>',
  zip: '<path d="M12 3v6M9 6l3 3 3-3M12 21v-6M9 18l3-3 3 3"/>',
  type: '<path d="M5 6h14M12 6v12"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 10v10M15 10v10"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4 18l5-5 4 4 3-3 4 4"/>',
  note: '<path d="M4 5h16v10l-4 4H4Z"/><path d="M8 9h8M8 13h5"/>',
  lock: '<rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  form: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h6M7 13h10M7 17h4"/>',
  chart: '<path d="M4 19V5"/><path d="M4 19h16"/><path d="M8 16v-5M12 16V8M16 16v-3"/>',
  print: '<path d="M7 8V4h10v4"/><rect x="4" y="8" width="16" height="8" rx="2"/><path d="M7 16h10v4H7z"/>',
  edit: '<path d="M4 20h4l10-10-4-4L4 16Z"/><path d="M14 6l4 4"/>',
  folder: '<path d="M3.5 7a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z"/>',
};

export const icon = (path, w = 22) => svg(path, w);

/** Designed empty state: icon badge, title, body, actions. */
export function emptyState({ iconPath = ICONS.file, title = '', body = '', actions = [] } = {}) {
  return h('div', { class: 'empty' }, [
    h('span', { class: 'empty-ico', html: svg(iconPath, 26) }),
    title ? h('h3', { text: title }) : null,
    body ? h('p', { text: body }) : null,
    actions.length ? h('div', { class: 'empty-actions' }, actions) : null,
  ]);
}

/** Designed error state with an optional retry button. */
export function errorState({ title = 'تعذر إكمال العملية', body = '', retry = null } = {}) {
  return h('div', { class: 'state-card error' }, [
    h('span', { class: 'empty-ico', html: svg(ICONS.alert, 26) }),
    h('h3', { text: title }),
    body ? h('p', { text: body }) : null,
    retry ? h('div', { class: 'empty-actions' }, [h('button', { class: 'btn btn-sm', onclick: retry }, ['إعادة المحاولة'])]) : null,
  ]);
}

/** Skeleton placeholder blocks while content loads. */
export function loadingState({ label = 'جارٍ التحميل…', lines = 3, cards = 0 } = {}) {
  const wrap = h('div', { style: { padding: '8px 0' } }, [
    h('div', { class: 'loading-inline', style: { marginBottom: '14px' } }, [h('span', { class: 'spinner' }), h('span', { text: label })]),
  ]);
  if (cards) {
    const g = h('div', { class: 'grid grid-3' });
    for (let i = 0; i < cards; i++) g.append(h('div', { class: 'skeleton sk-card' }));
    wrap.append(g);
  }
  for (let i = 0; i < lines; i++) wrap.append(h('div', { class: 'skeleton sk-line', style: { width: (100 - i * 12) + '%' } }));
  return wrap;
}
