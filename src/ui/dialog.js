import { h, $ } from '../core/util.js';

export function openModal({ title, body, actions = [], wide = false, onClose }) {
  const root = $('#modalRoot');
  const backdrop = h('div', { class: 'modal-backdrop' });
  const close = () => { backdrop.remove(); document.removeEventListener('keydown', onKey); onClose?.(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const modal = h('div', { class: 'modal' + (wide ? ' wide' : '') }, [
    h('div', { class: 'modal-head' }, [
      h('h2', { text: title || '' }),
      h('button', { class: 'icon-btn', onclick: close, 'aria-label': 'close', html: '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>' }),
    ]),
    h('div', { class: 'modal-body' }, typeof body === 'string' ? [h('p', { text: body })] : [body]),
    h('div', { class: 'modal-foot' }, actions.map(a =>
      h('button', { class: 'btn ' + (a.kind || ''), onclick: async () => { const keep = await a.onClick?.(close); if (!keep) close(); } }, [a.label])
    )),
  ]);
  backdrop.append(modal);
  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
  root.append(backdrop);
  document.addEventListener('keydown', onKey);
  return close;
}

export function confirmDialog(message, { title = 'تأكيد', okLabel = 'تأكيد', cancelLabel = 'إلغاء', danger = false } = {}) {
  return new Promise((resolve) => {
    openModal({
      title, body: message,
      actions: [
        { label: cancelLabel, kind: 'btn-ghost', onClick: () => resolve(false) },
        { label: okLabel, kind: danger ? 'btn-danger' : 'btn-primary', onClick: () => resolve(true) },
      ],
      onClose: () => resolve(false),
    });
  });
}

export function promptText({ title = 'إدخال', label = '', value = '', placeholder = '', multiline = false } = {}) {
  return new Promise((resolve) => {
    const input = multiline
      ? h('textarea', { class: 'textarea', placeholder, value })
      : h('input', { class: 'input', placeholder, value });
    const body = h('div', {}, [h('div', { class: 'field' }, [label ? h('label', { text: label }) : null, input])]);
    openModal({
      title, body,
      actions: [
        { label: 'إلغاء', kind: 'btn-ghost', onClick: () => resolve(null) },
        { label: 'تأكيد', kind: 'btn-primary', onClick: () => resolve(input.value) },
      ],
      onClose: () => resolve(null),
    });
    setTimeout(() => input.focus(), 40);
  });
}
