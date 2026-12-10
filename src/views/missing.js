import { h } from '../core/util.js';

/**
 * Fallback for a route that does not exist. It never claims a feature exists
 * and never leaves the user on a blank page: it says the link is not part of
 * the app and offers the way back.
 */
export function mountMissing(root, route) {
  root.append(h('div', { class: 'page' }, [
    h('div', { class: 'page-head' }, [
      h('div', {}, [
        h('h1', { text: 'الصفحة مش موجودة' }),
        h('p', { class: 'small muted', text: 'الرابط ده مش جزء من التطبيق.' }),
      ]),
    ]),
    h('div', { class: 'card' }, [
      h('p', { class: 'small muted', text: `المسار: #/${route}` }),
      h('div', { class: 'row', style: { marginTop: '10px' } }, [
        h('button', { class: 'btn btn-primary', text: 'الرئيسية', onclick: () => { location.hash = '#/home'; } }),
      ]),
    ]),
  ]));
  return () => {};
}
