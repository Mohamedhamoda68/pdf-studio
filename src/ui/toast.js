import { $ } from '../core/util.js';
export function toast(message, kind = '', ms = 3200) {
  const root = $('#toastRoot');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = message;
  root.append(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateY(6px)'; }, ms);
  setTimeout(() => el.remove(), ms + 260);
}
export const toastOk = (m) => toast(m, 'good');
export const toastErr = (m) => toast(m, 'bad', 5000);
export const toastWarn = (m) => toast(m, 'warn', 4200);
