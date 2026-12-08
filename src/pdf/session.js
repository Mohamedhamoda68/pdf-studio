import { openPdfJsDocument, pdfjsLib } from './pdfjs.js';
import { addTab, closeTab, getTab, state, emit } from '../core/store.js';
import { uid, readFileAsArrayBuffer } from '../core/util.js';
import { pageText } from './textutil.js';
import * as db from '../core/db.js';

export async function openPdfFile(file, { fileId = null, name = file.name } = {}) {
  const bytes = new Uint8Array(await readFileAsArrayBuffer(file));
  return openPdfBytes(bytes, { name, fileId, size: file.size });
}

export async function openPdfBytes(bytes, { name = 'document.pdf', fileId = null, size = null, saveToLibrary = true } = {}) {
  const doc = await openPdfJsDocument(bytes);
  const meta = await doc.getMetadata().catch(() => ({ info: {} }));
  const tab = {
    id: uid('tab'),
    kind: 'pdf',
    name: (name || 'document').replace(/\.pdf$/i, '') || 'document',
    fileName: name || 'document.pdf',
    bytes,
    size: size ?? bytes.byteLength,
    pdfjsDoc: doc,
    numPages: doc.numPages,
    currentPage: 1,
    zoom: 'fit-width',
    scale: 1,
    rotation: 0,
    spread: false,
    nightMode: false,
    meta: meta?.info || {},
    fileId,
    dirty: false,
  };
  if (saveToLibrary && !fileId) {
    try {
      const rec = await db.saveFileRecord({
        name: tab.fileName,
        kind: 'pdf',
        size: bytes.byteLength,
        pages: doc.numPages,
        bytes: new Blob([bytes], { type: 'application/pdf' }),
      });
      tab.fileId = rec.id;
    } catch (e) { console.warn('library save failed', e); }
  }
  addTab(tab);
  return tab;
}

export async function openLibraryFile(id) {
  const existing = state.tabs.find(t => t.fileId === id);
  if (existing) { state.activeTabId = existing.id; emit('tabs'); return existing; }
  const rec = await db.getFile(id);
  if (!rec || !rec.bytes) throw new Error('الملف غير موجود في المكتبة');
  const buf = await rec.bytes.arrayBuffer();
  return openPdfBytes(new Uint8Array(buf), { name: rec.name, fileId: rec.id, size: rec.size, saveToLibrary: false });
}

export function activeTab() { return getTab(); }

export async function replaceTabBytes(tabId, bytes, { markDirty = true } = {}) {
  const tab = getTab(tabId);
  if (!tab) return null;
  try { tab.pdfjsDoc?.destroy?.(); } catch {}
  const doc = await openPdfJsDocument(bytes);
  tab.bytes = bytes;
  tab.size = bytes.byteLength;
  tab.pdfjsDoc = doc;
  tab.numPages = doc.numPages;
  tab.currentPage = Math.min(tab.currentPage || 1, doc.numPages);
  tab._textCache = null;
  tab.dirty = markDirty;
  emit('tabs');
  return tab;
}

export async function persistTab(tab) {
  if (!tab) return null;
  const blob = new Blob([tab.bytes], { type: 'application/pdf' });
  if (tab.fileId) {
    const rec = await db.getFile(tab.fileId);
    if (rec) {
      rec.bytes = blob; rec.size = tab.size; rec.pages = tab.numPages;
      rec.name = tab.fileName || rec.name; rec.lastPage = tab.currentPage;
      await db.saveFileRecord(rec);
    } else tab.fileId = null;
  }
  if (!tab.fileId) {
    const rec = await db.saveFileRecord({
      name: tab.fileName || tab.name + '.pdf', kind: 'pdf',
      size: tab.size, pages: tab.numPages, bytes: blob, lastPage: tab.currentPage,
    });
    tab.fileId = rec.id;
  }
  tab.dirty = false;
  emit('tabs');
  return tab.fileId;
}

export function closeDocument(tabId) { closeTab(tabId); }

export async function textOfPage(tab, pageNum) {
  if (!tab._textCache) tab._textCache = new Map();
  if (tab._textCache.has(pageNum)) return tab._textCache.get(pageNum);
  const page = await tab.pdfjsDoc.getPage(pageNum);
  const tc = await page.getTextContent();
  const items = tc.items.filter(i => typeof i.str === 'string' && i.str.length);
  const text = pageText(items);
  const res = { items, text };
  tab._textCache.set(pageNum, res);
  return res;
}

export async function fullText(tab, onProgress) {
  const pages = [];
  for (let p = 1; p <= tab.numPages; p++) {
    const { text } = await textOfPage(tab, p);
    pages.push({ page: p, text });
    onProgress?.(p, tab.numPages);
  }
  return pages;
}

export { pdfjsLib };
