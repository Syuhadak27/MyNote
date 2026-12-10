/* ============================================================
   screens.js — tampilan daftar catatan, folder, pencarian,
   pengaturan, pratinjau, sidebar, dan tab bar.
   Struktur & kelas mengikuti desain CONTOH (tanpa menyentuhnya).
   ============================================================ */
(function () {
  'use strict';
  const CN = (window.CN = window.CN || {});
  const S = () => CN.state;
  const E = CN.escapeHtml;

  const folderOf = (id) => (S().store.categories || []).find(c => c.id === id);
  function highlight(text) {
    const st = S();
    const raw = st.screen.name === 'search' ? st.searchQuery : '';
    if (!raw) return E(text || '');
    const words = CN.parseQuery(raw).text.split(/\s+/).filter(w => w.length > 1);
    if (!words.length) return E(text || '');
    const escaped = words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const safe = E(text || '');
    try { return safe.replace(new RegExp(`(${escaped.join('|')})`, 'gi'), '<mark>$1</mark>'); }
    catch (_) { return safe; }
  }

  /* ---------------- Catatan: baris & kartu ---------------- */
  CN.noteRow = function (note) {
    const st = S();
    const selecting = st.selection.size > 0;
    const selected = st.selection.has(note.id);
    const folder = folderOf(note.categoryId);
    const tags = CN.noteTags(note);
    const preview = CN.notePreview(note, 260);
    const title = note.title || 'Tanpa judul';
    const check = CN.countChecklist(note.content);
    const img = CN.firstImageSrc(note.content);
    const hasAudio = CN.hasAudio(note.content);
    const days = note.isDeleted ? CN.trashDaysLeft(note.deletedAt) : null;
    const time = note.isDeleted ? CN.relativeTime(note.deletedAt || note.updatedAt) : CN.noteTimeLabel(note.updatedAt);
    const action = selecting ? 'select-note' : 'open-note';
    return `<article class="note-item${selecting ? ' select-mode' : ''}${selected ? ' selected' : ''}${note.color ? ' has-tint' : ''}" data-swipe-id="${note.id}" data-action="${action}" data-id="${note.id}"${note.color ? ` style="--note-tint:${E(note.color)}"` : ''} aria-label="${E(title)}">
      <div class="note-swipe-bg note-swipe-right">${CN.icon('pin', 20)}<span>${note.isPinned ? 'Lepas pin' : 'Sematkan'}</span></div>
      <div class="note-swipe-bg note-swipe-left">${CN.icon('trash', 20)}<span>Hapus</span></div>
      <div class="note-item-inner">
        <span class="select-dot">${CN.icon('check', 14)}</span>
        <div class="note-main">
          <div class="note-title-row">
            <h3 class="note-title${note.title ? '' : ' is-untitled'}">${highlight(title)}</h3>
            <span class="note-badges">
              ${note.isPinned ? `<span class="mini-badge pin" title="Disematkan">${CN.icon('pinFill', 13)}</span>` : ''}
              ${note.isFavorite ? `<span class="mini-badge star" title="Favorit">${CN.icon('starFill', 13)}</span>` : ''}
              ${hasAudio ? `<span class="mini-badge" title="Rekaman">${CN.icon('mic', 13)}</span>` : ''}
            </span>
          </div>
          <p class="note-snippet">${preview ? highlight(preview) : '<span class="note-empty">Tidak ada isi tambahan</span>'}</p>
          <div class="note-meta">
            ${folder ? `<span class="note-meta-item folder-meta"><i class="folder-dot" style="background:${E(folder.color)}"></i>${E(folder.name)}</span>` : ''}
            ${tags.slice(0, 2).map(t => `<span class="note-meta-item tag-meta">#${E(t)}</span>`).join('')}
            ${tags.length > 2 ? `<span class="note-meta-item">+${tags.length - 2}</span>` : ''}
            ${check.total ? `<span class="note-meta-item">${CN.icon('checkCircle', 12)} ${check.done}/${check.total}</span>` : ''}
            ${img ? `<span class="note-meta-item">${CN.icon('image', 12)} Gambar</span>` : ''}
            ${days !== null ? `<span class="note-meta-item${days <= 3 ? ' danger' : ''}">${days} hari lagi</span>` : ''}
          </div>
        </div>
        ${img ? `<div class="note-thumb"><img src="${E(CN.mediaSrc(img))}" alt="" loading="lazy" decoding="async" onerror="this.parentNode.remove()" /></div>` : ''}
        <div class="note-side">
          <time class="note-time">${E(time)}</time>
          <button type="button" class="note-more" data-action="note-menu" data-id="${note.id}" aria-label="Menu catatan" title="Menu">${CN.icon('more', 18)}</button>
        </div>
      </div>
    </article>`;
  };

  CN.noteGridCard = function (note) {
    const st = S();
    const selecting = st.selection.size > 0;
    const selected = st.selection.has(note.id);
    const folder = folderOf(note.categoryId);
    const tags = CN.noteTags(note).slice(0, 3);
    const img = CN.firstImageSrc(note.content);
    const action = selecting ? 'select-note' : 'open-note';
    return `<article class="note-card${selected ? ' selected' : ''}${selecting ? ' select-mode' : ''}${note.color ? ' has-tint' : ''}" data-action="${action}" data-id="${note.id}"${note.color ? ` style="--note-tint:${E(note.color)}"` : ''}>
      <span class="select-dot">${CN.icon('check', 14)}</span>
      <div class="note-card-top">
        <h3 class="note-card-title${note.title ? '' : ' is-untitled'}">${highlight(note.title || 'Tanpa judul')}</h3>
        <span class="note-badges">
          ${note.isPinned ? `<span class="mini-badge pin">${CN.icon('pinFill', 13)}</span>` : ''}
          ${note.isFavorite ? `<span class="mini-badge star">${CN.icon('starFill', 13)}</span>` : ''}
        </span>
      </div>
      <p class="note-card-snippet">${highlight(CN.notePreview(note, 200) || 'Tidak ada isi')}</p>
      ${img ? `<div class="note-card-thumb"><img src="${E(CN.mediaSrc(img))}" alt="" loading="lazy" onerror="this.parentNode.remove()" /></div>` : ''}
      <div class="note-card-foot">
        ${folder ? `<span class="note-meta-item"><i class="folder-dot" style="background:${E(folder.color)}"></i>${E(folder.name)}</span>` : ''}
        ${tags.map(t => `<span class="tag-pill">#${E(t)}</span>`).join('')}
        <span style="margin-left:auto">${E(CN.noteTimeLabel(note.updatedAt))}</span>
        <button type="button" class="note-more" style="margin:0;width:24px;height:24px" data-action="note-menu" data-id="${note.id}" aria-label="Menu catatan">${CN.icon('more', 16)}</button>
      </div>
    </article>`;
  };

  /* ---------------- Sidebar ---------------- */
  CN.sidebar = function () {
    const st = S(), store = st.store;
    const active = store.notes.filter(n => !n.isDeleted && !n.isArchived);
    const counts = CN.folderCounts(active);
    const tags = Array.from(CN.allTags(active).entries()).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const archived = store.notes.filter(n => n.isArchived && !n.isDeleted).length;
    const trash = store.notes.filter(n => n.isDeleted).length;
    const fav = store.notes.filter(n => n.isFavorite && !n.isDeleted && !n.isArchived).length;
    const used = CN.storageUsage(), total = 5 * 1024 * 1024;
    const pct = Math.min(100, Math.round(used / total * 100));
    const isActive = (key, id) => st.screen.name === key && (!id || st.screen.id === id);
    const item = (view, icon, label, count, id, extra = '') => `<button type="button" data-action="nav" data-view="${view}" ${id ? `data-id="${E(id)}"` : ''} class="side-item${isActive(view, id) ? ' active' : ''} ${extra}">
      <span class="side-ico">${CN.icon(icon, 19)}</span>
      <span class="side-text">${E(label)}</span>
      ${count !== undefined && count !== null && count !== '' ? `<span class="side-count">${count}</span>` : ''}
    </button>`;

    return `<aside class="sidebar" aria-label="Navigasi catatan"><div class="sidebar-inner">
      <div class="brand">
        <div class="brand-logo">${CN.BRAND_SVG}</div>
        <div class="brand-text"><strong>Catatan</strong><span>Offline · Milikmu</span></div>
        <button type="button" class="icon-btn brand-close" data-action="close-drawer" aria-label="Tutup menu">${CN.icon('close', 19)}</button>
      </div>
      <button type="button" class="side-new" data-action="new-note">
        <span class="side-new-ico">${CN.icon('plus', 19)}</span><span>Catatan Baru</span><kbd>Ctrl N</kbd>
      </button>
      <div class="side-scroll">
        <div class="side-section">
          <div class="side-label">Perpustakaan</div>
          ${item('notes', 'notes', 'Semua Catatan', active.length)}
          ${item('favorites', 'star', 'Favorit', fav)}
          ${item('archive', 'archive', 'Arsip', archived || '')}
          ${item('trash', 'trash', 'Sampah', trash || '')}
        </div>
        <div class="side-section">
          <div class="side-label-row"><span class="side-label">Folder</span><button type="button" class="side-add" data-action="new-folder" aria-label="Folder baru">${CN.icon('plus', 15)}</button></div>
          ${store.categories.length ? store.categories.map(c => `<button type="button" data-action="nav" data-view="folder" data-id="${E(c.id)}" class="side-item${isActive('folder', c.id) ? ' active' : ''}">
            <span class="side-ico folder-side-ico" style="--folder-color:${E(c.color)}">${CN.icon(c.icon, 17)}</span>
            <span class="side-text">${E(c.name)}</span><span class="side-count">${counts.get(c.id) || 0}</span>
          </button>`).join('') : `<button type="button" class="side-empty" data-action="new-folder">${CN.icon('folderPlus', 17)}<span>Buat folder pertama</span></button>`}
          ${item('folders', 'grid', 'Kelola folder')}
        </div>
        ${tags.length ? `<div class="side-section">
          <div class="side-label">Tag</div>
          <div class="side-tags">${tags.map(([t, n]) => `<button type="button" data-action="nav" data-view="tag" data-id="${E(t)}" class="side-tag${isActive('tag', t) ? ' active' : ''}"><span>#${E(t)}</span><em>${n}</em></button>`).join('')}</div>
        </div>` : ''}
      </div>
      <div class="side-footer">
        ${item('settings', 'settings', 'Pengaturan')}
        <div class="side-storage">
          <div class="storage-head"><span>Penyimpanan</span><span data-role="side-storage-pct">${pct}%</span></div>
          <div class="storage-bar"><span data-role="side-storage-fill" style="width:${pct}%"></span></div>
          <div class="storage-head" style="margin-top:5px"><span data-role="side-storage-size">${CN.formatBytes(used)}</span><span data-role="side-storage-count">${active.length} catatan</span></div>
        </div>
      </div>
    </div></aside>`;
  };

  CN.tabbar = function () {
    const st = S(), store = st.store;
    const active = store.notes.filter(n => !n.isDeleted && !n.isArchived);
    const notesActive = ['notes', 'folder', 'tag', 'archive', 'trash', 'search'].includes(st.screen.name);
    const tabs = [
      { view: 'notes', icon: 'notes', label: 'Catatan', active: notesActive },
      { view: 'folders', icon: 'folder', label: 'Folder', active: st.screen.name === 'folders' },
      { view: 'favorites', icon: 'star', label: 'Favorit', active: st.screen.name === 'favorites' },
      { view: 'settings', icon: 'settings', label: 'Atur', active: st.screen.name === 'settings' },
    ];
    return `<nav class="tabbar" aria-label="Navigasi utama">
      ${tabs.map(t => `<button type="button" data-action="nav" data-view="${t.view}" class="tab-item${t.active ? ' active' : ''}">
        <span class="tab-ico">${CN.icon(t.icon, 21)}</span><span>${E(t.label)}</span>
      </button>`).join('')}
    </nav>`;
  };

  /* ---------------- Appbar bersama ---------------- */
  function appbar(inner) { return `<header class="appbar"><div class="appbar-inner">${inner}</div></header>`; }
  function actions(html) { return `<div class="appbar-actions">${html}</div>`; }

  /* ---------------- Collection ---------------- */
  CN.collectionScreen = function (st) {
    const view = st.screen.name, id = st.screen.id;
    const store = st.store;
    const folder = view === 'folder' ? store.categories.find(c => c.id === id) : null;
    let notes = CN.baseNotes(store.notes, view, id, id);
    const quickCounts = CN.quickCounts(notes);
    const quick = view === 'trash' ? 'all' : st.quick;
    notes = CN.applyQuickFilter(notes, quick);
    notes = CN.sortNotes(notes, store.settings.sortBy, view === 'trash');
    const groups = CN.groupNotes(notes, store.settings.groupByDate, view === 'trash');
    const shown = notes.slice(0, st.limit);
    const shownGroups = store.settings.groupByDate && notes.length
      ? (() => { let left = st.limit; return groups.map(g => { if (left <= 0) return null; const list = g.notes.slice(0, left); left -= g.notes.length; return { ...g, notes: list }; }).filter(g => g && g.notes.length); })()
      : [{ label: '', notes: shown }];

    const meta = {
      notes: ['Semua Catatan', `${notes.length} catatan`, false],
      favorites: ['Favorit', `${notes.length} catatan favorit`, false],
      archive: ['Arsip', `${notes.length} catatan diarsipkan`, false],
      trash: ['Sampah', `${notes.length} catatan di sampah`, false],
      folder: [folder ? folder.name : 'Folder', `${notes.length} catatan`, true],
      tag: ['#' + id, `${notes.length} catatan`, true],
    }[view] || ['Catatan', '', false];

    const selecting = st.selection.size > 0;
    const appbarHtml = appbar(`
      <button type="button" class="icon-btn ${meta[2] ? '' : 'only-mobile'}" data-action="${meta[2] ? 'nav-back' : 'toggle-drawer'}" aria-label="${meta[2] ? 'Kembali' : 'Buka menu'}">${CN.icon(meta[2] ? 'chevronLeft' : 'menu', meta[2] ? 22 : 21)}</button>
      <div class="appbar-main">
        <h1 class="appbar-title">${E(selecting ? `${st.selection.size} dipilih` : meta[0])}</h1>
        <p class="appbar-sub">${E(selecting ? 'Pilih tindakan di bawah' : meta[1])}</p>
      </div>
      ${actions(selecting
        ? `<button type="button" class="appbar-text-btn" data-action="select-all">${CN.icon('checkCircle', 17)}<span>Semua</span></button><button type="button" class="appbar-text-btn" data-action="clear-selection">Batal</button>`
        : `<button type="button" class="icon-btn" data-action="go-search" aria-label="Cari">${CN.icon('search', 19)}</button>
           <button type="button" class="icon-btn only-desktop" data-action="sort-sheet" aria-label="Urutkan">${CN.icon('sort', 19)}</button>
           <button type="button" class="icon-btn only-desktop" data-action="toggle-grid" aria-label="Ubah tampilan">${CN.icon(store.settings.viewMode === 'grid' ? 'list' : 'grid', 19)}</button>
           <button type="button" class="icon-btn only-desktop" data-action="select-mode" aria-label="Pilih catatan">${CN.icon('checkCircle', 19)}</button>
           <button type="button" class="icon-btn" data-action="page-menu" aria-label="Menu halaman">${CN.icon('more', 20)}</button>`)}
    `);

    const chips = !selecting && view !== 'trash' ? `<div class="quick-filters">
      ${[['all', 'Semua', quickCounts.all, 'notes'], ['checklist', 'Checklist', quickCounts.checklist, 'checklist'], ['image', 'Gambar', quickCounts.image, 'image'], ['audio', 'Rekaman', quickCounts.audio, 'mic']].map(([k, label, n, ic]) => `<button type="button" data-action="quick-filter" data-value="${k}" class="quick-chip${quick === k ? ' active' : ''}">${CN.icon(ic, 14)}${E(label)}<span>${n}</span></button>`).join('')}
    </div>` : '';

    const trashBanner = view === 'trash' && !selecting ? `<div class="info-banner trash-banner">
      <span class="info-banner-ico">${CN.icon('trash', 17)}</span>
      <div><strong>Catatan di sampah</strong><p>Otomatis dihapus permanen setelah 30 hari. Kamu masih bisa memulihkannya.</p></div>
      <button type="button" class="btn btn-danger-ghost btn-sm" data-action="empty-trash" style="background:var(--dangerSoft);color:var(--danger)">Kosongkan</button>
    </div>` : '';

    const folderBanner = view === 'folder' && folder && !selecting ? `<div class="folder-banner" style="--folder-color:${E(folder.color)}">
      <span class="folder-banner-ico">${CN.icon(folder.icon, 22)}</span>
      <div class="folder-banner-main"><h2>${E(folder.name)}</h2><p>${quickCounts.all} catatan</p></div>
    </div>` : '';

    let content;
    if (!notes.length) {
      const empty = {
        favorites: ['Belum ada favorit', 'Tandai catatan penting sebagai favorit agar mudah ditemukan lagi.', 'Jelajahi catatan', 'nav'],
        archive: ['Arsip kosong', 'Catatan yang kamu arsipkan akan tersimpan rapi di sini.', 'Kembali ke catatan', 'nav'],
        trash: ['Sampah kosong', 'Catatan yang dihapus akan muncul di sini selama 30 hari sebelum dibersihkan otomatis.', 'Kembali ke catatan', 'nav'],
        folder: [`Folder ${folder ? folder.name : ''} masih kosong`, 'Mulai tulis catatan pertama di folder ini.', 'Catatan Baru', 'new-note'],
        tag: ['Tidak ada catatan', `Belum ada catatan dengan tag #${id}.`, 'Lihat semua catatan', 'nav'],
      }[view] || ['Belum ada catatan', 'Tulis ide, pengingat, atau hal penting lainnya. Semua tersimpan di perangkatmu.', 'Buat Catatan', 'new-note'];
      content = CN.emptyState({ icon: view === 'trash' ? 'trash' : view === 'favorites' ? 'star' : 'note', title: empty[0], text: empty[1], actionLabel: empty[2], action: empty[3] });
    } else {
      const grid = store.settings.viewMode === 'grid';
      content = grid
        ? `<div class="note-grid">${shown.map(CN.noteGridCard).join('')}</div>`
        : shownGroups.map(g => `<section class="note-group">${g.label ? CN.groupHeader(g.label) : ''}<div class="note-rows">${g.notes.map(n => CN.noteRow(n)).join('')}</div></section>`).join('');
      if (notes.length > st.limit) content += `<button type="button" class="load-more" data-action="load-more">Muat ${Math.min(60, notes.length - st.limit)} catatan lagi</button>`;
    }

    const selectionBar = selecting ? `<div class="selection-root"><div class="selection-bar" role="toolbar" aria-label="Tindakan catatan terpilih">
      <span class="selection-count">${st.selection.size}</span>
      ${view === 'trash'
        ? `<button type="button" data-action="selection-op" data-op="restore" class="sel-btn">${CN.icon('restore', 20)}<span>Pulihkan</span></button><button type="button" data-action="selection-op" data-op="delete" class="sel-btn danger">${CN.icon('trash', 20)}<span>Hapus</span></button>`
        : `<button type="button" data-action="selection-op" data-op="pin" class="sel-btn">${CN.icon('pin', 20)}<span>Pin</span></button><button type="button" data-action="selection-op" data-op="favorite" class="sel-btn">${CN.icon('star', 20)}<span>Favorit</span></button><button type="button" data-action="selection-op" data-op="archive" class="sel-btn">${CN.icon('archive', 20)}<span>Arsip</span></button><button type="button" data-action="selection-op" data-op="move" class="sel-btn">${CN.icon('folder', 20)}<span>Pindah</span></button><button type="button" data-action="selection-op" data-op="trash" class="sel-btn danger">${CN.icon('trash', 20)}<span>Hapus</span></button>`}
    </div></div>` : '';

    return { appbar: appbarHtml, body: chips + trashBanner + folderBanner + content, bottom: selectionBar };
  };

  /* ---------------- Folder ---------------- */
  CN.foldersScreen = function (st) {
    const store = st.store;
    const counts = CN.folderCounts(store.notes);
    const active = store.notes.filter(n => !n.isDeleted && !n.isArchived);
    const without = active.filter(n => !n.categoryId).length;
    const organized = Array.from(counts.values()).reduce((a, b) => a + b, 0);
    const appbarHtml = appbar(`
      <button type="button" class="icon-btn only-mobile" data-action="toggle-drawer" aria-label="Buka menu">${CN.icon('menu', 21)}</button>
      <div class="appbar-main"><h1 class="appbar-title">Folder</h1><p class="appbar-sub">${store.categories.length} folder</p></div>
      ${actions(`<button type="button" class="icon-btn" data-action="go-search" aria-label="Cari">${CN.icon('search', 19)}</button><button type="button" class="icon-btn" data-action="new-folder" aria-label="Folder baru">${CN.icon('folderPlus', 19)}</button><button type="button" class="icon-btn" data-action="page-menu" aria-label="Menu halaman">${CN.icon('more', 20)}</button>`)}
    `);
    const body = `<div class="folders-page">
      <div class="folders-head"><div><h2>Semua folder</h2><p>${store.categories.length} folder · ${organized} catatan terorganisir</p></div></div>
      ${store.categories.length ? `<div class="folder-grid">
        ${store.categories.map(c => `<div class="folder-card" style="--folder-color:${E(c.color)}" role="button" tabindex="0" data-action="nav" data-view="folder" data-id="${E(c.id)}">
          <div class="folder-card-top">
            <span class="folder-ico">${CN.icon(c.icon, 20)}</span>
            <button type="button" class="folder-more" data-action="folder-menu" data-id="${E(c.id)}" aria-label="Opsi folder">${CN.icon('moreVertical', 17)}</button>
          </div>
          <h3>${E(c.name)}</h3><p>${counts.get(c.id) || 0} catatan</p>
        </div>`).join('')}
        <button type="button" class="folder-card folder-card-new" data-action="new-folder">
          <span class="folder-new-ico">${CN.icon('plus', 24)}</span><span>Folder Baru</span>
        </button>
      </div>` : CN.emptyState({ icon: 'folderPlus', title: 'Belum ada folder', text: 'Kelompokkan catatan berdasarkan pekerjaan, ide, atau topik favoritmu.', actionLabel: 'Buat Folder', action: 'new-folder' })}
      ${without ? `<div class="uncat-hint">${CN.icon('info', 17)}<span>${without} catatan belum masuk folder. Kamu bisa memindahkannya lewat menu catatan.</span></div>` : ''}
    </div>`;
    return { appbar: appbarHtml, body, bottom: '' };
  };

  /* ---------------- Pencarian ---------------- */
  CN.searchScreen = function (st) {
    const store = st.store;
    const q = st.searchQuery;
    const idle = !q.trim();
    const results = idle ? [] : CN.searchNotes(store.notes, q, st.searchFilters, st.searchFolderId, store.categories).slice(0, 200);
    const appbarHtml = appbar(`
      <button type="button" class="icon-btn" data-action="nav-back" aria-label="Kembali">${CN.icon('chevronLeft', 22)}</button>
      <label class="appbar-search" for="search-input">${CN.icon('search', 18)}
        <input id="search-input" data-role="search-input" type="search" value="${E(q)}" placeholder="Cari catatan, tag, isi…" autocomplete="off" spellcheck="false" enterkeyhint="search" />
        <button type="button" class="search-clear" data-action="clear-search" aria-label="Hapus pencarian" style="display:${q ? 'grid' : 'none'};place-items:center;width:24px;height:24px;border-radius:50%;background:var(--surface3);color:var(--text3)">${CN.icon('close', 15)}</button>
      </label>
      <button type="button" class="appbar-text-btn" data-action="cancel-search">Batal</button>
    `);

    let body;
    if (idle) {
      const recent = store.settings.recentSearches || [];
      body = `<div class="search-page">
        <div class="flex flex-col items-center text-center pt-8 pb-6">
          <div class="w-16 h-16 rounded-rlg flex items-center justify-center mb-4" style="background:var(--accentSofter);color:var(--accent)">${CN.icon('search', 34)}</div>
          <h2 class="text-[19px] font-extrabold text-txt">Cari apa pun</h2>
          <p class="text-[12.5px] text-text2 mt-1.5 max-w-[340px] leading-relaxed">Cari judul, isi catatan, tag, atau folder. Gunakan operator untuk pencarian lebih presisi.</p>
        </div>
        <div class="flex flex-wrap gap-2 justify-center mb-6">
          ${[['favorite', 'Favorit', 'star'], ['checklist', 'Checklist', 'checklist'], ['image', 'Gambar', 'image'], ['audio', 'Rekaman', 'mic'], ['archived', 'Arsip', 'archive']].map(([k, l, ic]) => `<button type="button" data-action="search-filter" data-key="${k}" class="quick-chip${st.searchFilters[k] ? ' active' : ''}">${CN.icon(ic, 14)}${E(l)}</button>`).join('')}
        </div>
        ${recent.length ? `<div class="mb-6">
          <div class="flex items-center justify-between mb-2 px-1"><h3 class="text-[11px] font-bold uppercase tracking-[.12em] text-text3">Pencarian terakhir</h3><button type="button" data-action="clear-recent" class="text-[11.5px] font-semibold text-accent">Hapus</button></div>
          <div class="flex flex-wrap gap-2">${recent.map(r => `<button type="button" data-action="search-preset" data-value="${E(r)}" class="quick-chip">${CN.icon('clock', 14)}${E(r)}</button>`).join('')}</div>
        </div>` : ''}
        <button type="button" data-action="show-tips" class="card w-full p-4 flex items-center gap-3 text-left">
          <span class="w-10 h-10 rounded-rlg flex items-center justify-center shrink-0" style="background:var(--accentSofter);color:var(--accent)">${CN.icon('sparkles', 22)}</span>
          <span class="flex-1"><strong class="block text-[13px] font-bold text-txt">Tips pencarian</strong><small class="block text-[11.5px] text-text2 mt-0.5">Gunakan #tag, is:favorite, has:checklist, before:2026-01-01</small></span>
          ${CN.icon('chevronRight', 17, 'text-text3')}
        </button>
      </div>`;
    } else {
      const f = st.searchFilters;
      const hasFilter = Object.values(f).some(Boolean) || !!st.searchFolderId;
      body = `<div class="search-page">
        <div class="quick-filters">
          <span class="quick-chip" style="cursor:default">${CN.icon('filter', 13)}${results.length} hasil</span>
          ${[['favorite', 'Favorit', 'star'], ['checklist', 'Checklist', 'checklist'], ['image', 'Gambar', 'image'], ['audio', 'Rekaman', 'mic'], ['archived', 'Arsip', 'archive']].map(([k, l, ic]) => `<button type="button" data-action="search-filter" data-key="${k}" class="quick-chip${f[k] ? ' active' : ''}">${CN.icon(ic, 14)}${E(l)}</button>`).join('')}
          <button type="button" data-action="search-folder" class="quick-chip${st.searchFolderId ? ' active' : ''}">${CN.icon('folder', 14)}${st.searchFolderId ? E((store.categories.find(c => c.id === st.searchFolderId) || {}).name || 'Folder') : 'Folder'}</button>
          ${hasFilter ? `<button type="button" data-action="clear-filters" class="quick-chip" style="color:var(--danger)">Hapus filter</button>` : ''}
        </div>
        ${results.length
          ? `<div class="text-[12px] text-text2 px-1 pb-2">${results.length} hasil untuk “${E(q)}”</div>
             <section class="note-group"><div class="group-head">Hasil pencarian</div><div class="note-rows">${results.map(n => CN.noteRow(n)).join('')}</div></section>`
          : CN.emptyState({ icon: 'searchX', title: 'Tidak ditemukan', text: 'Coba kata kunci lain, periksa ejaan, atau gunakan filter yang lebih luas.', actionLabel: 'Hapus pencarian', action: 'clear-search' })}
      </div>`;
    }
    return { appbar: appbarHtml, body, bottom: '' };
  };

  /* ---------------- Pengaturan ---------------- */
  CN.settingsScreen = function (st) {
    const s = st.store.settings;
    const signed = !!st.user;
    const syncLine = st.sync.error ? `Sinkronisasi gagal: ${st.sync.error}` : st.sync.busy ? 'Sedang sinkronisasi…' : st.sync.lastAt ? `Terakhir sinkronisasi: ${CN.fmtDateTime(st.sync.lastAt)}` : (CN.Sync && CN.Sync.isAuto() ? 'Sinkronisasi otomatis aktif' : 'Sinkronisasi manual');
    const row = CN.settingRow, sw = CN.switchRow, seg = CN.segmented;

    const account = `<div class="card overflow-hidden">
      <div class="px-3.5 pt-3.5 pb-3 flex items-center gap-3">
        <div class="w-11 h-11 rounded-full flex items-center justify-center text-white text-[16px] font-bold" style="background:linear-gradient(135deg,#5b8cff,#6d5dfc)">${signed ? E((st.user.email || 'U')[0].toUpperCase()) : CN.icon('user', 20)}</div>
        <div class="flex-1 min-w-0">
          <div class="text-[13.5px] font-bold text-txt truncate">${signed ? E(st.user.email || 'Akun Google') : 'Belum masuk'}</div>
          <div class="text-[11.5px] text-text2">${signed ? 'Terhubung · data per akun dipisah' : 'Mode lokal · data tetap milikmu'}</div>
        </div>
      </div>
      ${signed ? `<div class="px-3.5 pb-2 text-[11px] text-text3 flex items-center gap-1.5">${CN.icon(CN.Sync && CN.Sync.isAuto() ? 'cloud' : 'cloudOff', 14)}<span>${E(syncLine)}</span></div>
        <div class="px-3.5 pb-3 flex gap-2">${CN.btn('Sinkronkan sekarang', 'sync-now', 'primary')}${CN.btn('Keluar akun', 'logout')}</div>
        <div class="border-t border-line">${row({ label: 'Hapus data cloud akun ini', sub: 'Menghapus salinan data di Firebase', icon: 'cloudOff', danger: true, action: 'delete-cloud' })}</div>`
        : `<div class="px-3.5 pb-2 text-[11.5px] text-text2 leading-snug">Masuk dengan Google untuk menyinkronkan catatan antarperangkat. Tanpa akun pun aplikasi tetap bisa dipakai penuh.</div>
          <div class="px-3.5 pb-3">${CN.btn('Masuk dengan Google', 'login', 'primary', 'style="width:100%;display:flex;justify-content:center;align-items:center;gap:8px"')}</div>`}
      <div class="border-t border-line">${sw({ label: 'Sinkronisasi otomatis', sub: 'Saat aplikasi dibuka dan setelah catatan berubah', on: CN.Sync ? CN.Sync.isAuto() : true, action: 'toggle-auto-sync' })}</div>
    </div>`;

    const display = `<div class="card overflow-hidden">
      ${row({ label: 'Tema', sub: `Saat ini: ${s.theme === 'light' ? 'Terang' : s.theme === 'dark' ? 'Gelap' : 'Sistem'}`, subRole: 'theme-current', icon: 'sunMoon', action: 'noop' })}
      <div class="px-3.5 pb-3">${seg({ value: s.theme, action: 'set-theme', options: [{ value: 'light', label: 'Terang' }, { value: 'dark', label: 'Gelap' }, { value: 'system', label: 'Sistem' }] })}</div>
      <div class="border-t border-line px-3.5 py-3">
        <div class="text-[14px] font-semibold text-txt">Warna aksen</div><div class="text-[12px] text-text2 mt-0.5">Warna tombol dan sorotan</div>
        <div class="mt-3" data-role="accent-dots">${CN.colorDots(CN.ACCENT_COLORS, s.accent, 'set-accent', 30)}</div>
      </div>
      <div class="border-t border-line px-3.5 py-3">
        <div class="text-[14px] font-semibold text-txt">Tampilan daftar</div><div class="text-[12px] text-text2 mt-0.5">Baris ringkas atau kartu</div>
        <div class="mt-3">${seg({ value: s.viewMode, action: 'set-view', options: [{ value: 'list', label: 'Daftar' }, { value: 'grid', label: 'Grid' }] })}</div>
      </div>
      <div class="border-t border-line">${sw({ label: 'Kelompokkan per tanggal', sub: 'Hari ini, kemarin, dan seterusnya', on: s.groupByDate, action: 'toggle-setting', key: 'groupByDate' })}</div>
    </div>`;

    const editor = `<div class="card overflow-hidden">
      <div class="px-3.5 pt-3.5 pb-3">
        <div class="flex items-center justify-between"><div><div class="text-[14px] font-semibold text-txt">Ukuran teks editor</div><div class="text-[12px] text-text2 mt-0.5">Nyaman untuk membaca dan menulis</div></div><span class="text-[12px] font-bold text-accent" data-role="font-size-label">${s.fontSize}px</span></div>
        <input type="range" min="14" max="24" value="${s.fontSize}" data-role="font-size" class="w-full mt-3" />
      </div>
      <div class="border-t border-line px-3.5 py-3">
        <div class="text-[14px] font-semibold text-txt">Jenis huruf</div><div class="text-[12px] text-text2 mt-0.5">Huruf bawaan untuk catatan baru</div>
        <div class="mt-3">${seg({ value: s.editorFont, action: 'set-font', options: [{ value: 'sans', label: 'Sans' }, { value: 'serif', label: 'Serif' }, { value: 'mono', label: 'Mono' }] })}</div>
      </div>
      <div class="border-t border-line">${sw({ label: 'Pindahkan tugas selesai ke bawah', sub: 'Saat checklist dicentang', on: s.moveChecked, action: 'toggle-setting', key: 'moveChecked' })}</div>
      <div class="border-t border-line">${sw({ label: 'Periksa ejaan', sub: 'Garis bawah pada kata yang salah', on: s.spellcheck, action: 'toggle-setting', key: 'spellcheck' })}</div>
      <div class="border-t border-line">${sw({ label: 'Entar buat blok baru', sub: 'Tekan Enter untuk memisah paragraf, bukan baris baru', on: s.enterCreatesBlock, action: 'toggle-setting', key: 'enterCreatesBlock' })}</div>
    </div>`;

    const behavior = `<div class="card overflow-hidden">
      ${sw({ label: 'Getaran halus', sub: 'Umpan balik saat memilih dan menggeser', on: s.haptics, action: 'toggle-setting', key: 'haptics' })}
      <div class="border-t border-line">${sw({ label: 'Geser untuk tindakan', sub: 'Geser kanan untuk pin, kiri untuk hapus', on: s.swipeActions, action: 'toggle-setting', key: 'swipeActions' })}</div>
      <div class="border-t border-line">${sw({ label: 'Konfirmasi sebelum menghapus', sub: 'Mencegah terhapus tanpa sengaja', on: s.confirmDelete, action: 'toggle-setting', key: 'confirmDelete' })}</div>
      <div class="border-t border-line">${sw({ label: 'Bersihkan sampah otomatis', sub: 'Hapus permanen setelah 30 hari', on: s.autoPurgeTrash, action: 'toggle-setting', key: 'autoPurgeTrash' })}</div>
    </div>`;

    const used = CN.storageUsage(), pct = Math.min(100, Math.round(used / (5 * 1024 * 1024) * 100));
    const data = `<div class="card overflow-hidden">
      <div class="px-3.5 pt-3.5 pb-3">
        <div class="flex items-start justify-between"><div><div class="text-[14px] font-semibold text-txt">Penyimpanan lokal</div><div class="text-[11.5px] text-text2 mt-0.5" data-role="storage-pct">${pct}% dari total penyimpanan (${CN.formatBytes(5 * 1024 * 1024)})</div></div><button type="button" data-action="refresh-storage" class="text-[12px] font-bold text-accent">Segarkan</button></div>
        <div class="storage-bar large" style="height:7px;margin-top:10px"><span data-role="storage-fill" style="width:${pct}%"></span></div>
        <div class="text-[11px] text-text3 mt-2" data-role="storage-usage">${CN.formatBytes(used)} · ${st.store.notes.length} catatan · ${st.store.categories.length} folder</div>
      </div>
      <div class="border-t border-line">${row({ label: 'Ekspor backup JSON', sub: 'Semua catatan, folder, pengaturan, dan riwayat', icon: 'download', action: 'backup-export' })}</div>
      <div class="border-t border-line">${row({ label: 'Ekspor Markdown', sub: 'File .md yang bisa dibuka di aplikasi lain', icon: 'markdown', action: 'backup-md' })}</div>
      <div class="border-t border-line">${row({ label: 'Impor backup', sub: 'Gabungkan atau ganti data di perangkat ini', icon: 'upload', action: 'backup-import' })}</div>
      <div class="border-t border-line">${row({ label: 'Terakhir backup', sub: s.lastBackupAt ? CN.fmtDateTime(s.lastBackupAt) : 'Belum pernah', subRole: 'last-backup', icon: 'clock', action: 'noop' })}</div>
    </div>`;

    const appSection = `<div class="card overflow-hidden">
      ${row({ label: 'Tentang Catatan', sub: 'Versi 1.0.7 · offline-first', icon: 'info', action: 'about' })}
      <div class="border-t border-line">${row({ label: 'Periksa pembaruan', sub: 'Cari versi terbaru aplikasi', icon: 'refresh', action: 'check-update' })}</div>
      <div class="border-t border-line">${row({ label: 'Atur ulang tampilan', sub: 'Kembalikan pengaturan ke bawaan', icon: 'paint', action: 'reset-settings' })}</div>
      <div class="border-t border-line">${row({ label: 'Hapus semua data', sub: 'Catatan, folder, sampah, dan pengaturan', icon: 'trash', danger: true, action: 'clear-all' })}</div>
    </div>`;

    const appbarHtml = appbar(`
      <button type="button" class="icon-btn only-mobile" data-action="toggle-drawer" aria-label="Buka menu">${CN.icon('menu', 21)}</button>
      <div class="appbar-main"><h1 class="appbar-title">Pengaturan</h1><p class="appbar-sub">Sesuaikan pengalaman menulismu</p></div>
    `);

    const footer = `<div class="flex flex-col items-center py-8 opacity-80">
      <div class="w-10 h-10 rounded-[13px] flex items-center justify-center text-white mb-2" style="background:linear-gradient(135deg,#5b8cff,#6d5dfc)">${CN.icon('note', 20)}</div>
      <div class="text-[12px] font-bold text-txt">Catatan 1.0.7</div><div class="text-[10.5px] text-text3 mt-0.5">Dibuat untuk tulisanmu. Semua data milikmu.</div>
    </div>`;

    return {
      appbar: appbarHtml,
      body: `<div class="pb-6">
        ${CN.sectionTitle('Akun & sinkronisasi')}${account}
        ${CN.sectionTitle('Tampilan')}${display}
        ${CN.sectionTitle('Editor')}${editor}
        ${CN.sectionTitle('Perilaku')}${behavior}
        ${CN.sectionTitle('Data & cadangan')}${data}
        ${CN.sectionTitle('Aplikasi')}${appSection}
        ${footer}
      </div>`,
      bottom: '',
    };
  };

  /* ---------------- Pratinjau (catatan di sampah) ---------------- */
  CN.previewScreen = function (st) {
    const n = st.store.notes.find(x => x.id === st.screen.id);
    if (!n) return { appbar: '', body: CN.emptyState({ icon: 'note', title: 'Catatan tidak ditemukan', text: '', action: 'nav', actionLabel: 'Kembali' }), bottom: '' };
    const folder = folderOf(n.categoryId);
    const check = CN.countChecklist(n.content);
    const appbarHtml = appbar(`
      <button type="button" class="icon-btn" data-action="nav-back" aria-label="Kembali">${CN.icon('chevronLeft', 22)}</button>
      <div class="appbar-main"><h1 class="appbar-title" style="font-size:15px">Pratinjau catatan</h1><p class="appbar-sub">Hanya baca · di sampah</p></div>
    `);
    return {
      appbar: appbarHtml,
      body: `<div style="max-width:820px;margin:0 auto">
        <div class="flex flex-wrap items-center gap-2">
          ${folder ? `<span class="chip bg-surface2 border border-line text-text2"><i class="folder-dot" style="background:${E(folder.color)}"></i>${E(folder.name)}</span>` : ''}
          <span class="chip" style="background:var(--dangerSoft);color:var(--danger)">Di sampah</span>
        </div>
        <h2 class="text-[28px] font-extrabold leading-tight mt-4 ${n.title ? 'text-txt' : 'text-text3'}">${E(n.title || 'Tanpa judul')}</h2>
        <div class="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-text3 mt-2">
          <span>Dibuat ${E(CN.fmtDateTime(n.createdAt))}</span><span>Dihapus ${E(CN.fmtDateTime(n.deletedAt || n.updatedAt))}</span>
        </div>
        <div class="text-[11.5px] text-text2 mt-2">${check.total ? `${check.done}/${check.total} tugas selesai · ` : ''}${n.wordCount || CN.countWords(n.plainText)} kata</div>
        <div class="h-px" style="background:var(--border);margin:20px 0"></div>
        <div class="prose-note text-[15px] leading-[1.7] text-txt" style="font-family:${n.font === 'serif' ? 'var(--font-serif)' : n.font === 'mono' ? 'var(--font-mono)' : 'var(--font-ui)'}">${CN.cleanHtml(n.content)}</div>
        <div class="text-[11px] text-text3 mt-8 pt-4" style="border-top:1px solid var(--border)">Terakhir diubah ${E(CN.fmtDateTime(n.updatedAt))}</div>
      </div>`,
      bottom: `<div style="flex:0 0 auto;background:var(--surface);border-top:1px solid var(--border);padding:12px 16px;display:flex;gap:8px">
        ${CN.btn('Pulihkan', 'preview-restore', 'primary')}${CN.btn('Hapus permanen', 'preview-delete', 'danger')}
      </div>`,
    };
  };
})();
