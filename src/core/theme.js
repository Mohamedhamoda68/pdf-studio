const KEY = 'pdfstudio.theme';
export function getTheme() { return document.documentElement.dataset.theme || 'light'; }
export function setTheme(mode) {
  const m = mode === 'dark' ? 'dark' : mode === 'light' ? 'light' : (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.dataset.theme = m;
  try { localStorage.setItem(KEY, m); } catch {}
  window.dispatchEvent(new CustomEvent('app:theme', { detail: m }));
  return m;
}
export function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch {}
  setTheme(saved || 'light');
}
export function toggleTheme() { return setTheme(getTheme() === 'dark' ? 'light' : 'dark'); }
