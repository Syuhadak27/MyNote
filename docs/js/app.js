/* ============================================================
   app.js — state, router, modal, aksi, dan event wiring.
   Menggabungkan AppState.kt + MainScaffold.kt + Modals.kt.
   ============================================================ */
(function () {
  'use strict';
  const CN = (window.CN = window.CN || {});
  const E = CN.escapeHtml;

  const st = (CN.state = {
    store: CN.defaultStore(), scope: 'local', user: null,
    screen: { name: 'notes', id: null }, stack: [],
    modal: null, drawer: false, selection: new Set(), quick: 'all', limit: 60,
    searchQuery: '', searchFilters: { favorite: false, checklist: false, image: false, audio: false, archived: false },
    searchFolderId: null,
    sync: { busy: false, error: '', lastAt: 0 },
    editor: null, update: null, importing: null, pendingMerge: null,
    searchTimer: null, recentTimer: null,
  });

  const $app = () => document.getElementById('app');

  /* ---------------- penyimpanan ---------------- */
  CN.persist = function () {
    const ok = CN.saveStore(st.scope, st.store);
    /* Setiap perubahan (CRUD catatan, folder, sampah, pengaturan) dijadwalkan
       untuk sinkronisasi otomatis, bukan hanya simpanan dari editor. */
    try { if (ok && CN.Sync && CN.Sync.schedule) CN.Sync.schedule(); } catch (_) {}
    return ok;
  };
  CN.replaceStore = function (store) {
    st.store = CN.normalizeStore(store);
    CN.persist();
    render();
  };
  CN.clearTombstones = function (list) {
    const ids = new Set(list.map(t => t.id + '|' + t.kind));
    st.store.tombstones = st.store.tombstones.filter(t => !ids.has(t.id + '|' + t.kind));
    CN.persist();
  };

  /* ---------------- navigasi ---------------- */
  function leaveEditor() {
    if (!st.editor) return;
    const e = st.editor;
    CN.Editor.flush();
    const note = st.store.notes.find(n => n.id === e.note.id);
    const empty = note && !note.title.trim() && !note.plainText.trim() && !CN.hasImage(note.content) && !CN.hasAudio(note.content) && !CN.hasTable(note.content);
    if (empty) {
      st.store.notes = st.store.notes.filter(n => n.id !== note.id);
      st.store.revisions = st.store.revisions.filter(r => r.noteId !== note.id);
      st.store.tombstones.push({ id: note.id, kind: 'note', deletedAt: Date.now() });
      CN.persist();
      CN.toast('Catatan kosong tidak disimpan.');
    }
    st.editor = null;
  }
  /* Riwayat browser: setiap layar baru yang dibuka menambah satu entri,
     sehingga tombol back browser/gesture kembali ke layar sebelumnya
     (bukan menutup web). */
  let histDepth = 0;
  function pushHistory() {
    histDepth++;
    try { history.pushState({ catatanDepth: histDepth }, ''); } catch (_) {}
  }
  function backAction() {
    if (st.modal) { closeModal(); return true; }
    if (st.drawer) { st.drawer = false; render(); return true; }
    if (st.selection.size) { st.selection.clear(); render(); return true; }
    if (st.stack.length) { pop(); return true; }
    return false;
  }
  function initHistory() {
    try { history.replaceState({ catatanDepth: histDepth }, ''); } catch (_) {}
    window.addEventListener('popstate', (ev) => {
      const d = (ev.state && ev.state.catatanDepth) || 0;
      if (d > histDepth) { histDepth = d; return; } /* tombol maju */
      histDepth = d;
      if (backAction()) pushHistory();
    });
  }

  function nav(view, id, replace) {
    leaveEditor();
    if (!replace && st.screen.name !== 'editor') { st.stack.push({ ...st.screen }); pushHistory(); }
    st.screen = { name: view, id: id || null };
    st.selection.clear(); st.drawer = false; st.quick = 'all'; st.limit = 60;
    if (view !== 'search') { st.searchQuery = ''; st.searchFolderId = null; }
    render();
  }
  function pop() {
    leaveEditor();
    if (st.stack.length) st.screen = st.stack.pop();
    else st.screen = { name: 'notes', id: null };
    st.selection.clear(); st.drawer = false; st.modal = null; st.limit = 60;
    render();
  }
  function openNote(id, preview) {
    const note = st.store.notes.find(n => n.id === id);
    if (!note) return;
    st.stack.push({ ...st.screen });
    pushHistory();
    st.selection.clear(); st.drawer = false; st.modal = null;
    if (preview || note.isDeleted) { st.screen = { name: 'preview', id }; }
    else { CN.Editor.open(note); st.screen = { name: 'editor', id }; }
    render();
  }
  function createNote() {
    leaveEditor();
    const note = CN.newNote({ title: '', content: '', categoryId: st.screen.name === 'folder' ? st.screen.id : null, font: st.store.settings.editorFont });
    st.store.notes.push(note); CN.persist();
    st.stack.push({ ...st.screen });
    pushHistory();
    st.screen = { name: 'editor', id: note.id };
    CN.Editor.open(note);
    st.modal = null; st.drawer = false; st.selection.clear();
    render();
    setTimeout(() => { const el = document.querySelector('[data-role="editor-title"]'); if (el) el.focus(); }, 60);
  }

  /* ---------------- render ---------------- */
  function screenKey() {
    return `${st.screen.name}|${st.screen.id || ''}|${st.editor ? st.editor.note.id : ''}`;
  }
  function render() {
    if (!st.store.settings) st.store.settings = CN.defaultSettings();
    CN.applyTheme(st.store.settings);

    /* Jaga posisi scroll: render ulang (mis. mengubah pengaturan) tidak boleh
       melompat ke atas halaman. Reset hanya saat pindah layar/catatan. */
    const sameScreen = st._screenKey === screenKey();
    const oldContent = document.getElementById('content');
    const oldEditorScroll = document.querySelector('[data-role="editor-scroll"]');
    const oldModalScroll = document.querySelector('#modal-root .overflow-y-auto');
    const oldSideScroll = document.querySelector('.side-scroll');
    const keepContentTop = sameScreen && oldContent ? oldContent.scrollTop : 0;
    const keepEditorTop = sameScreen && oldEditorScroll ? oldEditorScroll.scrollTop : 0;
    const keepModalTop = sameScreen && oldModalScroll ? oldModalScroll.scrollTop : 0;
    const keepSideTop = oldSideScroll ? oldSideScroll.scrollTop : 0;

    const name = st.screen.name;
    let view;
    if (name === 'editor') view = CN.Editor.render(st);
    else if (name === 'preview') view = CN.previewScreen(st);
    else if (name === 'folders') view = CN.foldersScreen(st);
    else if (name === 'settings') view = CN.settingsScreen(st);
    else if (name === 'search') view = CN.searchScreen(st);
    else view = CN.collectionScreen(st);

    const isEditor = name === 'editor';
    const showTabbar = !isEditor && name !== 'preview';
    const showFab = !isEditor && name !== 'preview' && name !== 'search' && !st.selection.size && ['notes', 'favorites', 'folder', 'tag'].includes(name);
    const updateBanner = st.update && st.update.available ? `<div style="flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--border);background:var(--accentSofter)">
      <span style="color:var(--accent)">${CN.icon('bell', 16)}</span>
      <div style="flex:1;min-width:0"><div class="text-[12px] font-bold text-txt">Pembaruan tersedia</div><div class="text-[10.5px] text-text2 truncate">Versi baru Catatan sudah siap.</div></div>
      <button type="button" data-action="update-open" class="text-[12px] font-bold" style="color:var(--accent)">Perbarui</button>
      <button type="button" data-action="update-dismiss" class="icon-btn w-6 h-6 text-text2">${CN.icon('close', 14)}</button>
    </div>` : '';

    let main;
    if (isEditor) {
      main = `${view.appbar}${view.body}${view.bottom}`;
    } else {
      main = `${view.appbar}${updateBanner}<main class="content" id="content"><div class="content-inner">${view.body}</div></main>`;
      if (showTabbar) main += CN.tabbar();
      if (showFab) main += `<button type="button" class="fab" data-action="new-note" aria-label="Catatan baru" title="Catatan baru">${CN.icon('plus', 26)}</button>`;
      if (view.bottom) main += view.bottom;
    }

    $app().innerHTML = `<div class="app-shell${st.drawer ? ' drawer-open' : ''}" id="app-shell">
      <div class="drawer-scrim" data-action="close-drawer" aria-hidden="true"></div>
      ${CN.sidebar()}
      <div class="main-area">${main}</div>
    </div>`;
    const newContent = document.getElementById('content');
    if (newContent && keepContentTop) {
      newContent.scrollTop = keepContentTop;
      /* Cadangan: sebagian browser menyesuaikan scroll setelah layout (scroll anchoring). */
      requestAnimationFrame(() => {
        const c = document.getElementById('content');
        if (c && Math.abs(c.scrollTop - keepContentTop) > 1) c.scrollTop = keepContentTop;
      });
    }
    const newEditorScroll = document.querySelector('[data-role="editor-scroll"]');
    if (newEditorScroll && keepEditorTop) newEditorScroll.scrollTop = keepEditorTop;
    const newSideScroll = document.querySelector('.side-scroll');
    if (newSideScroll && keepSideTop) newSideScroll.scrollTop = keepSideTop;
    st._screenKey = screenKey();

    const modalRoot = document.getElementById('modal-root');
    if (modalRoot) modalRoot.innerHTML = st.modal ? modalHtml(st.modal) : '';
    const newModalScroll = document.querySelector('#modal-root .overflow-y-auto');
    if (newModalScroll && keepModalTop) newModalScroll.scrollTop = keepModalTop;
    if (isEditor && st.modal && st.modal.type === 'drawing') CN.Editor.mountDrawing();
    attachSwipes();
  }
  CN.render = render;

  /* ---------------- modal ---------------- */
  function sheet(title, body, footer, subtitle) { return CN.sheet({ title, subtitle, body, footer }); }
  function modalHtml(m) {
    switch (m.type) {
      case 'confirm':
        return sheet(m.title, `<p class="text-[13.5px] text-text2 leading-relaxed">${E(m.message || '')}</p>`,
          `${CN.btn('Batal', 'close-modal')}${CN.btn(m.confirmText || 'Hapus', 'confirm-yes', m.danger ? 'danger' : 'primary')}`);
      case 'pageMenu': {
        const view = st.screen.name;
        const items = [];
        if (view === 'settings') items.push(['backup-export', 'Ekspor backup', 'download'], ['backup-import', 'Impor backup', 'upload'], ['about', 'Tentang aplikasi', 'info']);
        else if (view === 'folders') items.push(['new-folder', 'Folder baru', 'folder'], ['new-note', 'Catatan baru', 'note'], ['sort-sheet', 'Urutkan & tampilan', 'sort'], ['backup-export', 'Ekspor backup', 'download']);
        else {
          items.push(['select-mode', 'Pilih catatan', 'checkCircle'], ['sort-sheet', 'Urutkan & tampilan', 'sort'], ['toggle-grid', st.store.settings.viewMode === 'grid' ? 'Ubah tampilan daftar' : 'Ubah tampilan grid', st.store.settings.viewMode === 'grid' ? 'rows' : 'grid'], ['new-note', 'Catatan baru', 'note'], ['new-folder', 'Folder baru', 'folder'], ['backup-export', 'Ekspor backup', 'download'], ['print-note', 'Cetak / simpan PDF', 'printer']);
          if (view === 'trash') items.push(['empty-trash', 'Kosongkan sampah', 'trash']);
        }
        return sheet('Opsi halaman', menuList(items), '');
      }
      case 'noteMenu': {
        const n = st.store.notes.find(x => x.id === m.id);
        if (!n) return '';
        const fromEditor = st.screen.name === 'editor';
        const items = [];
        if (n.isDeleted) items.push(['restore-one', 'Pulihkan catatan', 'history'], ['copy-note', 'Salin teks', 'copy'], ['delete-forever-one', 'Hapus permanen', 'trash']);
        else {
          if (!fromEditor) items.push(['open-note', 'Buka catatan', 'note']);
          items.push([n.isPinned ? 'unpin-one' : 'pin-one', n.isPinned ? 'Lepas sematan' : 'Sematkan di atas', 'pin']);
          items.push([n.isFavorite ? 'unfav-one' : 'fav-one', n.isFavorite ? 'Hapus dari favorit' : 'Tambahkan ke favorit', 'star']);
          items.push([n.isArchived ? 'unarchive-one' : 'archive-one', n.isArchived ? 'Keluarkan dari arsip' : 'Arsipkan', 'archive']);
          items.push([n.isLocked ? 'unlock-one' : 'lock-one', n.isLocked ? 'Buka kunci catatan' : 'Kunci catatan', 'lock']);
          items.push(['move-one', 'Pindahkan ke folder', 'folder'], ['style-one', 'Ganti tampilan', 'palette'], ['versions-one', 'Riwayat versi', 'history'], ['duplicate-one', 'Buat salinan', 'copy'], ['copy-note', 'Salin teks', 'copy'], ['share-note', 'Bagikan', 'share'], ['export-note-md', 'Ekspor Markdown', 'download'], ['info-one', 'Info catatan', 'info'], ['trash-one', 'Pindahkan ke sampah', 'trash']);
        }
        return sheet('Opsi catatan', `<p class="text-[12px] text-text3 mb-2 truncate">${E(n.title || 'Tanpa judul')}</p>${menuList(items)}`, '');
      }
      case 'folderMenu': {
        const c = st.store.categories.find(x => x.id === m.id);
        if (!c) return '';
        const n = (CN.folderCounts(st.store.notes).get(c.id) || 0);
        return sheet('Opsi folder', menuList([
          ['folder-new-note', 'Catatan baru di folder ini', 'note'],
          ['folder-edit', 'Ubah nama & tampilan', 'edit'],
          ['folder-copy', 'Salin nama folder', 'copy'],
          ['folder-delete', 'Hapus folder', 'trash'],
        ]) + `<p class="text-[11.5px] text-text3 px-1 pt-2">${n ? `${n} catatan tidak ikut terhapus` : 'Folder kosong'}</p>`, '');
      }
      case 'sortSheet': {
        const s = st.store.settings;
        return sheet('Urutkan & tampilan',
          `<div class="space-y-1">${CN.SORT_OPTIONS.map(o => `<button type="button" data-action="set-sort" data-value="${o.value}" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-rsm text-left ${s.sortBy === o.value ? 'bg-accentSofter' : 'hover:bg-surface2'}">
            <span class="w-4 h-4 rounded-full border-2 ${s.sortBy === o.value ? 'border-accent bg-accent text-white' : 'border-lineStrong text-transparent'} flex items-center justify-center">${CN.icon('check', 10)}</span>
            <span class="flex-1"><span class="block text-[13.5px] font-semibold text-txt">${E(o.label)}</span><span class="block text-[11.5px] text-text2">${E(o.sub)}</span></span></button>`).join('')}</div>
          <div class="mt-4">${CN.segmented({ value: s.viewMode, action: 'set-view', options: [{ value: 'list', label: 'Daftar' }, { value: 'grid', label: 'Grid' }] })}</div>
          <div class="mt-2">${CN.switchRow({ label: 'Kelompokkan per tanggal', sub: 'Hari ini, kemarin, dan seterusnya', on: s.groupByDate, action: 'toggle-setting', key: 'groupByDate' })}</div>`,
          `${CN.btn('Batal', 'close-modal')}${CN.btn('Terapkan', 'close-modal', 'primary')}`);
      }
      case 'noteStyle': {
        const n = st.store.notes.find(x => x.id === m.id) || (st.editor && st.editor.note);
        if (!n) return '';
        const v = m.values || {};
        const color = v.color !== undefined ? v.color : n.color;
        const paper = v.paper || n.paper || 'blank';
        const font = v.font || n.font || st.store.settings.editorFont;
        return sheet('Tampilan catatan', `<div class="rounded-rlg p-4 mb-4 text-center ${paper === 'lines' ? 'paper-lines' : paper === 'grid' ? 'paper-grid' : paper === 'dots' ? 'paper-dots' : ''}" style="background:${color ? CN.hexToRgba(color, .16) : 'var(--surface2)'}">
            <div class="text-[15px] font-bold text-txt">Pratinjau</div><div class="text-[12px] text-text2 mt-1">Contoh tampilan catatan</div></div>
          <div class="text-[12.5px] font-semibold text-text2 mb-2">Warna kertas</div>
          <div class="flex flex-wrap gap-2">${CN.colorDots(CN.PAPER_COLORS, color, 'style-color', 30)}
            <button type="button" data-action="style-color" data-value="" class="press w-[30px] h-[30px] rounded-full border border-line flex items-center justify-center text-text2" title="Tanpa warna">${CN.icon('x', 14)}</button></div>
          <div class="text-[12.5px] font-semibold text-text2 mt-5 mb-2">Jenis kertas</div>
          ${CN.segmented({ value: paper, action: 'style-paper', options: [{ value: 'blank', label: 'Polos' }, { value: 'lines', label: 'Garis' }, { value: 'grid', label: 'Kotak' }, { value: 'dots', label: 'Titik' }] })}
          <div class="text-[12.5px] font-semibold text-text2 mt-5 mb-2">Huruf</div>
          ${CN.segmented({ value: font, action: 'style-font', options: [{ value: 'sans', label: 'Sans' }, { value: 'serif', label: 'Serif' }, { value: 'mono', label: 'Mono' }] })}`,
          `${CN.btn('Batal', 'close-modal')}${CN.btn('Terapkan', 'style-apply', 'primary')}`);
      }
      case 'moveToFolder':
        return sheet(m.title || 'Pindahkan ke folder', `<div class="space-y-1">
          <button type="button" data-action="move-to" data-value="" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-rsm hover:bg-surface2 text-[13.5px] text-txt">${CN.icon('note', 18)} Tanpa folder</button>
          ${st.store.categories.map(c => `<button type="button" data-action="move-to" data-value="${c.id}" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-rsm hover:bg-surface2 text-[13.5px] text-txt"><span class="w-3 h-3 rounded-full" style="background:${c.color}"></span>${E(c.name)}<span class="ml-auto text-[11px] text-text3">${CN.folderCounts(st.store.notes).get(c.id) || 0}</span></button>`).join('')}
        </div>`, '');
      case 'folderForm': {
        const c = m.id ? st.store.categories.find(x => x.id === m.id) : null;
        const v = m.values || {};
        const name = v.name !== undefined ? v.name : (c ? c.name : '');
        const color = v.color !== undefined ? v.color : (c ? c.color : CN.FOLDER_COLORS[0]);
        const icon = v.icon !== undefined ? v.icon : (c ? c.icon : 'folder');
        return sheet(c ? 'Ubah folder' : 'Folder baru',
          `<div class="rounded-rlg p-4 flex items-center gap-3 mb-4" style="background:${CN.hexToRgba(color, .14)};color:${color}">
            <span class="w-12 h-12 rounded-rlg flex items-center justify-center bg-surface/60">${CN.icon(icon, 24)}</span>
            <div><div class="text-[14px] font-bold">${E(name || 'Nama folder')}</div><div class="text-[11px] opacity-70">Pratinjau folder</div></div></div>
          <label class="text-[12px] font-semibold text-text2">Nama folder</label>
          <input data-field="name" value="${E(name)}" maxlength="60" placeholder="Contoh: Kuliah, Ide, Pekerjaan" class="w-full mt-1.5 rounded-rsm border border-line bg-surface2 px-3 py-2.5 text-[13.5px] text-txt outline-none focus:border-accent" />
          <div class="text-[12px] font-semibold text-text2 mt-4 mb-2">Warna</div>${CN.colorDots(CN.FOLDER_COLORS, color, 'folder-color', 30)}
          <div class="text-[12px] font-semibold text-text2 mt-4 mb-2">Ikon</div>
          <div class="flex flex-wrap gap-2">${CN.FOLDER_ICONS.map(ic => `<button type="button" data-action="folder-icon" data-value="${ic}" class="press w-9 h-9 rounded-rsm flex items-center justify-center ${icon === ic ? 'bg-accent text-[color:var(--accentFg)]' : 'bg-surface2 text-text2'}">${CN.icon(ic, 18)}</button>`).join('')}</div>`,
          `${CN.btn('Batal', 'close-modal')}${CN.btn(c ? 'Simpan perubahan' : 'Buat folder', 'folder-save', 'primary')}`);
      }
      case 'noteInfo': {
        const n = st.store.notes.find(x => x.id === m.id);
        if (!n) return '';
        const folder = st.store.categories.find(c => c.id === n.categoryId);
        const check = CN.countChecklist(n.content);
        const rows = [['Dibuat', CN.fmtDateTime(n.createdAt)], ['Diperbarui', CN.fmtDateTime(n.updatedAt)], ['Folder', folder ? folder.name : 'Tanpa folder'], ['Tag', CN.noteTags(n).map(t => '#' + t).join(' ') || '—'], ['Jumlah kata', `${n.wordCount} kata`], ['Karakter', `${n.plainText.length} karakter`], ['Media', `${(n.content.match(/<img/g) || []).length} gambar · ${(n.content.match(/<audio/g) || []).length} rekaman`], ['ID catatan', n.id]];
        return sheet('Info catatan', `<div class="card divide-y divide-[color:var(--border)]">${rows.map(r => `<div class="flex gap-3 px-3.5 py-2.5"><span class="w-28 shrink-0 text-[12px] text-text3">${E(r[0])}</span><span class="flex-1 text-[12.5px] text-txt break-all">${E(String(r[1]))}</span></div>`).join('')}</div>`, '');
      }
      case 'versions': {
        const n = st.store.notes.find(x => x.id === m.id);
        if (!n) return '';
        const list = st.store.revisions.filter(r => r.noteId === n.id).sort((a, b) => b.createdAt - a.createdAt);
        return sheet('Riwayat versi', `<div class="card p-3.5 mb-3 flex items-center gap-3"><span class="w-9 h-9 rounded-rsm flex items-center justify-center" style="background:var(--accentSofter);color:var(--accent)">${CN.icon('checkCircle', 18)}</span><div class="flex-1"><div class="text-[13px] font-bold text-txt">Versi saat ini</div><div class="text-[11px] text-text3">${E(CN.fmtDateTime(n.updatedAt))}</div></div><span class="chip bg-surface2 text-text2">Aktif</span></div>
          ${list.length ? `<div class="space-y-2">${list.map(r => `<div class="card p-3 flex items-center gap-3"><div class="flex-1 min-w-0"><div class="text-[13px] font-semibold text-txt truncate">${E(r.title || 'Tanpa judul')}</div><div class="text-[11px] text-text3">${E(CN.fmtDateTime(r.createdAt))} · ${r.wordCount} kata</div></div><button type="button" data-action="version-view" data-id="${r.id}" class="text-[12px] font-bold text-accent">Lihat</button><button type="button" data-action="version-restore" data-id="${r.id}" class="text-[12px] font-bold text-accent">Pulihkan</button></div>`).join('')}</div>` : CN.emptyState({ icon: 'history', title: 'Belum ada versi lama.', text: 'Versi otomatis dibuat saat kamu mengedit.' })}`, '');
      }
      case 'versionPreview': {
        const r = st.store.revisions.find(x => x.id === m.id);
        if (!r) return '';
        return sheet('Pratinjau versi', `<h3 class="text-[20px] font-bold text-txt">${E(r.title || 'Tanpa judul')}</h3><div class="text-[11px] text-text3 mt-1">${E(CN.fmtDateTime(r.createdAt))}</div><div class="prose-note text-[14px] mt-4">${CN.cleanHtml(r.content)}</div>`, `${CN.btn('Batal', 'close-modal')}${CN.btn('Pulihkan versi ini', 'version-restore', 'primary', `data-id="${r.id}"`)}`);
      }
      case 'searchTips':
        return sheet('Tips pencarian', `<div class="space-y-2">${CN.SEARCH_TIPS.map(t => `<div class="card p-3"><code class="text-[12px] font-bold text-accent">${E(t.code)}</code><div class="text-[11.5px] text-text2 mt-1">${E(t.text)}</div></div>`).join('')}</div>`, '');
      case 'searchFolder':
        return sheet('Cari di folder', 'Pilih folder untuk mempersimpit hasil', `<div class="space-y-1"><button type="button" data-action="search-set-folder" data-value="" class="w-full text-left px-3 py-2 rounded-rsm hover:bg-surface2 text-[13px] text-txt">Semua folder</button>${st.store.categories.map(c => `<button type="button" data-action="search-set-folder" data-value="${c.id}" class="w-full flex items-center gap-2 text-left px-3 py-2 rounded-rsm hover:bg-surface2 text-[13px] text-txt"><span class="w-2.5 h-2.5 rounded-full" style="background:${c.color}"></span>${E(c.name)}</button>`).join('')}</div>`, 'Semua folder');
      case 'about':
        return sheet('Tentang Catatan', `<div class="flex flex-col items-center text-center py-4">
          <div class="w-16 h-16 rounded-[20px] flex items-center justify-center text-white shadow-card" style="background:linear-gradient(135deg,#5b8cff,#6d5dfc)">${CN.icon('note', 30)}</div>
          <h3 class="text-[16px] font-extrabold text-txt mt-3">Catatan</h3><div class="text-[11px] text-text3">Versi 1.0.7</div>
          <p class="text-[12.5px] text-text2 mt-4 leading-relaxed max-w-[330px]">Catatan adalah aplikasi menulis pribadi yang cepat, tenang, dan sepenuhnya offline.</p>
          <div class="grid grid-cols-2 gap-2 w-full mt-5">${[['Lokal', 'database'], ['Offline', 'cloudOff'], ['Bisa diekspor', 'download'], ['Personal', 'user']].map(x => `<div class="card p-3 flex flex-col items-center gap-1.5"><span class="text-accent">${CN.icon(x[1], 20)}</span><span class="text-[11.5px] font-semibold text-txt">${x[0]}</span></div>`).join('')}</div>
        </div>`, '');
      case 'importMode': {
        const imp = st.importing || { counts: {} };
        const c = imp.counts || {};
        return sheet('Impor backup', `<div class="grid grid-cols-4 gap-2">${[['catatan', c.notes || 0], ['favorit', st.store.notes.filter(n => n.isFavorite).length], ['folder', c.categories || 0], ['versi', c.revisions || 0]].map(x => `<div class="card p-2.5 text-center"><div class="text-[17px] font-extrabold text-accent">${x[1]}</div><div class="text-[10px] text-text3">${x[0]}</div></div>`).join('')}</div>
          <div class="rounded-rsm p-3 mt-4 text-[12px] leading-relaxed" style="background:var(--dangerSoft);color:var(--danger)">Data saat ini akan diganti sepenuhnya jika memilih "Ganti semua". Pastikan kamu sudah membuat backup.</div>
          <p class="text-[11px] text-text3 mt-3">File backup berisi ${(imp.store ? imp.store.notes.length : 0)} catatan, ${(imp.store ? imp.store.notes.filter(n => n.isArchived).length : 0)} diarsipkan, dan ${(imp.store ? imp.store.notes.filter(n => n.isDeleted).length : 0)} di sampah.</p>`,
          `${CN.btn('Gabungkan', 'import-merge', 'primary')}${CN.btn('Ganti semua', 'import-replace', 'danger')}`);
      }
      case 'loginMerge':
        return sheet('Gabungkan catatan lokal?', 'Akun Google sudah terhubung. Pilih apakah catatan lokal di perangkat ini ingin digabungkan dengan data cloud, atau mulai dari cloud saja. Data lokal tetap tersimpan untuk logout.',
          `${CN.btn('Mulai dari cloud', 'merge-cloud-only')}${CN.btn('Gabungkan', 'merge-local', 'primary')}`);
      case 'updateInfo': {
        const u = st.update || {};
        return sheet('Pembaruan tersedia', `<div class="space-y-2"><div class="card p-3"><div class="text-[11px] text-text3">Tanggal rilis</div><div class="text-[13px] font-semibold text-txt">${E(u.date || '—')}</div></div><div class="card p-3"><div class="text-[11px] text-text3">Catatan rilis</div><div class="text-[12.5px] text-text2 whitespace-pre-wrap">${E(u.notes || '—')}</div></div><div class="card p-3"><div class="text-[11px] text-text3">Berkas</div><div class="text-[12.5px] text-txt">${E(u.asset || '—')}</div></div></div>`,
          `${CN.btn('Nanti', 'close-modal')}${CN.btn('Perbarui', 'update-open', 'primary')}`);
      }
      case 'tags':
        return sheet('Tambah tag', `<label class="text-[12px] font-semibold text-text2">Tag (pisahkan dengan koma)</label>
          <input data-field="tags" value="${E((st.editor ? st.editor.tags : []).join(', '))}" placeholder="ide, kerja, kuliah" class="w-full mt-1.5 rounded-rsm border border-line bg-surface2 px-3 py-2.5 text-[13.5px] text-txt outline-none focus:border-accent" />
          <p class="text-[11px] text-text3 mt-2">Huruf kecil, angka, tanda hubung, dan garis bawah. Maksimal 30 karakter per tag.</p>`,
          `${CN.btn('Batal', 'close-modal')}${CN.btn('Simpan', 'tags-save', 'primary')}`);
      case 'link':
        return sheet('Tambah tautan', `<label class="text-[12px] font-semibold text-text2">URL</label>
          <input data-field="url" value="https://" class="w-full mt-1.5 rounded-rsm border border-line bg-surface2 px-3 py-2.5 text-[13.5px] text-txt outline-none focus:border-accent" />
          <label class="text-[12px] font-semibold text-text2 mt-4 block">Teks tampilan (opsional)</label>
          <input data-field="label" class="w-full mt-1.5 rounded-rsm border border-line bg-surface2 px-3 py-2.5 text-[13.5px] text-txt outline-none focus:border-accent" />`,
          `${CN.btn('Batal', 'close-modal')}${CN.btn('Sisipkan', 'link-apply', 'primary')}`);
      case 'color':
        return sheet('Warna teks', `<div class="flex flex-wrap gap-3">${['#111827', '#ef4444', '#f97316', '#eab308', '#22c55e', '#0ea5e9', '#6366f1', '#ec4899', '#5b7cfa', '#8b5cf6'].map(c => `<button type="button" data-action="color-apply" data-value="${c}" class="press rounded-full w-9 h-9" style="background:${c};box-shadow:inset 0 0 0 1px rgba(0,0,0,.15)"></button>`).join('')}</div>`, '');
      case 'moreTools':
        return sheet('Alat lain', menuList([
          ['insert-image', 'Gambar', 'image'], ['insert-drawing', 'Gambar tangan', 'pen'], ['insert-audio', 'Rekaman audio', 'mic'],
          ['insert-table', 'Tabel', 'table'], ['insert-quote', 'Kutipan', 'quote'], ['insert-code', 'Monospace', 'code'], ['insert-divider', 'Garis', 'minus'],
          ['align-left', 'Rata kiri', 'alignLeft'], ['align-center', 'Rata tengah', 'alignCenter'], ['align-right', 'Rata kanan', 'alignRight'],
          ['format-clear', 'Hapus format', 'eraser'], ['remove-active', 'Hapus blok', 'trash'],
        ]), '');
      case 'stylePicker':
        return sheet('Gaya paragraf', menuList([
          ['style-paragraph', 'Teks Biasa', 'type'], ['style-h1', 'Judul', 'type'], ['style-h2', 'Subjudul', 'type'],
          ['style-h3', 'Heading', 'type'], ['style-quote', 'Kutipan', 'quote'], ['style-code', 'Monospace', 'code'],
        ]), '');
      case 'table':
        return sheet('Sisipkan tabel', `<div class="grid grid-cols-2 gap-3">
          <div><label class="text-[12px] font-semibold text-text2">Baris (1–12)</label><input data-field="rows" type="number" min="1" max="12" value="3" class="w-full mt-1.5 rounded-rsm border border-line bg-surface2 px-3 py-2.5 text-[13.5px] text-txt outline-none focus:border-accent"></div>
          <div><label class="text-[12px] font-semibold text-text2">Kolom (1–8)</label><input data-field="cols" type="number" min="1" max="8" value="3" class="w-full mt-1.5 rounded-rsm border border-line bg-surface2 px-3 py-2.5 text-[13.5px] text-txt outline-none focus:border-accent"></div>
        </div><div class="mt-3">${CN.switchRow({ label: 'Baris pertama sebagai judul', on: true, action: 'noop', key: 'tableHeader' })}</div>`,
          `${CN.btn('Batal', 'close-modal')}${CN.btn('Sisipkan', 'table-create', 'primary')}`);
      case 'imageOptions': {
        const b = st.editor && st.editor.blocks.find(x => x.id === m.id);
        if (!b) return '';
        return sheet('Opsi gambar', `<img src="${E(CN.mediaSrc(b.src))}" class="max-h-40 rounded-rsm mx-auto mb-4">
          <label class="text-[12px] font-semibold text-text2">Lebar: <span data-role="width-label">${b.widthPct}%</span></label>
          <input type="range" min="25" max="100" value="${b.widthPct}" data-field="width" class="w-full mt-1" />
          <label class="text-[12px] font-semibold text-text2 mt-4 block">Deskripsi gambar</label>
          <input data-field="alt" value="${E(b.alt)}" class="w-full mt-1.5 rounded-rsm border border-line bg-surface2 px-3 py-2.5 text-[13.5px] text-txt outline-none focus:border-accent" />`,
          `${CN.btn('Hapus', 'image-delete', 'danger')}${CN.btn('Batal', 'close-modal')}${CN.btn('Simpan', 'image-save', 'primary', `data-id="${b.id}"`)}`);
      }
      case 'blockMenu':
        return sheet('Menu blok', menuList([
          ['duplicate-block', 'Duplikat blok', 'copy'],
          ['move-block-up', 'Pindah ke atas', 'moveUp'],
          ['move-block-down', 'Pindah ke bawah', 'moveDown'],
          ['delete-block', 'Hapus blok', 'trash'],
        ]), '');
      case 'drawing': return CN.Editor.drawingModal();
      case 'audio': return CN.Editor.audioModal();
      default: return '';
    }
  }
  function menuList(items) {
    return `<div class="-mx-2">${items.map(([action, label, icon]) => `<button type="button" data-action="${action}" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-rsm text-left text-[13.5px] text-txt hover:bg-surface2 press"><span class="text-text2">${CN.icon(icon, 18)}</span>${E(label)}</button>`).join('')}</div>`;
  }
  function closeModal() { st.modal = null; render(); }
  /* Buka/perbarui modal tanpa membangun ulang seluruh halaman. */
  function renderModal() {
    const root = document.getElementById('modal-root');
    if (root) root.innerHTML = st.modal ? modalHtml(st.modal) : '';
    if (st.modal && st.modal.type === 'drawing') CN.Editor.mountDrawing();
  }
  CN.renderModal = renderModal;
  CN.showModal = function (m) { st.modal = m; renderModal(); };
  function confirm(title, message, fn, confirmText = 'Hapus', danger = true) {
    CN.showModal({ type: 'confirm', title, message, fn, confirmText, danger });
  }

  /* ---------------- aksi ---------------- */
  const acts = {
    'noop': () => {},
    'install-app': () => installApp(),
    'dismiss-pwa': () => dismissPWA(),
    'close-modal': closeModal,
    'toggle-drawer': () => { st.drawer = true; render(); },
    'close-drawer': () => { st.drawer = false; render(); },
    'nav': (el) => nav(el.dataset.view || 'notes', el.dataset.id),
    'nav-back': pop,
    'go-search': () => { nav('search'); setTimeout(() => { const i = document.querySelector('[data-role="search-input"]'); if (i) i.focus(); }, 50); },
    'new-note': createNote,
    'new-folder': () => { CN.showModal({ type: 'folderForm', values: {} }); },
    'open-note': (el) => openNote(el.dataset.id || (st.modal && st.modal.id)),
    'page-menu': () => { CN.showModal({ type: 'pageMenu' }); },
    'note-menu': (el) => { CN.showModal({ type: 'noteMenu', id: el.dataset.id || st.screen.id }); },
    'folder-menu': (el) => { CN.showModal({ type: 'folderMenu', id: el.dataset.id }); },
    'select-note': (el) => { const id = el.dataset.id; if (st.selection.has(id)) st.selection.delete(id); else st.selection.add(id); CN.haptic(10); render(); },
    'clear-selection': () => { st.selection.clear(); render(); },
    'select-all': () => { CN.baseNotes(st.store.notes, st.screen.name, st.screen.id, st.screen.id).forEach(n => st.selection.add(n.id)); render(); },
    'select-mode': () => { closeModal(); const first = CN.baseNotes(st.store.notes, st.screen.name, st.screen.id, st.screen.id)[0]; if (first) { st.selection.add(first.id); render(); } else CN.toast('Tidak ada catatan untuk dipilih'); },
    'quick-filter': (el) => { st.quick = el.dataset.value; st.limit = 60; render(); },
    'load-more': () => { st.limit += 60; render(); },
    'sort-sheet': () => { CN.showModal({ type: 'sortSheet' }); },
    'set-sort': (el) => { st.store.settings.sortBy = el.dataset.value; st.store.settings.settingsUpdatedAt = Date.now(); CN.persist(); renderModal(); },
    'toggle-grid': () => { setSetting('viewMode', st.store.settings.viewMode === 'grid' ? 'list' : 'grid'); closeModal(); },
    'print-note': () => CN.toast('Tidak tersedia di perangkat ini'),

    /* selection */
    'selection-op': (el) => {
      const ids = Array.from(st.selection), op = el.dataset.op;
      if (!ids.length) return;
      const now = Date.now();
      if (op === 'move') { CN.showModal({ type: 'moveToFolder', title: `Pindahkan ke folder`, ids }); return; }
      if (op === 'pin' || op === 'favorite' || op === 'archive') {
        const key = op === 'pin' ? 'isPinned' : op === 'favorite' ? 'isFavorite' : 'isArchived';
        st.store.notes.forEach(n => { if (ids.includes(n.id)) { n[key] = !n[key]; n.updatedAt = now; } });
      } else if (op === 'trash') {
        if (st.store.settings.confirmDelete) { const list = ids.slice(); confirm('Pindahkan ke sampah?', 'Catatan akan dipindahkan ke sampah dan dihapus permanen setelah 30 hari.', () => { CN.trashNotes(st.store, list, now); st.selection.clear(); CN.persist(); render(); }, 'Hapus'); return; }
        CN.trashNotes(st.store, ids, now);
      } else if (op === 'restore') CN.restoreNotes(st.store, ids, now);
      else if (op === 'delete') {
        confirm('Hapus permanen?', 'Catatan tidak dapat dipulihkan setelah dihapus permanen.', () => { CN.deleteNotesPermanently(st.store, ids); st.selection.clear(); CN.persist(); render(); });
        return;
      }
      st.selection.clear(); CN.persist(); render();
    },

    /* trash & note ops */
    'empty-trash': () => confirm('Kosongkan sampah?', 'Semua catatan di sampah akan dihapus permanen.', () => { CN.emptyTrash(st.store); closeModal(); CN.persist(); render(); }),
    'restore-one': () => { CN.restoreNotes(st.store, [st.modal.id], Date.now()); closeModal(); CN.persist(); render(); },
    'delete-forever-one': () => confirm('Hapus permanen?', 'Catatan tidak dapat dipulihkan setelah dihapus permanen.', () => { CN.deleteNotesPermanently(st.store, [st.modal.id]); closeModal(); CN.persist(); render(); }),
    'preview-restore': () => { CN.restoreNotes(st.store, [st.screen.id], Date.now()); CN.persist(); pop(); CN.toast('Catatan dipulihkan', 'success'); },
    'preview-delete': () => confirm('Hapus permanen?', 'Catatan tidak dapat dipulihkan setelah dihapus permanen.', () => { CN.deleteNotesPermanently(st.store, [st.screen.id]); CN.persist(); pop(); }),
    'pin-one': () => flagOne('isPinned'),
    'unpin-one': () => flagOne('isPinned'),
    'fav-one': () => flagOne('isFavorite'),
    'unfav-one': () => flagOne('isFavorite'),
    'archive-one': () => flagOne('isArchived'),
    'unarchive-one': () => flagOne('isArchived'),
    'lock-one': () => flagOne('isLocked'),
    'unlock-one': () => flagOne('isLocked'),
    'editor-pin': () => { if (!st.editor) return; st.editor.note.isPinned = !st.editor.note.isPinned; st.editor.note.updatedAt = Date.now(); CN.Editor.markDirty(); render(); },
    'editor-favorite': () => { if (!st.editor) return; st.editor.note.isFavorite = !st.editor.note.isFavorite; st.editor.note.updatedAt = Date.now(); CN.Editor.markDirty(); render(); },
    'editor-unlock': () => { if (!st.editor) return; st.editor.note.isLocked = false; CN.Editor.markDirty(); render(); },
    'trash-one': () => { const id = st.modal.id; closeModal(); confirm('Pindahkan ke sampah?', 'Catatan akan dipindahkan ke sampah dan dihapus permanen setelah 30 hari.', () => { CN.trashNotes(st.store, [id], Date.now()); CN.persist(); if (st.screen.name === 'editor') pop(); else render(); }); },
    'duplicate-one': () => {
      const n = st.store.notes.find(x => x.id === st.modal.id); if (!n) return;
      const copy = CN.newNote({ ...JSON.parse(JSON.stringify(n)), id: CN.uid(), title: (n.title || 'Tanpa judul') + ' (salinan)', isPinned: false, isDeleted: false, deletedAt: null, revAt: 0, createdAt: Date.now(), updatedAt: Date.now() });
      st.store.notes.push(copy); CN.persist(); closeModal(); render(); CN.toast('Salinan dibuat', 'success');
    },
    'copy-note': () => { const n = st.store.notes.find(x => x.id === st.modal.id); if (n) copyText(CN.noteText(n)); closeModal(); },
    'share-note': () => { const n = st.store.notes.find(x => x.id === st.modal.id); if (!n) return; const text = CN.noteText(n); if (navigator.share) navigator.share({ title: n.title, text }).catch(() => {}); else copyText(text); closeModal(); },
    'export-note-md': () => { const n = st.store.notes.find(x => x.id === st.modal.id); if (n) { CN.download(`catatan-${CN.sanitizeFilename(n.title || 'catatan')}.md`, CN.exportMarkdown(st.store, [n]), 'text/markdown'); CN.toast('Markdown diekspor', 'success'); } closeModal(); },
    'info-one': () => { const id = st.modal.id; CN.showModal({ type: 'noteInfo', id }); },
    'versions-one': () => { const id = st.modal.id; CN.showModal({ type: 'versions', id }); },
    'version-view': (el) => { CN.showModal({ type: 'versionPreview', id: el.dataset.id }); },
    'version-restore': (el) => {
      const r = st.store.revisions.find(x => x.id === el.dataset.id);
      const n = st.store.notes.find(x => x.id === (r && r.noteId) || (st.editor && st.editor.note.id));
      if (!r || !n) return;
      st.store.revisions.push({ id: CN.uid(), noteId: n.id, title: n.title, content: n.content, plainText: n.plainText, wordCount: n.wordCount, createdAt: Date.now() });
      n.title = r.title; n.content = r.content; n.plainText = r.plainText; n.wordCount = r.wordCount; n.revAt = Date.now(); n.updatedAt = Date.now();
      CN.persist(); closeModal();
      if (st.screen.name === 'editor') { if (st.editor) { st.editor.note = JSON.parse(JSON.stringify(n)); st.editor.blocks = CN.parseHtml(n.content); st.editor.title = n.title; } render(); }
      else openNote(n.id);
      CN.toast('Versi dipulihkan', 'success');
    },
    'style-one': () => { const id = st.modal.id; CN.showModal({ type: 'noteStyle', id, values: {} }); },
    'move-one': () => { const id = st.modal.id; CN.showModal({ type: 'moveToFolder', ids: [id] }); },
    'move-to': (el) => {
      const ids = st.modal.ids || []; const folderId = el.dataset.value || null;
      st.store.notes.forEach(n => { if (ids.includes(n.id)) { n.categoryId = folderId; n.updatedAt = Date.now(); } });
      if (st.editor && ids.includes(st.editor.note.id)) { st.editor.note.categoryId = folderId; st.editor.note.updatedAt = Date.now(); }
      closeModal(); CN.persist(); render(); CN.toast('Catatan dipindahkan', 'success');
    },
    'trash-note': () => {},

    /* folders */
    'folder-color': (el) => { st.modal.values = st.modal.values || {}; st.modal.values.color = el.dataset.value; renderModal(); },
    'folder-icon': (el) => { st.modal.values = st.modal.values || {}; st.modal.values.icon = el.dataset.value; renderModal(); },
    'folder-save': () => {
      const v = st.modal.values || {};
      const field = document.querySelector('[data-field="name"]');
      const name = (field ? field.value : v.name || '').trim();
      if (!name) { CN.toast('Nama folder belum diisi.', 'error'); return; }
      const color = v.color || CN.FOLDER_COLORS[0], icon = v.icon || 'folder';
      if (st.modal.id) { const c = st.store.categories.find(x => x.id === st.modal.id); if (c) { c.name = name; c.color = color; c.icon = icon; c.updatedAt = Date.now(); } }
      else st.store.categories.push(CN.newCategory({ name, color, icon }));
      closeModal(); CN.persist(); render(); CN.toast('Folder disimpan', 'success');
    },
    'folder-edit': () => { const id = st.modal.id; CN.showModal({ type: 'folderForm', id, values: {} }); },
    'folder-copy': () => { const c = st.store.categories.find(x => x.id === st.modal.id); if (c) copyText(c.name); closeModal(); },
    'folder-delete': () => {
      const id = st.modal.id; closeModal();
      confirm('Hapus folder?', 'Catatan di dalam folder tidak ikut terhapus.', () => {
        st.store.categories = st.store.categories.filter(c => c.id !== id);
        st.store.notes.forEach(n => { if (n.categoryId === id) n.categoryId = null; });
        st.store.tombstones.push({ id, kind: 'category', deletedAt: Date.now() });
        CN.persist(); render(); CN.toast('Folder dihapus', 'success');
      });
    },
    'folder-new-note': () => { const id = st.modal.id; closeModal(); const note = CN.newNote({ categoryId: id, font: st.store.settings.editorFont }); st.store.notes.push(note); CN.persist(); st.stack.push({ ...st.screen }); pushHistory(); st.screen = { name: 'editor', id: note.id }; CN.Editor.open(note); render(); },

    /* style sheet */
    'style-color': (el) => { st.modal.values = st.modal.values || {}; st.modal.values.color = el.dataset.value || null; renderModal(); },
    'style-paper': (el) => { st.modal.values = st.modal.values || {}; st.modal.values.paper = el.dataset.value; renderModal(); },
    'style-font': (el) => { st.modal.values = st.modal.values || {}; st.modal.values.font = el.dataset.value; renderModal(); },
    'style-apply': () => {
      const v = st.modal.values || {};
      const n = st.editor ? st.editor.note : st.store.notes.find(x => x.id === st.modal.id);
      if (!n) return;
      if (v.color !== undefined) n.color = v.color || null;
      if (v.paper) n.paper = v.paper;
      if (v.font) n.font = v.font;
      n.updatedAt = Date.now();
      closeModal(); CN.persist(); render(); CN.toast('Tampilan diterapkan', 'success');
    },

    /* settings */
    'set-theme': (el) => { liveSetting('theme', el.dataset.value, el); },
    'set-accent': (el) => { liveSetting('accent', el.dataset.value, el); },
    'set-view': (el) => { liveSetting('viewMode', el.dataset.value, el); },
    'set-font': (el) => { liveSetting('editorFont', el.dataset.value, el); },
    'toggle-setting': (el) => { const k = el.dataset.key; if (k) liveSetting(k, !st.store.settings[k], el); },
    'toggle-auto-sync': () => {
      const v = !CN.Sync.isAuto();
      CN.Sync.setAuto(v);
      document.querySelectorAll('[data-action="toggle-auto-sync"]').forEach(btn => { btn.dataset.on = String(v); btn.setAttribute('aria-checked', String(v)); });
    },
    'refresh-storage': () => { updateStorageUI(); CN.toast('Penyimpanan diperbarui'); },
    'reset-settings': () => confirm('Atur ulang tampilan?', 'Pengaturan akan dikembalikan ke nilai bawaan. Cadangan dan pencarian terakhir tetap disimpan.', () => {
      const keep = { lastBackupAt: st.store.settings.lastBackupAt, recentSearches: st.store.settings.recentSearches };
      st.store.settings = Object.assign(CN.defaultSettings(), keep, { settingsUpdatedAt: Date.now() });
      closeModal(); CN.persist(); render(); CN.toast('Pengaturan diatur ulang', 'success');
    }, 'Atur ulang', false),
    'clear-all': () => confirm('Hapus semua data?', 'Catatan, folder, sampah, dan pengaturan akan dihapus permanen dari perangkat ini.', () => {
      st.store = CN.defaultStore(); st.selection.clear(); st.editor = null; st.scope = 'local'; st.user = null;
      closeModal(); CN.persist(); nav('notes', null, true); CN.toast('Semua data dihapus', 'success');
    }),

    /* backup */
    'backup-export': () => {
      const d = new Date(), p = n => String(n).padStart(2, '0');
      const name = `catatan-backup-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}.json`;
      CN.download(name, JSON.stringify(CN.exportBackup(st.store), null, 2));
      st.store.settings.lastBackupAt = Date.now(); st.store.settings.settingsUpdatedAt = Date.now();
      CN.persist(); touchLastBackup(); CN.toast('Backup diekspor', 'success');
    },
    'backup-md': () => {
      const d = new Date();
      const name = `catatan-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.md`;
      const notes = st.store.notes.filter(n => !n.isDeleted);
      CN.download(name, CN.exportMarkdown(st.store, notes), 'text/markdown');
      st.store.settings.lastBackupAt = Date.now(); CN.persist(); touchLastBackup(); CN.toast('Markdown diekspor', 'success');
    },
    'backup-import': () => {
      const input = document.createElement('input'); input.type = 'file'; input.accept = 'application/json,.json';
      input.onchange = async () => {
        const file = input.files && input.files[0]; if (!file) return;
        if (file.size > 100 * 1024 * 1024) { CN.toast('File terlalu besar (maksimal 100MB)', 'error'); return; }
        try {
          const text = await file.text();
          const obj = JSON.parse(text);
          const imported = CN.importBackup(obj);
          st.importing = imported; CN.showModal({ type: 'importMode' });
        } catch (e) { CN.toast(e.message || 'File JSON rusak atau tidak dapat dibaca.', 'error'); }
      };
      input.click();
    },
    'import-merge': () => { if (st.importing) { st.store = CN.mergeStores(st.store, st.importing.store); st.store.settings.lastBackupAt = Date.now(); } st.importing = null; closeModal(); CN.persist(); render(); CN.toast('Backup digabungkan', 'success'); },
    'import-replace': () => confirm('Ganti semua data?', 'Data saat ini akan diganti sepenuhnya oleh isi backup.', () => {
      if (st.importing) { st.store = CN.normalizeStore(st.importing.store); st.store.settings.lastBackupAt = Date.now(); }
      st.importing = null; st.selection.clear(); st.editor = null; closeModal(); CN.persist(); nav('notes', null, true); CN.toast('Backup dipulihkan', 'success');
    }),

    /* search */
    'cancel-search': pop,
    'clear-search': () => { st.searchQuery = ''; render(); setTimeout(() => { const i = document.querySelector('[data-role="search-input"]'); if (i) i.focus(); }, 30); },
    'search-preset': (el) => { st.searchQuery = el.dataset.value || ''; render(); },
    'clear-recent': () => { st.store.settings.recentSearches = []; st.store.settings.settingsUpdatedAt = Date.now(); CN.persist(); render(); },
    'show-tips': () => { CN.showModal({ type: 'searchTips' }); },
    'search-filter': (el) => { const k = el.dataset.key; st.searchFilters[k] = !st.searchFilters[k]; render(); },
    'clear-filters': () => { st.searchFilters = { favorite: false, checklist: false, image: false, audio: false, archived: false }; st.searchFolderId = null; render(); },
    'search-folder': () => { CN.showModal({ type: 'searchFolder' }); },
    'search-set-folder': (el) => { st.searchFolderId = el.dataset.value || null; closeModal(); render(); },

    /* auth & sync */
    'login': async () => {
      try {
        CN.toast('Membuka Google…');
        await CN.Sync.login();
        CN.toast('Berhasil masuk dengan Google', 'success');
      } catch (e) { CN.toast(e.message || 'Gagal masuk dengan Google', 'error'); }
    },
    'logout': async () => {
      confirm('Keluar akun?', 'Catatan lokal di perangkat ini tetap tersimpan.', async () => {
        try { await CN.Sync.logout(); closeModal(); CN.toast('Berhasil keluar', 'success'); } catch (e) { CN.toast(e.message, 'error'); }
      }, 'Keluar', false);
    },
    'sync-now': async () => {
      if (st.sync.busy) return;
      st.sync.busy = true; st.sync.error = ''; render();
      try { st.sync.lastAt = await CN.Sync.syncNow(); CN.toast('Sinkronisasi selesai', 'success'); }
      catch (e) { st.sync.error = 'Database: ' + (e.message || 'Gagal sinkronisasi'); CN.toast(st.sync.error, 'error'); }
      st.sync.busy = false; render();
    },
    'delete-cloud': () => confirm('Hapus data cloud?', 'Salinan data akun ini di Firebase akan dihapus. Data lokal tidak terpengaruh.', async () => {
      try { await CN.Sync.deleteCloud(); closeModal(); CN.toast('Data cloud dihapus', 'success'); } catch (e) { CN.toast(e.message, 'error'); }
    }),
    'merge-cloud-only': () => {
      st.pendingMerge = null; closeModal();
      if (CN.Sync.currentUid()) { CN.Sync.syncNow().then(at => { st.sync.lastAt = at; render(); CN.toast('Data diambil dari cloud', 'success'); }).catch(e => CN.toast('Database: ' + e.message, 'error')); }
    },
    'merge-local': async () => {
      const local = st.pendingMerge; st.pendingMerge = null;
      if (local) {
        st.store = CN.mergeStores(st.store, local);
        CN.persist();
        if (CN.Sync.currentUid()) { try { st.sync.lastAt = await CN.Sync.syncNow(); } catch (e) { CN.toast('Database: ' + e.message, 'error'); } }
      }
      closeModal(); render(); CN.toast('Catatan lokal digabungkan', 'success');
    },

    /* update & about */
    'about': () => { CN.showModal({ type: 'about' }); },
    'check-update': async () => { await checkUpdate(true); if (st.update && st.update.available) { CN.showModal({ type: 'updateInfo' }); } else CN.toast('Catatan sudah versi terbaru', 'success'); },
    'update-open': () => { if (st.update && st.update.url) window.open(st.update.url, '_blank', 'noopener'); closeModal(); },
    'update-dismiss': () => { st.update = null; render(); },

    /* editor */
    'editor-back': pop,
    'note-info': () => { const id = st.screen.id; CN.showModal({ type: 'noteInfo', id }); },
    'find-toggle': () => { if (!st.editor) return; st.editor.showFind = !st.editor.showFind; render(); setTimeout(() => { const i = document.querySelector('[data-role="find-input"]'); if (i && st.editor.showFind) i.focus(); }, 30); },
    'find-close': () => { st.editor.showFind = false; st.editor.find = ''; st.editor.findMatches = []; render(); },
    'find-prev': () => CN.Editor.goFind(st.editor.findIndex - 1),
    'find-next': () => CN.Editor.goFind(st.editor.findIndex + 1),
    'focus-toggle': () => { st.editor.focusMode = !st.editor.focusMode; render(); },
    'add-block': () => CN.Editor.addBlock('paragraph'),
    'remove-block': (el) => CN.Editor.removeBlock(el.dataset.id),
    'add-item': (el) => CN.Editor.addItem(el.dataset.id),
    'remove-item': (el) => CN.Editor.removeItem(el.dataset.id, el.dataset.item),
    'toggle-check': (el) => CN.Editor.toggleCheck(el.dataset.id, el.dataset.item),
    'block-menu': (el) => {
      st.editor.activeBlock = el.dataset.id;
      CN.showModal({ type: 'blockMenu', id: el.dataset.id });
    },
    'duplicate-block': () => { const id = st.modal.id; closeModal(); CN.Editor.duplicateBlock(id); },
    'move-block-up': () => { const id = st.modal.id; closeModal(); CN.Editor.moveBlock(id, -1); },
    'move-block-down': () => { const id = st.modal.id; closeModal(); CN.Editor.moveBlock(id, 1); },
    'delete-block': () => { const id = st.modal.id; closeModal(); CN.Editor.removeBlock(id); },
    'format': (el) => CN.Editor.format(el.dataset.op),
    'insert': (el) => {
      const op = el.dataset.op;
      if (['image', 'drawing', 'audio', 'table', 'link', 'more'].includes(op)) { CN.Editor.format(op); return; }
      const map = { checklist: 'checklist', bullet: 'bullet', numbered: 'numbered', quote: 'quote', code: 'code', divider: 'divider' };
      if (map[op]) { const b = CN.Editor.addBlock(map[op], null, map[op] === 'checklist' || map[op] === 'bullet' || map[op] === 'numbered' ? { items: [{}] } : {}); if (b.items) setTimeout(() => CN.Editor.focus(b.id, b.items[0].id, 0), 30); }
    },
    'insert-image': () => { closeModal(); CN.Editor.pickImages(); },
    'insert-drawing': () => { CN.showModal({ type: 'drawing' }); },
    'insert-audio': () => { CN.showModal({ type: 'audio' }); },
    'insert-table': () => { CN.showModal({ type: 'table' }); },
    'insert-quote': () => { const after = st.editor && st.editor.activeBlock; closeModal(); CN.Editor.addBlock('quote', after); },
    'insert-code': () => { const after = st.editor && st.editor.activeBlock; closeModal(); CN.Editor.addBlock('code', after); },
    'insert-divider': () => { const after = st.editor && st.editor.activeBlock; closeModal(); CN.Editor.addBlock('divider', after); },
    'align-left': () => { closeModal(); CN.Editor.setAlign(0); },
    'align-center': () => { closeModal(); CN.Editor.setAlign(1); },
    'align-right': () => { closeModal(); CN.Editor.setAlign(2); },
    'format-clear': () => { closeModal(); CN.Editor.format('clear'); },
    'remove-active': () => { const id = st.editor.activeBlock; closeModal(); if (id) CN.Editor.removeBlock(id); },
    'style-paragraph': () => { closeModal(); CN.Editor.changeStyle('paragraph'); },
    'style-h1': () => { closeModal(); CN.Editor.changeStyle('heading', 1); },
    'style-h2': () => { closeModal(); CN.Editor.changeStyle('heading', 2); },
    'style-h3': () => { closeModal(); CN.Editor.changeStyle('heading', 3); },
    'style-quote': () => { closeModal(); CN.Editor.changeStyle('quote'); },
    'style-code': () => { closeModal(); CN.Editor.changeStyle('code'); },
    /* Terapkan warna selagi DOM editor masih utuh (sebelum modal ditutup &
       halaman di-render ulang), supaya seleksi teks tetap valid. */
    'color-apply': (el) => { const v = el.dataset.value; CN.Editor.format('color', v); closeModal(); },
    'link-apply': () => {
      const urlField = document.querySelector('[data-field="url"]'), labelField = document.querySelector('[data-field="label"]');
      const url = (urlField ? urlField.value : '').trim(), label = (labelField ? labelField.value : '').trim();
      if (!url || url === 'https://') { CN.toast('URL belum diisi', 'error'); return; }
      if (!/^https?:\/\//i.test(url) && !/^mailto:/i.test(url) && !/^tel:/i.test(url)) { CN.toast('Gunakan http:// atau https://', 'error'); return; }
      closeModal(); CN.Editor.restoreSaved(); CN.Editor.snapshot();
      const html = `<a href="${E(url)}" target="_blank" rel="noopener noreferrer nofollow">${E(label || url)}</a>`;
      document.execCommand('insertHTML', false, html);
      const active = document.activeElement;
      if (active && active.dataset && active.dataset.role) CN.Editor.syncFromDom(active);
      render(); CN.Editor.markDirty();
    },
    'table-create': () => {
      const rowsField = document.querySelector('[data-field="rows"]'), colsField = document.querySelector('[data-field="cols"]');
      const rows = parseInt(rowsField ? rowsField.value : '3', 10) || 3, cols = parseInt(colsField ? colsField.value : '3', 10) || 3;
      const headerBtn = document.querySelector('.switch[data-key="tableHeader"]');
      const header = headerBtn ? headerBtn.dataset.on === 'true' : true;
      CN.Editor.createTable(rows, cols, header);
    },
    'image-options': (el) => { CN.showModal({ type: 'imageOptions', id: el.dataset.id }); },
    'image-save': (el) => {
      const width = parseInt((document.querySelector('[data-field="width"]') || {}).value || '100', 10);
      const alt = (document.querySelector('[data-field="alt"]') || {}).value || '';
      CN.Editor.updateImage(el.dataset.id, { widthPct: width, alt }); closeModal();
    },
    'image-delete': () => { const id = st.modal.id; closeModal(); CN.Editor.removeBlock(id); },
    'audio-play': (el) => CN.Editor.audioPlay(el.dataset.id),
    'audio-toggle': () => CN.Editor.audioToggle(),
    'audio-insert': () => { if (!CN.recState.url) { CN.toast('Rekam audio terlebih dahulu', 'warn'); return; } const url = CN.recState.url; CN.Editor.audioClose(); CN.Editor.insertAudio(url); },
    'audio-close': () => CN.Editor.audioClose(),
    'draw-tool': (el) => { CN.drawState.tool = el.dataset.value; CN.Editor.refreshDrawToolbar(); },
    'draw-color': (el) => { CN.drawState.color = el.dataset.value; CN.Editor.refreshDrawToolbar(); },
    'draw-size': (el) => { CN.drawState.size = +el.dataset.value; CN.Editor.refreshDrawToolbar(); },
    'draw-undo': () => { if (CN.drawState.undo) CN.drawState.undo(); },
    'draw-clear': () => { if (window.confirm('Hapus kanvas? Semua goresan akan dihapus.') && CN.drawState.clear) CN.drawState.clear(); },
    'draw-close': () => { closeModal(); },
    'draw-save': () => {
      const url = CN.drawState.toDataURL && CN.drawState.toDataURL();
      closeModal();
      if (url) CN.Editor.insertImages([url]);
    },
    'edit-tags': () => { CN.showModal({ type: 'tags' }); },
    'remove-tag': (el) => { const t = el.dataset.value; st.editor.tags = st.editor.tags.filter(x => x !== t); render(); CN.Editor.markDirty(); },
    'tags-save': () => {
      const field = document.querySelector('[data-field="tags"]');
      const raw = field ? field.value : '';
      const tags = raw.split(',').map(x => x.trim().replace(/^#/, '').toLowerCase().replace(/\s+/g, '-')).filter(Boolean);
      const bad = tags.find(t => !/^[\p{L}\p{N}_-]{1,30}$/u.test(t));
      if (bad) { CN.toast(`Tag "${bad}" tidak valid`, 'error'); return; }
      st.editor.tags = Array.from(new Set(tags)).slice(0, 30);
      closeModal(); render(); CN.Editor.markDirty();
    },
    'confirm-yes': () => { const fn = st.modal && st.modal.fn; closeModal(); if (fn) fn(); },
  };

  function flagOne(key) {
    const id = st.modal && st.modal.id;
    const n = st.store.notes.find(x => x.id === id);
    if (n) { n[key] = !n[key]; n.updatedAt = Date.now(); CN.persist(); }
    closeModal(); render();
  }
  function setSetting(key, value) {
    st.store.settings[key] = value;
    st.store.settings.settingsUpdatedAt = Date.now();
    CN.persist(); render();
    if (CN.Sync.currentUid()) CN.Sync.schedule();
  }

  /* Ubah pengaturan tanpa render ulang: tidak ada scroll/fokus yang hilang. */
  function liveSetting(key, value, sourceEl) {
    st.store.settings[key] = value;
    st.store.settings.settingsUpdatedAt = Date.now();
    CN.persist();
    if (key === 'theme' || key === 'accent') CN.applyTheme(st.store.settings);

    document.querySelectorAll(`[data-action="toggle-setting"][data-key="${key}"]`).forEach(btn => {
      btn.dataset.on = String(!!value);
      btn.setAttribute('aria-checked', String(!!value));
    });
    if (sourceEl && sourceEl.dataset.action) {
      const action = sourceEl.dataset.action;
      document.querySelectorAll(`[data-action="${action}"]`).forEach(b => {
        if (b.dataset.value !== undefined) b.dataset.active = String(b.dataset.value === String(value));
      });
    }
    if (key === 'theme') {
      const sub = document.querySelector('[data-role="theme-current"]');
      if (sub) sub.textContent = `Saat ini: ${value === 'light' ? 'Terang' : value === 'dark' ? 'Gelap' : 'Sistem'}`;
    }
    if (key === 'accent') {
      const dots = document.querySelector('[data-role="accent-dots"]');
      if (dots) dots.innerHTML = CN.colorDots(CN.ACCENT_COLORS, value, 'set-accent', 30);
    }
    if (CN.Sync.currentUid()) CN.Sync.schedule();
  }

  /* Perbarui angka penyimpanan di tempat (tanpa render ulang). */
  function updateStorageUI() {
    const used = CN.storageUsage();
    const total = 5 * 1024 * 1024;
    const pct = Math.min(100, Math.round(used / total * 100));
    const setText = (role, value) => { const el = document.querySelector(`[data-role="${role}"]`); if (el) el.textContent = value; };
    const setWidth = (role, value) => { const el = document.querySelector(`[data-role="${role}"]`); if (el) el.style.width = value + '%'; };
    setText('storage-pct', `${pct}% dari total penyimpanan (${CN.formatBytes(total)})`);
    setWidth('storage-fill', pct);
    setText('storage-usage', `${CN.formatBytes(used)} · ${st.store.notes.length} catatan · ${st.store.categories.length} folder`);
    setText('side-storage-pct', pct + '%');
    setWidth('side-storage-fill', pct);
    setText('side-storage-size', CN.formatBytes(used));
    setText('side-storage-count', `${st.store.notes.filter(n => !n.isDeleted && !n.isArchived).length} catatan`);
  }
  function touchLastBackup() {
    const el = document.querySelector('[data-role="last-backup"]');
    if (el) el.textContent = st.store.settings.lastBackupAt ? CN.fmtDateTime(st.store.settings.lastBackupAt) : 'Belum pernah';
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => CN.toast('Teks disalin', 'success')).catch(() => fallbackCopy(text));
    else fallbackCopy(text);
  }
  function fallbackCopy(text) {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); CN.toast('Teks disalin', 'success'); } catch (_) {} ta.remove();
  }

  /* Data operations mirror Repo.kt */
  CN.trashNotes = function (store, ids, now) {
    store.notes.forEach(n => { if (ids.includes(n.id)) { n.isDeleted = true; n.deletedAt = now; n.isArchived = false; n.updatedAt = now; } });
  };
  CN.restoreNotes = function (store, ids, now) {
    store.notes.forEach(n => { if (ids.includes(n.id)) { n.isDeleted = false; n.deletedAt = null; n.updatedAt = now; } });
  };
  CN.deleteNotesPermanently = function (store, ids) {
    store.notes = store.notes.filter(n => !ids.includes(n.id));
    store.revisions = store.revisions.filter(r => !ids.includes(r.noteId));
    ids.forEach(id => store.tombstones.push({ id, kind: 'note', deletedAt: Date.now() }));
  };
  CN.emptyTrash = function (store) { CN.deleteNotesPermanently(store, store.notes.filter(n => n.isDeleted).map(n => n.id)); };

  /* ---------------- event wiring ---------------- */
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const a = el.dataset.action;
    if (!acts[a]) return;
    e.preventDefault();
    try { acts[a](el, e); } catch (err) { console.error(err); CN.toast(err.message || 'Terjadi kesalahan', 'error'); }
  });

  document.addEventListener('input', (e) => {
    const el = e.target, role = el.dataset.role;
    if (role === 'search-input') {
      clearTimeout(st.searchTimer);
      st.searchTimer = setTimeout(() => {
        st.searchQuery = el.value;
        const pos = el.selectionStart;
        render();
        setTimeout(() => { const i = document.querySelector('[data-role="search-input"]'); if (i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch (_) {} } }, 0);
        clearTimeout(st.recentTimer);
        st.recentTimer = setTimeout(() => {
          const q = st.searchQuery.trim();
          if (q.length >= 2) {
            st.store.settings.recentSearches = [q, ...st.store.settings.recentSearches.filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, 8);
            st.store.settings.settingsUpdatedAt = Date.now(); CN.persist();
          }
        }, 1500);
      }, 180);
      return;
    }
    if (role === 'find-input') {
      clearTimeout(st.searchTimer);
      st.searchTimer = setTimeout(() => CN.Editor.updateFind(el.value), 180);
      return;
    }
    if (role === 'font-size') {
      /* Jangan render ulang saat slider digeser: fokus & posisi jari harus tetap. */
      const v = CN.clamp(+el.value || 17, 14, 24);
      st.store.settings.fontSize = v;
      st.store.settings.settingsUpdatedAt = Date.now();
      CN.persist();
      document.documentElement.style.setProperty('--editor-font-size', v + 'px');
      const label = document.querySelector('[data-role="font-size-label"]');
      if (label) label.textContent = v + 'px';
      if (CN.Sync.currentUid()) CN.Sync.schedule();
      return;
    }
    if (['editor-title', 'block-text', 'block-code', 'item-text'].includes(role)) {
      CN.Editor.syncFromDom(el);
      setTimeout(() => CN.Editor.ensureCaretVisible(), 0);
      return;
    }
    if (role === 'cell') { CN.Editor.syncCell(el); return; }
    if (el.dataset.field && st.modal) {
      st.modal.values = st.modal.values || {};
      st.modal.values[el.dataset.field] = el.value;
      if (el.dataset.field === 'width') { const l = document.querySelector('[data-role="width-label"]'); if (l) l.textContent = el.value + '%'; }
    }
  });

  document.addEventListener('focusin', (e) => {
    const el = e.target;
    if (st.editor && el && el.dataset && el.dataset.block) {
      st.editor.activeBlock = el.dataset.block;
      st.editor.activeItem = el.dataset.item || null;
    }
    if (st.editor && el && el.dataset && el.dataset.role) setTimeout(() => CN.Editor.ensureCaretVisible(), 120);
  });

  /* Simpan seleksi terakhir di editor supaya perintah format dari toolbar
     tetap mengenai teks yang tadi dipilih (fokus berpindah ke tombol). */
  document.addEventListener('selectionchange', () => {
    if (!st.editor) return;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const node = sel.anchorNode;
    const host = node ? (node.nodeType === 1 ? node : node.parentElement) : null;
    const editable = host && host.closest ? host.closest('[data-role]') : null;
    if (!editable) return;
    st.editor.lastEditable = editable;
    st.editor.lastSel = sel.getRangeAt(0).cloneRange();
    if (editable.dataset.block) st.editor.activeBlock = editable.dataset.block;
  });

  /* Jangan biarkan tombol toolbar merebut fokus dari area tulis. */
  document.addEventListener('mousedown', (e) => {
    if (e.target.closest && e.target.closest('[data-action="format"], [data-action="insert"]')) e.preventDefault();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (st.modal) { acts['close-modal'](); return; }
      if (st.drawer) { st.drawer = false; render(); return; }
      if (st.selection.size) { st.selection.clear(); render(); return; }
      if (st.screen.name === 'editor') pop();
      return;
    }
    if (st.screen.name === 'editor' && e.target.closest && e.target.closest('[data-role]')) CN.Editor.onKeydown(e);
  });

  /* Swipe row (geser kanan = pin, kiri = hapus) */
  function attachSwipes() {
    if (st.store.settings.swipeActions === false) return;
    document.querySelectorAll('.note-item[data-swipe-id]').forEach(row => {
      const front = row.querySelector('.note-item-inner');
      if (!front || front.dataset.swipeMounted) return;
      front.dataset.swipeMounted = '1';
      let startX = 0, startY = 0, dx = 0, active = false, horizontal = null;
      front.addEventListener('pointerdown', (ev) => {
        if (ev.pointerType === 'mouse' && ev.button !== 0) return;
        if (ev.target.closest('button')) return;
        active = true; horizontal = null; startX = ev.clientX; startY = ev.clientY; dx = 0;
      });
      front.addEventListener('pointermove', (ev) => {
        if (!active) return;
        const mx = ev.clientX - startX, my = ev.clientY - startY;
        if (horizontal === null && (Math.abs(mx) > 8 || Math.abs(my) > 8)) horizontal = Math.abs(mx) > Math.abs(my);
        if (!horizontal) return;
        dx = mx;
        row.classList.add('is-swiping');
        front.style.transform = `translateX(${Math.max(-120, Math.min(120, dx))}px)`;
      });
      const end = () => {
        if (!active) return;
        active = false;
        row.classList.remove('is-swiping');
        front.style.transform = '';
        if (horizontal && Math.abs(dx) > 10) {
          const guard = (e) => { e.preventDefault(); e.stopPropagation(); };
          row.addEventListener('click', guard, { capture: true, once: true });
          setTimeout(() => row.removeEventListener('click', guard, { capture: true }), 350);
        }
        const id = row.dataset.swipeId;
        if (horizontal && dx < -72) {
          if (st.screen.name === 'trash') CN.deleteNotesPermanently(st.store, [id]);
          else CN.trashNotes(st.store, [id], Date.now());
          CN.haptic(30); CN.persist(); render();
        } else if (horizontal && dx > 72) {
          const n = st.store.notes.find(x => x.id === id);
          if (n) { n.isPinned = !n.isPinned; n.updatedAt = Date.now(); CN.haptic(20); CN.persist(); render(); }
        }
        dx = 0; horizontal = null;
      };
      front.addEventListener('pointerup', end);
      front.addEventListener('pointercancel', () => { active = false; row.classList.remove('is-swiping'); front.style.transform = ''; });
      front.addEventListener('pointerleave', () => { if (active && horizontal) end(); });
    });
  }

  /* ---------------- update checker ---------------- */
  async function checkUpdate(manual) {
    try {
      const res = await fetch('https://api.github.com/repos/Syuhadak27/MyNote/releases/latest', { headers: { 'User-Agent': 'Catatan-Web' } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const rel = await res.json();
      const version = String(rel.tag_name || '').replace(/^v/i, '');
      const cur = '1.0.7';
      const cmp = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) > (y[i] || 0)) return 1; if ((x[i] || 0) < (y[i] || 0)) return -1; } return 0; };
      if (cmp(version, cur) > 0) {
        const asset = (rel.assets || []).find(a => /\.apk$/i.test(a.name));
        st.update = { available: true, version, date: rel.published_at ? CN.fmtDate(new Date(rel.published_at).getTime()) : '', notes: rel.body || '', asset: asset ? asset.name : '', url: rel.html_url };
        if (!manual) render();
      } else if (manual) st.update = null;
    } catch (_) { if (manual) CN.toast('Tidak dapat memeriksa pembaruan', 'warn'); }
  }

  /* ---------------- auth callback ---------------- */
  CN.onAuthChanged = function (u, err) {
    if (u) st.sync.error = '';
    else if (err) st.sync.error = err;
    const newScope = u ? u.uid : 'local';
    if (newScope !== st.scope) {
      if (st.editor) CN.Editor.flush();
      CN.persist();
      const localBackup = u && st.scope === 'local' ? JSON.parse(JSON.stringify(st.store)) : null;
      st.scope = newScope;
      st.user = u;
      st.store = CN.loadStore(newScope);
      st.sync.lastAt = 0;
      if (localBackup && localBackup.notes.length && !st.store.notes.length) {
        st.pendingMerge = localBackup;
        st.modal = { type: 'loginMerge' };
      }
      render();
    } else { st.user = u; render(); }
  };

  /* ---------------- PWA ---------------- */
  const isStandalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  function showPWABanner() {
    const root = document.getElementById('pwa-root');
    if (!root) return;
    root.innerHTML = `<div class="pwa-banner">
      <span class="pwa-ico">${CN.icon('download', 20)}</span>
      <div class="pwa-text"><strong>Pasang Catatan</strong><span>Buka lebih cepat, tetap offline.</span></div>
      <button type="button" class="btn btn-primary btn-sm" data-action="install-app">Pasang</button>
      <button type="button" class="pwa-close" data-action="dismiss-pwa" aria-label="Tutup">${CN.icon('close', 16)}</button>
    </div>`;
  }
  function dismissPWA() {
    const root = document.getElementById('pwa-root');
    if (root) root.innerHTML = '';
    try { localStorage.setItem('catatan-web:install-dismissed', '1'); } catch (_) {}
  }
  async function installApp() {
    if (isStandalone()) { CN.toast('Catatan sudah terpasang di perangkat ini.', 'info'); return; }
    if (st.installPrompt) {
      const prompt = st.installPrompt;
      st.installPrompt = null;
      try {
        prompt.prompt();
        const choice = await prompt.userChoice;
        if (choice && choice.outcome === 'accepted') CN.toast('Menginstal Catatan…', 'success');
      } catch (_) {}
      dismissPWA();
      return;
    }
    CN.toast('Buka menu browser lalu pilih “Tambahkan ke layar utama”.', 'info');
  }
  function initPWA() {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      st.installPrompt = e;
      let dismissed = false;
      try { dismissed = localStorage.getItem('catatan-web:install-dismissed') === '1'; } catch (_) {}
      if (!dismissed && !isStandalone()) showPWABanner();
    });
    window.addEventListener('appinstalled', () => { st.installPrompt = null; dismissPWA(); CN.toast('Catatan berhasil dipasang', 'success'); });
    window.addEventListener('offline', () => CN.toast('Kamu sedang offline. Catatan tetap bisa dibuka.', 'info'));
    window.addEventListener('online', () => { CN.toast('Kembali online.', 'success'); if (CN.Sync && CN.Sync.currentUid()) CN.Sync.schedule(); });
    if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
    navigator.serviceWorker.register('./sw.js').catch(err => console.warn('[sw]', err));
  }
  function handleActionParam() {
    try {
      const params = new URLSearchParams(location.search);
      const action = params.get('action');
      if (!action) return;
      if (action === 'new') createNote();
      else if (action === 'search') nav('search');
      params.delete('action');
      const rest = params.toString();
      history.replaceState(null, '', location.pathname + (rest ? '?' + rest : '') + (location.hash || ''));
    } catch (_) {}
  }

  /* Tarik perubahan dari cloud saat halaman kembali aktif (mirip onResume
     di Android), supaya perubahan dari APK muncul tanpa reload. */
  function pullOnResume() {
    if (document.hidden || !CN.Sync || !CN.Sync.currentUid()) return;
    setTimeout(() => {
      CN.Sync.syncNow()
        .then(at => { if (at) { st.sync.lastAt = at; st.sync.error = ''; } })
        .catch(err => { st.sync.error = 'Database: ' + (err.message || 'Gagal sinkronisasi'); });
    }, 600);
  }

  /* ---------------- boot ---------------- */
  function boot() {
    CN.purgeExpiredTrash(st.store);
    CN.persist();
    CN.applyTheme(st.store.settings);
    if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (st.store.settings.theme === 'system') CN.applyTheme(st.store.settings); });
    render();
    initPWA();
    initHistory();
    if (CN.Sync) CN.Sync.init(CN.onAuthChanged);
    document.addEventListener('visibilitychange', pullOnResume);
    window.addEventListener('focus', pullOnResume);
    /* Saat keyboard muncul/hilang, jaga kursor tetap terlihat. */
    if (window.visualViewport) visualViewport.addEventListener('resize', () => {
      if (st.screen.name === 'editor') setTimeout(() => CN.Editor.ensureCaretVisible(), 80);
    });
    handleActionParam();
    setTimeout(() => checkUpdate(false), 1800);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
