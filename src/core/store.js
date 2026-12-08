import { uid } from './util.js';

const listeners = new Map();

export const state = {
  view: 'home',
  lang: 'ar',
  theme: 'light',
  sidebarOpen: false,
  inspectorOpen: false,
  tabs: [],          // open documents
  activeTabId: null,
  status: { page: null, pages: null, zoom: 1, size: '', save: 'saved' },
  settings: { defaultFont: 'Cairo', defaultPageSize: 'A4', autoSave: true, ai: { provider: 'none' } },
};

export function getTab(id = state.activeTabId) { return state.tabs.find(t => t.id === id) || null; }
export function addTab(tab) { state.tabs.push(tab); state.activeTabId = tab.id; emit('tabs'); return tab; }
export function closeTab(id) {
  const i = state.tabs.findIndex(t => t.id === id);
  if (i < 0) return;
  state.tabs.splice(i, 1);
  if (state.activeTabId === id) state.activeTabId = state.tabs[Math.max(0, i - 1)]?.id ?? null;
  emit('tabs');
}
export function setStatus(patch) { Object.assign(state.status, patch); emit('status'); }

export function on(evt, fn) {
  if (!listeners.has(evt)) listeners.set(evt, new Set());
  listeners.get(evt).add(fn);
  return () => listeners.get(evt).delete(fn);
}
export function emit(evt, data) { (listeners.get(evt) || []).forEach(fn => fn(data)); }

/** Undo/redo stack over immutable snapshots of an editor document. */
export class History {
  constructor(limit = 80) { this.limit = limit; this.past = []; this.future = []; this.onChange = null; }
  push(snapshot) {
    this.past.push(snapshot);
    if (this.past.length > this.limit) this.past.shift();
    this.future.length = 0;
    this.onChange?.();
  }
  undo(current) {
    if (!this.past.length) return null;
    const prev = this.past.pop();
    this.future.push(current);
    this.onChange?.();
    return prev;
  }
  redo(current) {
    if (!this.future.length) return null;
    const next = this.future.pop();
    this.past.push(current);
    this.onChange?.();
    return next;
  }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  clear() { this.past.length = 0; this.future.length = 0; this.onChange?.(); }
}
export const clone = (o) => (typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o)));
export { uid };
