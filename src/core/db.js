/* IndexedDB storage: files, projects, chats, settings, folders */
const DB_NAME = 'pdfstudio';
const DB_VERSION = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('files')) {
        const s = db.createObjectStore('files', { keyPath: 'id' });
        s.createIndex('updatedAt', 'updatedAt');
        s.createIndex('folderId', 'folderId');
        s.createIndex('trashed', 'trashed');
      }
      if (!db.objectStoreNames.contains('projects')) {
        const s = db.createObjectStore('projects', { keyPath: 'id' });
        s.createIndex('updatedAt', 'updatedAt');
      }
      if (!db.objectStoreNames.contains('chats')) {
        const s = db.createObjectStore('chats', { keyPath: 'id' });
        s.createIndex('docKey', 'docKey');
      }
      if (!db.objectStoreNames.contains('folders')) db.createObjectStore('folders', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    try { out = fn(s); } catch (e) { reject(e); return; }
    t.oncomplete = () => resolve(out?.__req ? out.__req.result : out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}
const req = (r) => ({ __req: r });

export const db = {
  async put(store, value) { return tx(store, 'readwrite', s => req(s.put(value))); },
  async get(store, key) { return tx(store, 'readonly', s => req(s.get(key))); },
  async del(store, key) { return tx(store, 'readwrite', s => req(s.delete(key))); },
  async all(store) { return tx(store, 'readonly', s => req(s.getAll())); },
  async clear(store) { return tx(store, 'readwrite', s => req(s.clear())); },
  async byIndex(store, index, value) { return tx(store, 'readonly', s => req(s.index(index).getAll(value))); },
};

/* ---- files ---- */
export async function saveFileRecord(rec) {
  const now = Date.now();
  const record = { createdAt: now, favorite: false, trashed: false, folderId: null, ...rec, updatedAt: now };
  await db.put('files', record);
  return record;
}
export async function listFiles({ includeTrashed = false } = {}) {
  const all = await db.all('files');
  return all.filter(f => includeTrashed || !f.trashed).sort((a, b) => b.updatedAt - a.updatedAt);
}
export async function getFile(id) { return db.get('files', id); }
export async function trashFile(id) { const f = await getFile(id); if (!f) return; f.trashed = true; f.updatedAt = Date.now(); await db.put('files', f); }
export async function restoreFile(id) { const f = await getFile(id); if (!f) return; f.trashed = false; f.updatedAt = Date.now(); await db.put('files', f); }
export async function deleteFileForever(id) { return db.del('files', id); }
export async function toggleFavorite(id) { const f = await getFile(id); if (!f) return null; f.favorite = !f.favorite; f.updatedAt = Date.now(); await db.put('files', f); return f; }

/* ---- projects (design documents) ---- */
export async function saveProject(project) {
  project.updatedAt = Date.now();
  project.createdAt = project.createdAt || project.updatedAt;
  await db.put('projects', project);
  return project;
}
export async function listProjects() {
  const all = await db.all('projects');
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}
export async function getProject(id) { return db.get('projects', id); }
export async function deleteProject(id) { return db.del('projects', id); }

/* ---- settings ---- */
export async function getSetting(key, fallback = null) {
  const r = await db.get('settings', key);
  return r ? r.value : fallback;
}
export async function setSetting(key, value) { return db.put('settings', { key, value }); }

/* ---- chats ---- */
export async function saveChat(chat) { chat.updatedAt = Date.now(); await db.put('chats', chat); return chat; }
export async function listChats(docKey) { const all = await db.all('chats'); return docKey ? all.filter(c => c.docKey === docKey) : all; }
export async function deleteChat(id) { return db.del('chats', id); }

export async function storageEstimate() {
  if (!navigator.storage?.estimate) return null;
  try { return await navigator.storage.estimate(); } catch { return null; }
}
