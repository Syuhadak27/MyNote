/* ============================================================
   cloud.js — Google Sign-In (Firebase Auth) + sinkronisasi
   Realtime Database. Kompatibel dengan struktur data Android.
   ============================================================ */

const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyByqm3h5oGDxc1Rt_IDxLygqL2rWROmt_k',
  authDomain: 'mynotes-30b82.firebaseapp.com',
  databaseURL: 'https://mynotes-30b82-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'mynotes-30b82',
  storageBucket: 'mynotes-30b82.firebasestorage.app',
  messagingSenderId: '869732787640',
  appId: '1:869732787640:web:37f6d64d2c1aee49715b4d'
};

const SYNC_PREFS_KEY = 'catatan:sync-prefs';
const PENDING_UID_KEY = 'catatan:pending-uid';
const TOMBSTONES_KEY = 'catatan:sync-tombstones';

let _fb = null; // { app, auth, db, api }
let _fbPromise = null;
let _initError = null;

function friendlyFirebaseError(err) {
  const msg = String(err?.message || err || '');
  const isFetchFail = /Failed to fetch|dynamically imported module|NetworkError|Load failed/i.test(msg);
  if (location.protocol === 'file:' && isFetchFail) {
    return new Error('Firebase tidak bisa dimuat dari file://. Jalankan aplikasi lewat server HTTP/HTTPS (mis. localhost), lalu coba lagi.');
  }
  if (!navigator.onLine || isFetchFail) {
    return new Error('Tidak bisa memuat Firebase. Periksa koneksi internet, lalu coba lagi.');
  }
  return err instanceof Error ? err : new Error(msg || 'Gagal memuat Firebase.');
}

async function loadFirebase() {
  if (_fb) return _fb;
  if (_fbPromise) return _fbPromise;
  if (!navigator.onLine) throw friendlyFirebaseError(new Error('offline'));

  _fbPromise = (async () => {
    try {
      const [appMod, authMod, dbMod] = await Promise.all([
        import('https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js'),
        import('https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js'),
        import('https://www.gstatic.com/firebasejs/10.12.5/firebase-database.js')
      ]);
      const app = appMod.getApps().length ? appMod.getApps()[0] : appMod.initializeApp(FIREBASE_CONFIG);
      const auth = authMod.getAuth(app);
      const db = dbMod.getDatabase(app);
      _fb = {
        app, auth, db,
        api: { ...authMod, ...dbMod }
      };
      _initError = null;
      return _fb;
    } catch (err) {
      _initError = friendlyFirebaseError(err);
      _fbPromise = null; // izinkan coba lagi
      throw _initError;
    }
  })();
  return _fbPromise;
}

function ensureFirebaseSync() {
  if (_fb) return _fb;
  if (_initError) throw _initError;
  throw new Error('Firebase belum siap. Coba lagi saat online.');
}

export function isConfigured() {
  return Boolean(FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.databaseURL);
}

export function getCurrentUser() {
  try { return ensureFirebaseSync().auth.currentUser; } catch (_) { return null; }
}

export async function onUserChanged(callback) {
  const { auth, api } = await loadFirebase();
  return api.onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle() {
  const { auth, api } = await loadFirebase();
  const provider = new api.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await api.signInWithPopup(auth, provider);
  return result.user;
}

export async function signOutCloud() {
  const { auth, api } = await loadFirebase();
  clearPendingUid();
  await api.signOut(auth);
}

/* ---------------- preferensi sync lokal ---------------- */

function readSyncPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(SYNC_PREFS_KEY) || '{}') || {};
    return { autoSync: raw.autoSync !== false };
  } catch (_) {
    return { autoSync: true };
  }
}

function writeSyncPrefs(prefs) {
  try { localStorage.setItem(SYNC_PREFS_KEY, JSON.stringify(prefs)); } catch (_) { /* noop */ }
}

export function getAutoSync() { return readSyncPrefs().autoSync; }
export function setAutoSync(value) {
  const prefs = readSyncPrefs();
  prefs.autoSync = Boolean(value);
  writeSyncPrefs(prefs);
}

export function getPendingUid() {
  try { return localStorage.getItem(PENDING_UID_KEY) || null; } catch (_) { return null; }
}
export function setPendingUid(uid) {
  try {
    if (uid) localStorage.setItem(PENDING_UID_KEY, uid);
    else localStorage.removeItem(PENDING_UID_KEY);
  } catch (_) { /* noop */ }
}
export function clearPendingUid() { setPendingUid(null); }

/* ---------------- tombstone (hapus permanen) ----------------
   Android memakai tombstone agar item yang dihapus permanen tidak
   ditarik kembali dari cloud. Di web disimpan di localStorage. */

export function getTombstones() {
  try {
    const list = JSON.parse(localStorage.getItem(TOMBSTONES_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch (_) { return []; }
}

function writeTombstones(list) {
  try { localStorage.setItem(TOMBSTONES_KEY, JSON.stringify((list || []).slice(-500))); } catch (_) { /* noop */ }
}

export function addTombstones(ids, kind = 'note') {
  const list = getTombstones();
  const now = Date.now();
  for (const id of ids || []) {
    if (!id) continue;
    if (!list.some(t => t.kind === kind && t.id === id)) list.push({ id, kind, deletedAt: now });
  }
  writeTombstones(list);
}

export function clearTombstones(list) {
  const keys = new Set((list || []).map(t => `${t.kind}|${t.id}`));
  writeTombstones(getTombstones().filter(t => !keys.has(`${t.kind}|${t.id}`)));
}

/* ---------------- util sinkronisasi ---------------- */

function encode(value) { return JSON.stringify(value); }
function decode(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  try { return JSON.parse(raw); } catch (_) { return null; }
}

/* Bandingkan objek tanpa peduli urutan kunci (format Android vs web). */
function stable(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + stable(value[k])).join(',') + '}';
}

function mergeById(local, remote, idOf, timeOf) {
  const map = new Map();
  for (const item of remote) {
    const id = idOf(item);
    if (id) map.set(id, item);
  }
  for (const item of local) {
    const id = idOf(item);
    if (!id) continue;
    const existing = map.get(id);
    // Remote menang pada timestamp sama agar dua perangkat konvergen.
    if (!existing || timeOf(item) > timeOf(existing)) map.set(id, item);
  }
  return Array.from(map.values());
}

function noteTime(n) { return Number(n?.updatedAt || n?.createdAt || 0); }
function catTime(c) { return Number(c?.updatedAt || c?.createdAt || 0); }
function revTime(r) { return Number(r?.createdAt || 0); }

function asObj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }

/** Baca settings web (array key-value) menjadi objek AppSettings yang kompatibel. */
export function settingsRowsToObject(rows, defaults = {}) {
  const map = {};
  for (const row of rows || []) {
    if (row && typeof row.key === 'string') map[row.key] = row.value;
  }
  const pick = (key, fallback) => map[key] !== undefined ? map[key] : fallback;
  return {
    theme: pick('theme', defaults.theme ?? 'system'),
    accent: pick('accent', defaults.accent ?? '#5b7cfa'),
    viewMode: pick('viewMode', defaults.viewMode ?? 'list'),
    sortBy: pick('sortBy', defaults.sortBy ?? 'updatedAt'),
    groupByDate: pick('groupByDate', defaults.groupByDate ?? true),
    fontSize: pick('fontSize', defaults.fontSize ?? 17),
    editorFont: pick('editorFont', defaults.editorFont ?? 'sans'),
    haptics: pick('haptics', defaults.haptics ?? true),
    confirmDelete: pick('confirmDelete', defaults.confirmDelete ?? true),
    swipeActions: pick('swipeActions', defaults.swipeActions ?? true),
    autoPurgeTrash: pick('autoPurgeTrash', defaults.autoPurgeTrash ?? true),
    moveChecked: pick('moveChecked', defaults.moveChecked ?? false),
    spellcheck: pick('spellcheck', defaults.spellcheck ?? true),
    enterCreatesBlock: pick('enterCreatesBlock', defaults.enterCreatesBlock ?? false),
    lastBackupAt: pick('lastBackupAt', defaults.lastBackupAt ?? 0),
    recentSearches: Array.isArray(map.recentSearches) ? map.recentSearches : (defaults.recentSearches ?? []),
    settingsUpdatedAt: Number(map.settingsUpdatedAt || defaults.settingsUpdatedAt || 0)
  };
}

/** Ubah objek AppSettings menjadi rows key-value untuk IndexedDB web. */
export function settingsObjectToRows(obj) {
  const o = asObj(obj) || {};
  const keys = [
    'theme', 'accent', 'viewMode', 'sortBy', 'groupByDate', 'fontSize', 'editorFont',
    'haptics', 'confirmDelete', 'swipeActions', 'autoPurgeTrash', 'moveChecked',
    'spellcheck', 'enterCreatesBlock', 'lastBackupAt', 'recentSearches', 'settingsUpdatedAt'
  ];
  return keys.filter((k) => o[k] !== undefined).map((k) => ({ key: k, value: o[k] }));
}

/** Normalisasi note untuk sync (field yang dikenal Android). */
function normalizeNoteForSync(n) {
  if (!n || typeof n !== 'object') return null;
  if (!n.id) return null;
  return {
    id: String(n.id),
    title: String(n.title || ''),
    content: String(n.content || ''),
    plainText: String(n.plainText || ''),
    categoryId: n.categoryId || null,
    tags: Array.isArray(n.tags) ? n.tags.slice(0, 30) : [],
    color: n.color || null,
    paper: n.paper || 'blank',
    font: n.font || null,
    isPinned: Boolean(n.isPinned),
    isFavorite: Boolean(n.isFavorite),
    isArchived: Boolean(n.isArchived),
    isDeleted: Boolean(n.isDeleted),
    isLocked: Boolean(n.isLocked),
    createdAt: Number(n.createdAt || 0),
    updatedAt: Number(n.updatedAt || 0),
    deletedAt: n.deletedAt == null ? null : Number(n.deletedAt),
    revAt: Number(n.revAt || 0),
    wordCount: Number(n.wordCount || 0)
  };
}

function normalizeCategoryForSync(c) {
  if (!c || typeof c !== 'object' || !c.id) return null;
  return {
    id: String(c.id),
    name: String(c.name || 'Folder'),
    color: String(c.color || '#5b7cfa'),
    icon: String(c.icon || 'folder'),
    createdAt: Number(c.createdAt || 0),
    updatedAt: Number(c.updatedAt || 0)
  };
}

function normalizeRevisionForSync(r) {
  if (!r || typeof r !== 'object' || !r.id || !r.noteId) return null;
  return {
    id: String(r.id),
    noteId: String(r.noteId),
    title: String(r.title || ''),
    content: String(r.content || ''),
    plainText: String(r.plainText || ''),
    wordCount: Number(r.wordCount || 0),
    createdAt: Number(r.createdAt || 0)
  };
}

function decodeChildren(snapshot, normalizer) {
  const out = new Map();
  if (!snapshot || !snapshot.exists()) return out;
  snapshot.forEach((child) => {
    const raw = child.val();
    const obj = typeof raw === 'string' ? decode(raw) : asObj(raw);
    const norm = normalizer(obj);
    if (norm) out.set(norm.id, norm);
  });
  return out;
}

/* ---------------- sync utama ---------------- */

export async function syncNow(localStore) {
  const { auth, db, api } = await loadFirebase();
  const user = auth.currentUser;
  if (!user) throw new Error('Belum masuk dengan Google');

  const uid = user.uid;
  const userRef = api.ref(db, `users/${uid}`);
  const snapshot = await api.get(userRef);

  /* Item yang dihapus permanen tidak boleh ditarik kembali dari cloud.
     Tombstone juga disimpan di cloud agar hapus permanen tersinkron
     antarperangkat (Android membaca node yang sama). */
  const localTombstones = Array.isArray(localStore.tombstones) ? localStore.tombstones : getTombstones();
  const remoteTombstones = [];
  snapshot.child('tombstones').forEach((child) => {
    const raw = child.val();
    const obj = typeof raw === 'string' ? decode(raw) : asObj(raw);
    if (obj && obj.id) remoteTombstones.push({ id: String(obj.id), kind: String(obj.kind || 'note'), deletedAt: Number(obj.deletedAt || 0) });
  });
  const seen = new Set();
  const tombstones = [...localTombstones, ...remoteTombstones].filter((t) => {
    const key = `${t.kind}|${t.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const dropped = (map, kind) => {
    for (const id of Array.from(map.keys())) {
      if (tombstones.some(t => t.kind === kind && t.id === id)) map.delete(id);
    }
    return map;
  };

  const noteTombstones = tombstones.filter(t => t.kind === 'note').map(t => t.id);
  const rawNotes = decodeChildren(snapshot.child('notes'), normalizeNoteForSync);
  const rawCategories = decodeChildren(snapshot.child('categories'), normalizeCategoryForSync);
  const rawRevisions = decodeChildren(snapshot.child('revisions'), normalizeRevisionForSync);
  const remoteNotes = dropped(new Map(rawNotes), 'note');
  const remoteCategories = dropped(new Map(rawCategories), 'category');
  const remoteRevisionsAll = dropped(new Map(rawRevisions), 'revision');
  const remoteRevisions = new Map(Array.from(remoteRevisionsAll).filter(([, r]) => !noteTombstones.includes(r.noteId)));
  const remoteSettingsRaw = snapshot.child('settings').val();
  const remoteSettings = decode(remoteSettingsRaw) || asObj(remoteSettingsRaw);

  const localNotes = (localStore.notes || []).map(normalizeNoteForSync).filter(n => n && !noteTombstones.includes(n.id));
  const localCategories = (localStore.categories || []).map(normalizeCategoryForSync).filter(Boolean);
  const localRevisions = (localStore.revisions || []).map(normalizeRevisionForSync).filter(r => r && !noteTombstones.includes(r.noteId));
  const localSettings = asObj(localStore.settings) || {};

  const deletedCategoryIds = tombstones.filter(t => t.kind === 'category').map(t => t.id);
  const mergedNotes = mergeById(localNotes, Array.from(remoteNotes.values()), (n) => n.id, noteTime)
    .map(n => deletedCategoryIds.includes(n.categoryId) ? { ...n, categoryId: null } : n);
  const mergedCategories = mergeById(localCategories, Array.from(remoteCategories.values()), (c) => c.id, catTime);
  const mergedRevisions = mergeById(localRevisions, Array.from(remoteRevisions.values()), (r) => r.id, revTime);

  let mergedSettings = localSettings;
  if (remoteSettings) {
    const rTime = Number(remoteSettings.settingsUpdatedAt || 0);
    const lTime = Number(localSettings.settingsUpdatedAt || 0);
    mergedSettings = rTime > lTime ? { ...localSettings, ...remoteSettings } : localSettings;
  }

  // Dorong hanya item yang berbeda dari cloud.
  const updates = {};
  for (const item of mergedNotes) {
    const prev = remoteNotes.get(item.id);
    if (!prev || stable(prev) !== stable(item)) updates[`notes/${item.id}`] = encode(item);
  }
  for (const item of mergedCategories) {
    const prev = remoteCategories.get(item.id);
    if (!prev || stable(prev) !== stable(item)) updates[`categories/${item.id}`] = encode(item);
  }
  for (const item of mergedRevisions) {
    const prev = remoteRevisions.get(item.id);
    if (!prev || stable(prev) !== stable(item)) updates[`revisions/${item.id}`] = encode(item);
  }
  const mergedSettingsEnc = encode(mergedSettings);
  if (!remoteSettingsRaw || stable(remoteSettings) !== stable(mergedSettings)) updates['settings'] = mergedSettingsEnc;

  // null = hapus key di Realtime Database.
  const rawByRoot = { notes: rawNotes, categories: rawCategories, revisions: rawRevisions };
  for (const t of tombstones) {
    const root = { note: 'notes', category: 'categories', revision: 'revisions' }[t.kind];
    // Hanya tulis null bila key memang ada (hindari tulis berulang).
    if (root && rawByRoot[root] && rawByRoot[root].has(t.id)) updates[`${root}/${t.id}`] = null;
    // Simpan tombstone di cloud sekali agar perangkat lain ikut menghapus.
    if (!remoteTombstones.some(r => r.kind === t.kind && r.id === t.id)) {
      updates[`tombstones/${t.id}`] = encode(t);
    }
  }
  // Revisi milik catatan yang dihapus permanen ikut dibersihkan.
  for (const [rid, rev] of remoteRevisionsAll) {
    if (noteTombstones.includes(rev.noteId)) updates[`revisions/${rid}`] = null;
  }

  if (Object.keys(updates).length) await api.update(userRef, updates);
  if (localTombstones.length) clearTombstones(localTombstones);

  return {
    notes: mergedNotes.filter(n => !tombstones.some(t => t.kind === 'note' && t.id === n.id)),
    categories: mergedCategories,
    revisions: mergedRevisions.filter(r => !noteTombstones.includes(r.noteId)),
    settings: mergedSettings
  };
}

export async function deleteRemoteData() {
  const { auth, db, api } = await loadFirebase();
  const user = auth.currentUser;
  if (!user) throw new Error('Belum masuk dengan Google');
  await api.remove(api.ref(db, `users/${user.uid}`));
}
