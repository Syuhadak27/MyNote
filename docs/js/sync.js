/* ============================================================
   sync.js — Google Sign-In + Firebase Realtime Database
   Port dari AuthManager.kt & SyncManager.kt.

   Data: /users/{uid}/{notes,categories,revisions}/{id} = JSON string
         /users/{uid}/settings = JSON string
   Konflik per-item: nilai dengan timestamp terbaru yang menang.
   Tombstone mencegah item yang dihapus permanen muncul kembali.

   >>> BACA web/SYNC_GOOGLE.md untuk langkah aktivasi <<<
   ============================================================ */
(function () {
  'use strict';
  const CN = (window.CN = window.CN || {});

  const CONFIG = {
    apiKey: 'AIzaSyByqm3h5oGDxc1Rt_IDxLygqL2rWROmt_k',
    authDomain: 'mynotes-30b82.firebaseapp.com',
    databaseURL: 'https://mynotes-30b82-default-rtdb.asia-southeast1.firebasedatabase.app',
    projectId: 'mynotes-30b82',
    storageBucket: 'mynotes-30b82.firebasestorage.app',
    messagingSenderId: '869732787640',
    appId: '1:869732787640:web:37f6d64d2c1aee49715b4d',
  };
  CN.FIREBASE_CONFIG = CONFIG;

  /* google-services.json dari Android tidak berisi Web App ID, tapi berisi
     apiKey, project_id, firebase_url, dan OAuth client. Kita baca otomatis
     kalau tersedia. Nilai appId milikmu di atas sengaja tidak ditimpa. */
  const GS_FILES = [
    'js/google-services.json',
    'js/google-services%20android.json',
    'js/google-services-android.json',
    'google-services.json',
  ];
  function fromGoogleServices(g) {
    const p = g.project_info || {};
    const client = (g.client || [])[0] || {};
    const out = {};
    if (client.api_key && client.api_key[0] && client.api_key[0].current_key) out.apiKey = client.api_key[0].current_key;
    if (p.project_id) { out.projectId = p.project_id; out.authDomain = p.project_id + '.firebaseapp.com'; }
    if (p.firebase_url) out.databaseURL = String(p.firebase_url).replace(/\/$/, '');
    if (p.storage_bucket) out.storageBucket = p.storage_bucket;
    if (p.project_number) out.messagingSenderId = p.project_number;
    return out;
  }
  async function loadGoogleServices() {
    for (const url of GS_FILES) {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) continue;
        const data = await res.json();
        const patch = data.project_info ? fromGoogleServices(data) : data;
        if (patch && patch.apiKey && patch.authDomain) { Object.assign(CONFIG, patch); return true; }
      } catch (_) { /* file:// atau file tidak ada — pakai nilai bawaan */ }
    }
    return false;
  }

  /* Realtime Database menyimpan tiap item sebagai JSON *string* (format Android).
     Perbandingan memakai kunci terurut agar beda urutan kunci tidak dianggap beda data. */
  function stable(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + stable(value[k])).join(',') + '}';
  }

  let app = null, auth = null, db = null, user = null, ready = false;
  let timer = null, busy = false;
  let onChange = null;

  function sdk() { return !!(window.firebase && firebase.apps); }
  function autoKey() { return CN.SYNC_PREFS + '.auto'; }

  const Sync = (CN.Sync = {
    configured() { return sdk() && !!CONFIG.apiKey && !!CONFIG.authDomain && !!CONFIG.databaseURL; },
    isAuto() { try { return localStorage.getItem(autoKey()) !== 'false'; } catch (_) { return true; } },
    setAuto(v) {
      try { localStorage.setItem(autoKey(), v ? 'true' : 'false'); } catch (_) {}
      if (v && user) Sync.schedule();
    },
    currentUid() { return user ? user.uid : null },
    currentUser() { return user },
    isBusy() { return busy },
    ready() { return ready },

    async init(cb) {
      onChange = cb || null;
      await loadGoogleServices();
      if (!sdk()) { ready = false; if (onChange) onChange(null, 'Firebase SDK belum termuat (periksa koneksi internet/CDN)'); return; }
      try {
        app = firebase.apps.length ? firebase.app() : firebase.initializeApp(CONFIG);
        auth = firebase.auth();
        db = firebase.database();
        ready = true;
        auth.onAuthStateChanged((u) => {
          user = u;
          if (onChange) onChange(u, null);
          if (u && Sync.isAuto()) setTimeout(() => { Sync.syncNow().catch(err => { if (onChange) onChange(u, 'Database: ' + err.message); }); }, 400);
        });
      } catch (e) {
        ready = false;
        if (onChange) onChange(null, e.message);
      }
    },

    async login() {
      if (!sdk()) throw new Error('Firebase SDK belum termuat. Periksa koneksi internet.');
      if (!ready) throw new Error('Firebase belum siap. Baca web/SYNC_GOOGLE.md.');
      const provider = new firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await auth.signInWithPopup(provider);
      return user;
    },

    async logout() {
      if (auth) await auth.signOut();
      user = null;
    },

    schedule() {
      /* busy: jangan jadwalkan ulang saat sync sedang berjalan (mencegah loop
         karena persist di dalam syncNow). */
      if (!user || !Sync.isAuto() || busy) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        Sync.syncNow().catch(err => {
          if (onChange) onChange(user, 'Database: ' + (err.message || 'Gagal sinkronisasi'));
        });
      }, 4000);
    },

    async deleteCloud() {
      if (!user) throw new Error('Belum masuk dengan Google');
      if (!db) throw new Error('Firebase belum siap');
      await db.ref('users').child(user.uid).remove();
    },

    async syncNow() {
      const uid = Sync.currentUid();
      if (!uid) throw new Error('Belum masuk dengan Google');
      if (!db) throw new Error('Firebase belum siap');
      if (busy) return;
      busy = true;
      try {
        const snap = await db.ref('users').child(uid).once('value');
        const local = CN.state.store;
        const localTombstones = local.tombstones || [];

        /* PENTING: Android menyimpan `JSON.stringify(item)` sebagai *string* di
           Realtime Database. Tanpa JSON.parse di sini, semua catatan cloud
           terlihat seperti string tanpa `.id`, sehingga tidak pernah di-merge
           dan web terlihat kosong padahal Android sudah punya data. */
        const childMap = (key) => {
          const node = snap.child(key);
          const out = {};
          if (node && typeof node.forEach === 'function') node.forEach(s => {
            const raw = s.val();
            if (typeof raw === 'string') {
              try { out[s.key] = JSON.parse(raw); } catch (_) { /* abaikan item rusak */ }
            } else if (raw && typeof raw === 'object') out[s.key] = raw;
          });
          return out;
        };
        /* Tombstone dari perangkat lain (disimpan di cloud) supaya hapus
           permanen ikut tersinkron. */
        const remoteTombstones = Object.values(childMap('tombstones'))
          .filter(t => t && t.id)
          .map(t => ({ id: String(t.id), kind: String(t.kind || 'note'), deletedAt: Number(t.deletedAt || 0) }));
        const seen = new Set();
        const tombstones = [...localTombstones, ...remoteTombstones].filter(t => {
          const key = `${t.kind}|${t.id}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        const noteTombstones = tombstones.filter(t => t.kind === 'note').map(t => t.id);
        const dropped = (obj, kind) => Object.fromEntries(Object.entries(obj || {}).filter(([id]) => !tombstones.some(t => t.kind === kind && t.id === id)));
        const rawNotes = childMap('notes');
        const rawCats = childMap('categories');
        const rawRevs = childMap('revisions');
        const remoteNotes = dropped(rawNotes, 'note');
        const remoteCats = dropped(rawCats, 'category');
        const remoteRevsAll = dropped(rawRevs, 'revision');
        const remoteRevs = Object.fromEntries(Object.entries(remoteRevsAll).filter(([, r]) => r && !noteTombstones.includes(r.noteId)));
        const remoteSettingsRaw = snap.child('settings').val();
        let remoteSettings = null;
        try {
          if (typeof remoteSettingsRaw === 'string') remoteSettings = JSON.parse(remoteSettingsRaw);
          else if (remoteSettingsRaw && typeof remoteSettingsRaw === 'object') remoteSettings = remoteSettingsRaw;
        } catch (_) {}

        const mergeById = (list, remote, timeOf) => {
          const map = new Map();
          list.forEach(x => map.set(x.id, x));
          Object.values(remote).forEach(item => {
            if (!item || !item.id) return;
            const prev = map.get(item.id);
            if (!prev || (item[timeOf] || 0) >= (prev[timeOf] || 0)) map.set(item.id, item);
          });
          return Array.from(map.values());
        };
        const localNotes = local.notes.filter(n => !noteTombstones.includes(n.id));
        const localCats = local.categories.filter(c => !tombstones.some(t => t.kind === 'category' && t.id === c.id));
        const localRevs = local.revisions.filter(r => !noteTombstones.includes(r.noteId) && !tombstones.some(t => t.kind === 'revision' && t.id === r.id));
        const deletedCategoryIds = tombstones.filter(t => t.kind === 'category').map(t => t.id);
        const notes = mergeById(localNotes, remoteNotes, 'updatedAt')
          .map(n => deletedCategoryIds.includes(n.categoryId) ? { ...n, categoryId: null } : n);
        const categories = mergeById(localCats, remoteCats, 'updatedAt');
        const revisions = mergeById(localRevs, remoteRevs, 'createdAt');
        const settings = !remoteSettings ? local.settings
          : (remoteSettings.settingsUpdatedAt || 0) > (local.settings.settingsUpdatedAt || 0) ? CN.normalizeStore({ settings: remoteSettings }).settings : local.settings;

        const merged = CN.normalizeStore({ notes, categories, revisions, settings, tombstones: localTombstones });
        const changed = stable(merged.notes) !== stable(local.notes)
          || stable(merged.categories) !== stable(local.categories)
          || stable(merged.revisions) !== stable(local.revisions)
          || stable(merged.settings) !== stable(local.settings);
        if (changed && CN.replaceStore) CN.replaceStore(merged);

        const updates = {};
        const compare = (arr, remote, key) => arr.forEach(item => {
          if (stable(remote[item.id]) !== stable(item)) updates[`${key}/${item.id}`] = JSON.stringify(item);
        });
        compare(notes, remoteNotes, 'notes');
        compare(categories, remoteCats, 'categories');
        compare(revisions, remoteRevs, 'revisions');
        if (!remoteSettingsRaw || stable(remoteSettings) !== stable(settings)) updates.settings = JSON.stringify(settings);
        const rawByRoot = { notes: rawNotes, categories: rawCats, revisions: rawRevs };
        tombstones.forEach(t => {
          const root = { note: 'notes', category: 'categories', revision: 'revisions' }[t.kind];
          // Hanya tulis null bila key memang ada (hindari tulis berulang).
          if (root && rawByRoot[root] && rawByRoot[root][t.id] !== undefined) updates[`${root}/${t.id}`] = null;
          // Simpan tombstone di cloud sekali agar perangkat lain ikut menghapus.
          if (!remoteTombstones.some(r => r.kind === t.kind && r.id === t.id)) updates[`tombstones/${t.id}`] = JSON.stringify(t);
        });
        Object.entries(remoteRevsAll).forEach(([rid, r]) => { if (r && noteTombstones.includes(r.noteId)) updates[`revisions/${rid}`] = null; });

        if (Object.keys(updates).length) await db.ref('users').child(uid).update(updates);
        if (localTombstones.length && CN.clearTombstones) CN.clearTombstones(localTombstones);
        if (CN.state && CN.state.sync) { CN.state.sync.lastAt = Date.now(); CN.state.sync.error = ''; }
        return Date.now();
      } finally { busy = false; }
    },
  });
})();
