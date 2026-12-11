/* ============================================================
   editor.js — editor blok lengkap (port dari EditorScreen.kt)
   11 jenis blok, mark inline, undo/redo, autosave, revisi,
   pencarian dalam catatan, gambar, gambar tangan, audio, tabel.
   ============================================================ */
(function () {
  'use strict';
  const CN = (window.CN = window.CN || {});
  const E = CN.escapeHtml;
  const ED = (CN.Editor = {});

  const state = () => CN.state;
  const ed = () => state().editor;
  const settings = () => state().store.settings;
  const SAVE_DEBOUNCE_MS = 650;
  const REVISION_INTERVAL_MS = 4 * 60 * 1000;

  /* ---------------- lifecycle ---------------- */
  ED.open = function (note) {
    state().editor = {
      note: JSON.parse(JSON.stringify(note)),
      blocks: CN.parseHtml(note.content),
      title: note.title || '',
      tags: (note.tags || []).slice(),
      undo: [], redo: [],
      saveStatus: 'saved', lastRevisionAt: Date.now(),
      showFind: false, find: '', findIndex: 0, findMatches: [],
      focusMode: false, activeBlock: null, savedRange: null,
      lastEditable: null, lastSel: null,
      timer: null, leaving: false,
    };
  };

  function snapshot() {
    const e = ed();
    e.undo.push({ blocks: JSON.parse(JSON.stringify(e.blocks)), title: e.title, tags: e.tags.slice() });
    if (e.undo.length > 40) e.undo.shift();
    e.redo = [];
  }
  ED.snapshot = snapshot;

  function updateStatus() {
    const e = ed();
    if (!e) return;
    const text = e.saveStatus === 'saved' ? 'Tersimpan' : e.saveStatus === 'saving' ? 'Menyimpan…' : 'Gagal menyimpan';
    const box = document.querySelector('[data-role="save-indicator"]');
    const label = document.querySelector('[data-role="save-status"]');
    if (box) box.className = `save-indicator ${e.saveStatus === 'saved' ? '' : e.saveStatus}`;
    if (label) label.textContent = text;
  }
  ED.markDirty = function () {
    const e = ed();
    if (!e) return;
    e.saveStatus = 'saving';
    updateStatus();
    clearTimeout(e.timer);
    e.timer = setTimeout(() => ED.save(true), SAVE_DEBOUNCE_MS);
  };
  ED.save = function (silent) {
    const e = ed();
    if (!e || e.leaving) return;
    clearTimeout(e.timer);
    const note = e.note;
    note.title = e.title;
    note.content = CN.serializeBlocks(e.blocks);
    note.plainText = CN.blocksToText(e.blocks);
    note.wordCount = CN.countWords(note.plainText);
    note.updatedAt = Date.now();
    note.tags = e.tags.slice();
    const store = state().store;
    const i = store.notes.findIndex(n => n.id === note.id);
    if (i >= 0) store.notes[i] = note; else store.notes.push(note);
    const ok = CN.persist();
    e.saveStatus = ok ? 'saved' : 'error';
    if (!silent && ok) CN.toast('Catatan disimpan', 'success');
    if (Date.now() - e.lastRevisionAt > REVISION_INTERVAL_MS && (note.content.trim() || e.title.trim())) {
      store.revisions.push({ id: CN.uid(), noteId: note.id, title: note.title, content: note.content, plainText: note.plainText, wordCount: note.wordCount, createdAt: Date.now() });
      const byNote = new Map();
      store.revisions.forEach(r => { if (!byNote.has(r.noteId)) byNote.set(r.noteId, []); byNote.get(r.noteId).push(r); });
      store.revisions = Array.from(byNote.values()).flatMap(list => list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)).slice(-24));
      e.lastRevisionAt = Date.now();
      CN.persist();
    }
    updateStatus();
    if (CN.Sync && CN.Sync.schedule) CN.Sync.schedule();
  };
  ED.flush = function () {
    const e = ed();
    if (!e) return;
    clearTimeout(e.timer);
    if (e.saveStatus === 'saving' || e.dirty) ED.save(true);
  };

  /* ---------------- caret ---------------- */
  function caretOffset(el) {
    try {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return (el.textContent || '').length;
      const r = sel.getRangeAt(0).cloneRange();
      r.selectNodeContents(el);
      r.setEnd(sel.getRangeAt(0).endContainer, sel.getRangeAt(0).endOffset);
      return r.toString().length;
    } catch (_) { return (el.textContent || '').length; }
  }
  function locate(el, offset) {
    let left = offset;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
    while (walker.nextNode()) {
      const t = walker.currentNode;
      if (left <= t.length) return { node: t, offset: Math.min(left, t.length) };
      left -= t.length;
    }
    const walker2 = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
    let last = null; while (walker2.nextNode()) last = walker2.currentNode;
    return last ? { node: last, offset: last.length } : { node: el, offset: 0 };
  }
  function setCaret(el, offset) {
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (!sel) return;
    const p = locate(el, offset);
    const range = document.createRange();
    try { range.setStart(p.node, p.offset); range.collapse(true); sel.removeAllRanges(); sel.addRange(range); } catch (_) {}
  }
  function selectRange(el, start, end) {
    if (!el) return false;
    el.focus();
    const sel = window.getSelection();
    if (!sel) return false;
    const a = locate(el, Math.min(start, end)), b = locate(el, Math.max(start, end));
    try {
      const range = document.createRange();
      range.setStart(a.node, a.offset); range.setEnd(b.node, b.offset);
      sel.removeAllRanges(); sel.addRange(range);
      return true;
    } catch (_) { return false; }
  }
  function textOffset(el, node, offset) {
    try {
      const r = document.createRange();
      r.selectNodeContents(el);
      r.setEnd(node, offset);
      return r.toString().length;
    } catch (_) { return (el.textContent || '').length; }
  }
  function captureSel(el) {
    const sel = window.getSelection();
    let start = (el.textContent || '').length, end = start;
    if (sel && sel.rangeCount) {
      const r = sel.getRangeAt(0);
      start = textOffset(el, r.startContainer, r.startOffset);
      end = textOffset(el, r.endContainer, r.endOffset);
    }
    return { block: el.dataset.block, item: el.dataset.item || null, start, end };
  }
  function restoreSel(m) {
    if (!m) return false;
    const el = m.item ? itemEl(m.block, m.item) : blockEl(m.block);
    if (!el) return false;
    return selectRange(el, m.start, m.end);
  }
  ED.restoreSaved = function () {
    const e = ed();
    if (!e || !e.savedSel) return document.activeElement;
    restoreSel(e.savedSel);
    e.savedSel = null;
    return document.activeElement;
  };
  function blockEl(id) { return document.querySelector(`[data-block="${id}"]`); }
  function itemEl(blockId, itemId) { return document.querySelector(`[data-item="${itemId}"]`); }
  function findBlock(id) { return ed().blocks.find(b => b.id === id); }

  ED.focus = function (blockId, itemId, offset = 0) {
    const el = itemId ? itemEl(blockId, itemId) : (blockEl(blockId) || document.querySelector(`[data-block="${blockId}"] [data-role="item-text"]`));
    setCaret(el, offset);
    setTimeout(() => ED.ensureCaretVisible(), 0);
  };

  /* Geser area editor agar kursor yang sedang menulis (teks panjang)
     tidak tertutup di bawah / di atas. */
  ED.ensureCaretVisible = function () {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const container = document.querySelector('[data-role="editor-scroll"]');
    if (!container) return;
    const range = sel.getRangeAt(0).cloneRange();
    range.collapse(false);
    let rect = null;
    try { rect = range.getBoundingClientRect ? range.getBoundingClientRect() : null; } catch (_) {}
    if (!rect || (!rect.height && !rect.width && !rect.top && !rect.bottom)) {
      try {
        const rects = range.getClientRects ? range.getClientRects() : [];
        rect = rects && rects.length ? rects[rects.length - 1] : rect;
      } catch (_) {}
    }
    if (!rect || (!rect.height && !rect.top && !rect.bottom && !rect.width)) return;
    const box = container.getBoundingClientRect();
    const padTop = 18, padBottom = 30;
    if (rect.bottom > box.bottom - padBottom) {
      container.scrollTop += Math.ceil(rect.bottom - (box.bottom - padBottom));
    } else if (rect.top < box.top + padTop) {
      container.scrollTop -= Math.ceil((box.top + padTop) - rect.top);
    }
  };

  /* ---------------- rendering ---------------- */
  function editableAttrs(b, role, placeholder = '', extraClass = '') {
    const s = settings();
    const font = b.font || s.editorFont;
    const family = font === 'serif' ? 'Georgia,serif' : font === 'mono' ? 'ui-monospace,Menlo,monospace' : 'var(--font-ui)';
    return `contenteditable="true" spellcheck="${!!s.spellcheck}" data-role="${role}" data-block="${b.id}" class="editable leading-[1.5] w-full ${extraClass}" style="font-family:${family};font-size:${s.fontSize}px" ${placeholder ? `data-placeholder="${E(placeholder)}"` : ''}`;
  }
  function blockMenu(b) {
    return `<button type="button" data-action="block-menu" data-id="${b.id}" class="absolute -right-1 -top-2 opacity-0 group-hover/blk:opacity-100 focus:opacity-100 icon-btn w-7 h-7 bg-surface2 text-text3 shadow-card" aria-label="Menu blok">${CN.icon('moreHoriz', 15)}</button>`;
  }
  function textBlockHtml(b) {
    const s = settings();
    const base = s.fontSize;
    let cls = 'relative group/blk py-0.5', style = '';
    if (b.kind === 'heading') {
      const size = base + [8, 4, 1][CN.clamp((b.level || 1) - 1, 0, 2)];
      style = `font-size:${size}px;font-weight:800`;
      cls += ' mt-3';
    } else if (b.kind === 'quote') {
      cls += ' border-l-[3px] pl-3 italic my-1';
      style = 'border-color:var(--accent);color:var(--text2)';
    } else if (b.kind === 'code') {
      cls += ' rounded-rsm px-3 py-2 my-1';
      style = 'background:var(--surface2);font-family:ui-monospace,Menlo,monospace;font-size:13px;white-space:pre-wrap';
    }
    if (b.align === 1) style += ';text-align:center';
    if (b.align === 2) style += ';text-align:right';
    const role = b.kind === 'code' ? 'block-code' : 'block-text';
    return `<div class="${cls}" ${style ? `style="${style}"` : ''}>${blockMenu(b)}
      <div ${editableAttrs(b, role, b.kind === 'paragraph' ? 'Tulis sesuatu…' : '')} style="${style};${b.kind === 'code' ? 'font-family:ui-monospace,Menlo,monospace;font-size:13px;white-space:pre-wrap' : ''}">${CN.inlineHtml(b.text, b.marks)}</div>
    </div>`;
  }
  function listItemsHtml(b) {
    const check = b.kind === 'checklist';
    const ordered = b.kind === 'numbered';
    return b.items.map((item, i) => `<div class="flex items-start gap-2.5 py-1 group/blk relative">
      ${check ? `<button type="button" data-action="toggle-check" data-id="${b.id}" data-item="${item.id}" class="mt-[5px] w-[19px] h-[19px] rounded-full border-2 shrink-0 flex items-center justify-center transition ${item.done ? 'border-accent bg-accent text-white' : 'border-lineStrong text-transparent'}" aria-label="Centang tugas">${CN.icon('check', 12)}</button>`
        : `<span class="w-5 text-[13px] text-text2 shrink-0 text-right mt-[4px]">${ordered ? `${i + 1}.` : '•'}</span>`}
      <div ${editableAttrs(Object.assign({}, b, { font: b.font }), 'item-text', 'Daftar item', `flex-1 ${item.done && check ? 'line-through opacity-60' : ''}`)} data-item="${item.id}">${CN.inlineHtml(item.text, item.marks)}</div>
      <button type="button" data-action="remove-item" data-id="${b.id}" data-item="${item.id}" class="icon-btn w-6 h-6 text-text3 opacity-0 group-hover/blk:opacity-100 shrink-0" aria-label="Hapus item">${CN.icon('x', 14)}</button>
    </div>`).join('') + `<button type="button" data-action="add-item" data-id="${b.id}" class="ml-8 mt-1 text-[11.5px] font-semibold text-text3 hover:text-accent flex items-center gap-1">${CN.icon('plus', 13)} Tambah item</button>`;
  }
  function blockHtml(b) {
    switch (b.kind) {
      case 'paragraph': case 'heading': case 'quote': case 'code': return textBlockHtml(b);
      case 'checklist': case 'bullet': case 'numbered':
        return `<div class="relative group/blk my-1">${blockMenu(b)}${listItemsHtml(b)}</div>`;
      case 'divider':
        return `<div class="relative group/blk py-3">${blockMenu(b)}<div class="h-px bg-line"></div></div>`;
      case 'image':
        return `<figure class="relative group/blk my-2" data-figure="${b.id}">
          ${blockMenu(b)}
          <button type="button" data-action="image-options" data-id="${b.id}" class="w-full block">
            <img src="${E(CN.mediaSrc(b.src))}" alt="${E(b.alt)}" class="rounded-rsm max-w-full" style="width:${b.widthPct}%" />
          </button>
          ${b.drawing ? `<span class="absolute bottom-2 left-2 chip !text-[9px] bg-surface2/90 text-text2">Gambar tangan</span>` : ''}
        </figure>`;
      case 'audio': {
        const src = CN.mediaSrc(b.src);
        return `<div class="relative group/blk flex items-center gap-3 rounded-rsm border border-line bg-surface2 px-3 py-2.5 my-2">
          ${blockMenu(b)}
          <span class="w-8 h-8 rounded-full flex items-center justify-center" style="background:var(--accentSofter);color:var(--accent)">${CN.icon('mic', 16)}</span>
          <span class="flex-1 text-[13px] font-semibold text-txt">Rekaman audio</span>
          <button type="button" data-action="audio-play" data-id="${b.id}" class="icon-btn w-8 h-8 text-accent" aria-label="Putar">${CN.icon('play', 17)}</button>
          <button type="button" data-action="remove-block" data-id="${b.id}" class="icon-btn w-8 h-8 text-text3" aria-label="Hapus">${CN.icon('trash', 16)}</button>
          <audio data-audio="${b.id}" src="${E(src)}" preload="metadata" class="hidden"></audio>
        </div>`;
      }
      case 'table': {
        const rows = b.rows.map((row, r) => `<tr>${row.map((cell, c) => `<td contenteditable="true" data-role="cell" data-id="${b.id}" data-r="${r}" data-c="${c}" class="border border-line px-2 py-1.5 text-[12.5px] min-w-[70px] outline-none ${b.header && r === 0 ? 'bg-surface2 font-bold' : ''}">${E(cell)}</td>`).join('')}</tr>`).join('');
        return `<div class="relative group/blk overflow-x-auto my-2">${blockMenu(b)}<table class="border-collapse text-txt"><tbody>${rows}</tbody></table></div>`;
      }
      default: return '';
    }
  }

  ED.render = function (st) {
    const e = st.editor;
    if (!e) return { appbar: '', body: '', bottom: '' };
    const note = e.note;
    const s = st.store.settings;
    const folder = st.store.categories.find(c => c.id === note.categoryId);
    const statusColor = e.saveStatus === 'saved' ? 'var(--success)' : e.saveStatus === 'saving' ? 'var(--warn)' : 'var(--danger)';
    const statusText = e.saveStatus === 'saved' ? 'Tersimpan' : e.saveStatus === 'saving' ? 'Menyimpan…' : 'Gagal menyimpan';
    const styleFont = note.font === 'serif' ? 'Georgia,serif' : note.font === 'mono' ? 'ui-monospace,Menlo,monospace' : 'var(--font-ui)';
    const paperClass = note.paper === 'lines' ? 'paper-lines' : note.paper === 'grid' ? 'paper-grid' : note.paper === 'dots' ? 'paper-dots' : '';
    const text = note.plainText || CN.blocksToText(e.blocks);
    const words = CN.countWords(text), chars = text.length, minutes = Math.max(1, Math.ceil(words / 200));

    const statusClass = e.saveStatus === 'saved' ? '' : e.saveStatus === 'saving' ? 'saving' : 'error';
    const appbar = `<header class="appbar"><div class="appbar-inner editor-appbar">
      <button type="button" class="icon-btn" data-action="editor-back" aria-label="Kembali">${CN.icon('chevronLeft', 22)}</button>
      <div class="appbar-main">
        <span class="appbar-kicker">Catatan</span>
        <span class="save-indicator ${statusClass}" data-role="save-indicator"><span class="save-dot"></span><span data-role="save-status">${statusText}</span></span>
      </div>
      <div class="appbar-actions">
        <button type="button" class="icon-btn" data-action="find-toggle" title="Cari dalam catatan" aria-label="Cari dalam catatan">${CN.icon('search', 19)}</button>
        <button type="button" class="icon-btn${e.focusMode ? ' active' : ''}" data-action="focus-toggle" title="Mode fokus" aria-label="Mode fokus">${CN.icon('scan', 19)}</button>
        <button type="button" class="icon-btn${note.isPinned ? ' active' : ''}" data-action="editor-pin" title="Sematkan" aria-label="Sematkan">${CN.icon(note.isPinned ? 'pinFill' : 'pin', 19)}</button>
        <button type="button" class="icon-btn${note.isFavorite ? ' active' : ''}" data-action="editor-favorite" title="Favorit" aria-label="Favorit">${CN.icon(note.isFavorite ? 'starFill' : 'star', 19)}</button>
        <button type="button" class="icon-btn" data-action="note-menu" aria-label="Opsi catatan">${CN.icon('more', 20)}</button>
      </div>
    </div></header>`;

    const locked = note.isLocked ? `<div class="mx-3 mt-3 card px-3.5 py-2.5 flex items-center gap-3" style="background:var(--dangerSoft)">
      <span class="text-danger">${CN.icon('lock', 17)}</span><span class="flex-1 text-[12.5px] font-semibold text-txt">Catatan dikunci · hanya baca</span>
      <button type="button" data-action="editor-unlock" class="text-[12px] font-bold text-accent">Buka kunci</button>
    </div>` : '';

    const findBar = e.showFind ? `<div class="shrink-0 px-3 py-2 border-b border-line bg-surface2 flex items-center gap-2">
      ${CN.icon('search', 16, 'text-text3')}
      <input data-role="find-input" value="${E(e.find)}" placeholder="Cari dalam catatan…" class="flex-1 bg-transparent outline-none text-[13px] text-txt placeholder:text-text3" />
      <span class="text-[11px] text-text2 tabular-nums">${e.findMatches.length ? `${e.findIndex + 1}/${e.findMatches.length}` : '0/0'}</span>
      <button type="button" data-action="find-prev" class="icon-btn w-7 h-7 text-text2">${CN.icon('chevronUp', 16)}</button>
      <button type="button" data-action="find-next" class="icon-btn w-7 h-7 text-text2">${CN.icon('chevronDown', 16)}</button>
      <button type="button" data-action="find-close" class="icon-btn w-7 h-7 text-text2">${CN.icon('x', 16)}</button>
    </div>` : '';

    const meta = `<div class="flex flex-wrap items-center gap-2 px-4 pt-3">
      <button type="button" data-action="move-note" class="chip bg-surface2 border border-line text-text2">${folder ? `<span class="w-2 h-2 rounded-full" style="background:${folder.color}"></span>${E(folder.name)}` : `${CN.icon('folder', 13)}Tanpa folder`}</button>
      <span class="text-[11px] text-text3">${E(CN.relativeTime(note.updatedAt))}</span>
    </div>`;

    const tags = `<div class="flex flex-wrap items-center gap-1.5 px-4 pt-2.5">
      ${e.tags.map(t => `<span class="chip bg-accentSofter text-accent !text-[11px]">#${E(t)} <button type="button" data-action="remove-tag" data-value="${E(t)}" class="opacity-60 hover:opacity-100">${CN.icon('x', 11)}</button></span>`).join('')}
      <button type="button" data-action="edit-tags" class="chip bg-surface2 border border-line text-text2 !text-[11px]">${CN.icon('plus', 12)}+ Tambah tag</button>
    </div>`;

    const toolbar1 = [
      ['undo', 'Undo', 'undo'], ['redo', 'Redo', 'redo'], ['style', 'Gaya', 'type'],
      ['bold', 'Tebal', 'bold'], ['italic', 'Miring', 'italic'], ['underline', 'Garis bawah', 'underline'],
      ['strike', 'Coret', 'strike'], ['color', 'Warna teks', 'palette'], ['highlight', 'Sorot', 'highlighter'], ['clear', 'Hapus format', 'eraser'],
    ].map(([op, title, ic]) => `<button type="button" data-action="format" data-op="${op}" title="${title}" class="icon-btn w-8 h-8 text-text2 hover:text-accent">${CN.icon(ic, 17)}</button>`).join('');
    const toolbar2 = [
      ['checklist', 'Checklist', 'checklist'], ['bullet', 'Daftar', 'list'], ['numbered', 'Daftar angka', 'listOrdered'],
      ['link', 'Tautan', 'link'], ['image', 'Gambar', 'image'], ['drawing', 'Gambar tangan', 'pen'],
      ['audio', 'Rekaman audio', 'mic'], ['table', 'Tabel', 'table'], ['quote', 'Kutipan', 'quote'],
      ['code', 'Monospace', 'code'], ['divider', 'Garis', 'minus'], ['more', 'Alat lain', 'moreHoriz'],
    ].map(([op, title, ic]) => `<button type="button" data-action="insert" data-op="${op}" title="${title}" class="icon-btn w-8 h-8 text-text2 hover:text-accent">${CN.icon(ic, 17)}</button>`).join('');

    const body = `${findBar}${locked}
      <div class="flex-1 overflow-y-auto scroll-thin ${e.focusMode ? 'pb-2' : ''}" data-role="editor-scroll">
        ${meta}${tags}
        <div class="mx-3 my-3 rounded-rlg p-4 sm:p-5 ${paperClass}" style="background:${note.color ? CN.hexToRgba(note.color, .12) : 'var(--surface)'}" data-role="paper">
          <div contenteditable="true" data-role="editor-title" data-placeholder="Judul catatan" spellcheck="${!!s.spellcheck}" class="editable text-txt font-extrabold leading-tight mb-3" style="font-size:27px;font-family:${styleFont}">${E(note.title)}</div>
          <div data-role="blocks" class="relative">${e.blocks.map(blockHtml).join('')}</div>
          <button type="button" data-action="add-block" class="mt-2 w-full h-14 rounded-rsm border border-dashed border-line text-text3 hover:text-accent hover:border-accent flex items-center justify-center gap-2 text-[12px] font-semibold">${CN.icon('plus', 16)} Tambah blok</button>
        </div>
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-4 text-[11px] text-text3">
          <span>${words} kata · ${chars} karakter · ${minutes} mnt baca</span>
          <button type="button" data-action="note-info" class="font-semibold text-accent">Info</button>
          <span class="ml-auto">${E(CN.fmtDateTime(note.updatedAt))}</span>
        </div>
      </div>`;

    const bottom = e.focusMode ? '' : `<div class="shrink-0 bg-surface border-t border-line">
      <div class="no-scrollbar flex gap-0.5 overflow-x-auto px-2 py-1.5">${toolbar1}</div>
      <div class="no-scrollbar flex gap-0.5 overflow-x-auto px-2 py-1.5 border-t border-line">${toolbar2}</div>
    </div>`;
    return { appbar, body, bottom };
  };

  /* ---------------- sinkronisasi DOM -> model ---------------- */
  ED.syncFromDom = function (el) {
    const e = ed();
    if (!el || !e) return;
    const role = el.dataset.role;
    if (role === 'editor-title') {
      e.title = el.textContent || '';
      ED.markDirty();
      return;
    }
    const b = findBlock(el.dataset.block);
    if (!b) return;
    if (role === 'editor-title') return;
    const parsed = CN.parseInline(el);
    if (el.dataset.item) {
      const item = b.items && b.items.find(i => i.id === el.dataset.item);
      if (item) { item.text = parsed.text; item.marks = parsed.marks; }
    } else if (role === 'block-code') {
      b.text = el.textContent || '';
    } else {
      b.text = parsed.text; b.marks = parsed.marks;
    }
    ED.markDirty();
  };
  ED.syncCell = function (el) {
    const b = findBlock(el.dataset.id);
    if (!b || !b.rows) return;
    const r = +el.dataset.r, c = +el.dataset.c;
    if (b.rows[r] && c < b.rows[r].length) { b.rows[r][c] = el.textContent || ''; ED.markDirty(); }
  };

  /* ---------------- operasi blok ---------------- */
  function afterStructure(blockId, itemId, offset) {
    CN.render();
    if (blockId) setTimeout(() => ED.focus(blockId, itemId, offset || 0), 0);
    ED.markDirty();
  }
  ED.addBlock = function (kind, afterId, o = {}) {
    snapshot();
    const e = ed();
    const b = CN.block(kind || 'paragraph', o);
    const i = afterId ? e.blocks.findIndex(x => x.id === afterId) : e.blocks.length - 1;
    e.blocks.splice(i + 1, 0, b);
    afterStructure(b.id, b.items ? b.items[0].id : null, 0);
    return b;
  };
  ED.removeBlock = function (id) {
    const e = ed();
    const i = e.blocks.findIndex(b => b.id === id);
    if (i < 0) return;
    snapshot();
    const prev = e.blocks[i - 1], next = e.blocks[i + 1];
    e.blocks.splice(i, 1);
    if (!e.blocks.length) e.blocks.push(CN.block('paragraph'));
    const target = prev || next || e.blocks[0];
    afterStructure(target.id, target.items ? target.items[0].id : null, target.items ? 0 : (target.text || '').length);
  };
  ED.duplicateBlock = function (id) {
    const e = ed(), i = e.blocks.findIndex(b => b.id === id);
    if (i < 0) return;
    snapshot();
    const copy = CN.cloneBlock(e.blocks[i]);
    e.blocks.splice(i + 1, 0, copy);
    afterStructure(copy.id, copy.items ? copy.items[0].id : null, 0);
  };
  ED.moveBlock = function (id, dir) {
    const e = ed(), i = e.blocks.findIndex(b => b.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= e.blocks.length) return;
    snapshot();
    [e.blocks[i], e.blocks[j]] = [e.blocks[j], e.blocks[i]];
    afterStructure(id, null, 0);
  };
  ED.addItem = function (blockId, afterItemId) {
    const e = ed(), b = findBlock(blockId);
    if (!b || !b.items) return;
    snapshot();
    const item = { id: CN.uid(), text: '', done: false, marks: [] };
    const i = afterItemId ? b.items.findIndex(x => x.id === afterItemId) : b.items.length - 1;
    b.items.splice(i + 1, 0, item);
    if (settings().moveChecked && b.kind === 'checklist') b.items.sort((a, c) => (a.done ? 1 : 0) - (c.done ? 1 : 0));
    afterStructure(blockId, item.id, 0);
  };
  ED.removeItem = function (blockId, itemId) {
    const e = ed(), b = findBlock(blockId);
    if (!b || !b.items || b.items.length <= 1) { ED.removeBlock(blockId); return; }
    snapshot();
    const i = b.items.findIndex(x => x.id === itemId);
    b.items.splice(i, 1);
    afterStructure(blockId, b.items[Math.max(0, i - 1)].id, 999);
  };
  ED.toggleCheck = function (blockId, itemId) {
    const b = findBlock(blockId);
    const item = b && b.items && b.items.find(i => i.id === itemId);
    if (!item) return;
    snapshot();
    item.done = !item.done;
    CN.haptic(12);
    if (settings().moveChecked && b.kind === 'checklist') b.items.sort((a, c) => (a.done ? 1 : 0) - (c.done ? 1 : 0));
    afterStructure(blockId, item.id, 999);
  };
  ED.changeStyle = function (kind, level) {
    const e = ed();
    const source = document.activeElement;
    const fromDom = source && source.closest ? (source.closest('[data-block]') || {}).dataset?.block : null;
    const id = fromDom || e.activeBlock;
    const b = id ? findBlock(id) : null;
    if (!b) { CN.toast('Pilih paragraf terlebih dahulu'); return; }
    snapshot();
    const text = b.text || (b.items ? b.items.map(i => i.text).join(' ') : '');
    const marks = b.marks || [];
    const i = e.blocks.indexOf(b);
    const next = CN.block(kind, { text, marks, level, align: b.align || 0 });
    e.blocks[i] = next;
    afterStructure(next.id, null, text.length);
  };
  ED.setAlign = function (align) {
    const source = document.activeElement;
    const fromDom = source && source.closest ? (source.closest('[data-block]') || {}).dataset?.block : null;
    const id = fromDom || ed().activeBlock;
    const b = id ? findBlock(id) : null;
    if (!b || !('align' in b)) { CN.toast('Pilih paragraf terlebih dahulu'); return; }
    snapshot(); b.align = align; afterStructure(b.id, null, 999);
  };

  /* ---------------- keyboard ---------------- */
  ED.onKeydown = function (ev) {
    const e = ed();
    if (!e || !ev.target.closest) return;
    const el = ev.target;
    const role = el.dataset.role;
    const b = findBlock(el.dataset.block);
    if (!b) return;
    if (ev.key === 'Enter' && !ev.shiftKey && role !== 'cell') {
      ev.preventDefault();
      const offset = caretOffset(el);
      if (el.dataset.item) {
        ED.addItem(b.id, el.dataset.item);
        return;
      }
      if (settings().enterCreatesBlock) {
        snapshot();
        const text = b.text || '';
        const left = text.slice(0, offset), right = text.slice(offset);
        const originalMarks = (b.marks || []).slice();
        b.text = left;
        b.marks = originalMarks.filter(m => m.start < offset).map(m => ({ ...m, end: Math.min(m.end, offset) }));
        const rightMarks = originalMarks.filter(m => m.end > offset).map(m => ({ ...m, start: Math.max(0, m.start - offset), end: Math.min(m.end - offset, right.length) })).filter(m => m.end > m.start);
        const nb = CN.block('paragraph', { text: right, marks: rightMarks });
        e.blocks.splice(e.blocks.indexOf(b) + 1, 0, nb);
        afterStructure(nb.id, null, 0);
      } else {
        document.execCommand('insertLineBreak');
        ED.syncFromDom(el);
      }
      return;
    }
    if (ev.key === 'Backspace' && !(el.textContent || '').trim()) {
      if (el.dataset.item) { ev.preventDefault(); ED.removeItem(b.id, el.dataset.item); return; }
      if (e.blocks.length > 1) { ev.preventDefault(); ED.removeBlock(b.id); return; }
    }
    if (['ArrowUp', 'ArrowDown'].includes(ev.key) && el.dataset.item && b.items) {
      const i = b.items.findIndex(x => x.id === el.dataset.item);
      const j = i + (ev.key === 'ArrowUp' ? -1 : 1);
      if (b.items[j]) { ev.preventDefault(); ED.focus(b.id, b.items[j].id, 999); }
    }
  };

  /* ---------------- format ---------------- */
  /* Kembalikan fokus + seleksi terakhir ke elemen editable sebelum
     menjalankan perintah format (toolbar sempat mengambil fokus). */
  function restoreEditing() {
    const e = ed();
    if (!e) return null;
    let editable = e.lastEditable && document.contains(e.lastEditable) ? e.lastEditable : null;
    const active = document.activeElement;
    if (active && active.dataset && active.dataset.role) editable = active;
    if (!editable && e.activeBlock) {
      const b = blockEl(e.activeBlock);
      editable = b ? (b.matches('[data-role]') ? b : b.querySelector('[data-role]')) : null;
    }
    if (!editable) return null;
    editable.focus({ preventScroll: true });
    if (e.lastSel && editable.contains(e.lastSel.startContainer)) {
      try {
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(e.lastSel);
      } catch (_) {}
    } else if (e.savedSel) {
      /* Seleksi berbasis offset — tetap valid walau DOM sempat di-render ulang
         (mis. saat modal warna dibuka). */
      if (restoreSel(e.savedSel)) e.savedSel = null;
    }
    return editable;
  }

  ED.format = function (op, value) {
    const e = ed();
    if (!e) return;
    if (e.note.isLocked) { CN.toast('Catatan dikunci · hanya baca', 'warn'); return; }

    if (op === 'undo') {
      if (!e.undo.length) return;
      e.redo.push({ blocks: JSON.parse(JSON.stringify(e.blocks)), title: e.title, tags: e.tags.slice() });
      const s = e.undo.pop(); e.blocks = s.blocks; e.title = s.title; e.tags = s.tags;
      CN.render(); ED.markDirty(); return;
    }
    if (op === 'redo') {
      if (!e.redo.length) return;
      e.undo.push({ blocks: JSON.parse(JSON.stringify(e.blocks)), title: e.title, tags: e.tags.slice() });
      const s = e.redo.pop(); e.blocks = s.blocks; e.title = s.title; e.tags = s.tags;
      CN.render(); ED.markDirty(); return;
    }
    if (op === 'style') {
      const editable = restoreEditing();
      if (editable && editable.dataset.block) e.activeBlock = editable.dataset.block;
      CN.showModal({ type: 'stylePicker' }); return;
    }
    /* `color` tanpa nilai = buka pemilih warna; dengan nilai = terapkan. */
    if (['image', 'drawing', 'audio', 'table', 'link'].includes(op) || (op === 'color' && !value)) {
      const editable = restoreEditing();
      if (editable) { e.savedSel = captureSel(editable); e.savedEl = editable; }
      if (op === 'image') { ED.pickImages(); return; }
      CN.showModal({ type: op }); return;
    }
    if (op === 'more') {
      const editable = restoreEditing();
      if (editable && editable.dataset.block) e.activeBlock = editable.dataset.block;
      CN.showModal({ type: 'moreTools' }); return;
    }

    const editable = restoreEditing();
    if (!editable) { CN.toast('Ketuk teks di catatan terlebih dahulu'); return; }
    snapshot();
    switch (op) {
      case 'bold': document.execCommand('bold'); break;
      case 'italic': document.execCommand('italic'); break;
      case 'underline': document.execCommand('underline'); break;
      case 'strike': document.execCommand('strikeThrough'); break;
      case 'highlight': document.execCommand('hiliteColor', false, value || '#fef08a'); break;
      case 'color': document.execCommand('foreColor', false, value || '#111827'); break;
      case 'clear': document.execCommand('removeFormat'); break;
    }
    /* Jangan render ulang: simpan hasil DOM ke model, lalu autosave.
       Render ulang di sini yang membuat fokus/kursor hilang. */
    ED.syncFromDom(editable);
    ED.markDirty();
    if (e.lastEditable) setTimeout(() => ED.ensureCaretVisible(), 0);
  };

  /* ---------------- pencarian dalam catatan ---------------- */
  ED.updateFind = function (query) {
    const e = ed();
    e.find = query;
    e.findMatches = [];
    e.findIndex = 0;
    if (query && query.length >= 2) {
      const q = query.toLowerCase();
      e.blocks.forEach(b => {
        const texts = b.items ? b.items.map(i => ({ text: i.text, item: i.id })) : [{ text: b.text, item: null }];
        texts.forEach(t => {
          const lower = (t.text || '').toLowerCase();
          let i = 0;
          while ((i = lower.indexOf(q, i)) !== -1) { e.findMatches.push({ block: b.id, item: t.item, start: i, end: i + q.length }); i += q.length; }
        });
      });
    }
    CN.render();
    setTimeout(() => { const input = document.querySelector('[data-role="find-input"]'); if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); } }, 0);
    if (e.findMatches.length) ED.goFind(0);
  };
  ED.goFind = function (index) {
    const e = ed();
    if (!e.findMatches.length) return;
    e.findIndex = (index + e.findMatches.length) % e.findMatches.length;
    const m = e.findMatches[e.findIndex];
    const el = m.item ? itemEl(m.block, m.item) : blockEl(m.block);
    if (!el) return;
    const nodes = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
    let count = 0, startNode = null, startOff = 0, endNode = null, endOff = 0;
    while (walker.nextNode()) {
      const node = walker.currentNode, len = node.length;
      if (!startNode && count + len > m.start) { startNode = node; startOff = m.start - count; }
      if (startNode && count + len >= m.end) { endNode = node; endOff = m.end - count; break; }
      count += len;
    }
    if (startNode && endNode) {
      const range = document.createRange();
      range.setStart(startNode, startOff); range.setEnd(endNode, endOff);
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    }
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    CN.render();
    setTimeout(() => { const input = document.querySelector('[data-role="find-input"]'); if (input) input.focus(); }, 0);
  };

  /* ---------------- media ---------------- */
  ED.pickImages = function () {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/*'; input.multiple = true;
    input.onchange = async () => {
      const files = Array.from(input.files || []);
      if (!files.length) { state().modal = null; CN.render(); return; }
      CN.toast('Memproses gambar…');
      const urls = [];
      for (const f of files) { try { urls.push(await CN.compressImage(f)); } catch (_) {} }
      state().modal = null;
      ED.insertImages(urls);
    };
    input.click();
  };
  ED.insertImages = function (urls) {
    if (!urls.length) return;
    snapshot();
    const e = ed();
    e.savedSel = null;
    urls.forEach((src, i) => e.blocks.push(CN.block('image', { src, alt: 'Gambar catatan' })));
    CN.render(); ED.markDirty();
    CN.toast(`${urls.length} gambar ditambahkan`, 'success');
  };
  ED.insertAudio = function (dataUrl) {
    snapshot();
    const e = ed();
    e.savedSel = null;
    e.blocks.push(CN.block('audio', { src: dataUrl }));
    CN.render(); ED.markDirty();
  };
  ED.createTable = function (rows, cols, header) {
    snapshot();
    const e = ed();
    e.savedSel = null;
    const grid = Array.from({ length: CN.clamp(rows, 1, 12) }, () => Array.from({ length: CN.clamp(cols, 1, 8) }, () => ''));
    e.blocks.push(CN.block('table', { rows: grid, header }));
    state().modal = null; CN.render(); ED.markDirty();
  };
  ED.updateImage = function (id, patch) {
    const b = findBlock(id);
    if (!b) return;
    snapshot();
    Object.assign(b, patch);
    CN.render(); ED.markDirty();
  };

  /* ---------------- gambar tangan (canvas) ---------------- */
  const draw = { tool: 'pen', color: '#111827', size: 4, history: [], drawing: false, last: null };
  CN.drawState = draw;
  ED.drawingModal = function () {
    const tools = [['pen', 'Pena', 'pen'], ['marker', 'Marker', 'highlighter'], ['eraser', 'Penghapus', 'eraser']];
    return `<div class="fixed inset-0 z-[210] flex items-center justify-center p-3 anim-fade">
      <div class="absolute inset-0 bg-[color:var(--scrim)]" data-action="draw-close"></div>
      <div class="relative w-full max-w-[720px] rounded-r-[22px] bg-surface border border-line shadow-pop flex flex-col max-h-[94vh]">
        <div class="flex items-center gap-2 px-4 py-3 border-b border-line">
          <div class="flex-1 text-[15px] font-bold text-txt">Gambar tangan</div>
          <button type="button" data-action="draw-undo" class="icon-btn w-8 h-8 text-text2" title="Urungkan">${CN.icon('undo', 17)}</button>
          <button type="button" data-action="draw-clear" class="icon-btn w-8 h-8 text-danger" title="Hapus kanvas">${CN.icon('trash', 17)}</button>
          <button type="button" data-action="draw-close" class="icon-btn w-8 h-8 text-text2">${CN.icon('x', 18)}</button>
        </div>
        <div class="px-4 py-3 flex flex-wrap items-center gap-3 border-b border-line">
          <div class="segment">${tools.map(t => `<button type="button" data-action="draw-tool" data-value="${t[0]}" data-active="${draw.tool === t[0]}">${CN.icon(t[2], 14)} ${t[1]}</button>`).join('')}</div>
          <div class="flex gap-1.5">${CN.DRAW_COLORS.map(c => `<button type="button" data-action="draw-color" data-value="${c}" class="press rounded-full w-6 h-6" style="background:${c};box-shadow:${draw.color === c ? '0 0 0 2px var(--surface),0 0 0 4px var(--accent)' : 'inset 0 0 0 1px rgba(0,0,0,.15)'}"></button>`).join('')}</div>
          <div class="flex gap-1.5">${[2, 4, 8, 14].map(z => `<button type="button" data-action="draw-size" data-value="${z}" class="press rounded-rsm w-8 h-8 text-[11px] font-bold border ${draw.size === z ? 'bg-accent text-[color:var(--accentFg)] border-accent' : 'bg-surface2 text-text2 border-line'}">${z}</button>`).join('')}</div>
        </div>
        <div class="p-4 bg-surface2"><canvas data-role="draw-canvas" width="1000" height="700" class="w-full bg-white rounded-rsm touch-none" style="aspect-ratio:10/7"></canvas></div>
        <div class="px-4 py-3 border-t border-line flex justify-end gap-2">${CN.btn('Batal', 'draw-close')}${CN.btn('Sisipkan', 'draw-save', 'primary')}</div>
      </div>
    </div>`;
  };
  ED.refreshDrawToolbar = function () {
    document.querySelectorAll('[data-action="draw-tool"]').forEach(b => { const on = b.dataset.value === draw.tool; b.dataset.active = on; b.className = `px-2 py-1.5 rounded-rsm text-[11.5px] font-semibold flex items-center gap-1 ${on ? 'bg-accent text-[color:var(--accentFg)]' : 'bg-surface2 text-text2'}`; });
    document.querySelectorAll('[data-action="draw-color"]').forEach(b => {
      const on = b.dataset.value === draw.color;
      b.style.boxShadow = on ? '0 0 0 2px var(--surface),0 0 0 4px var(--accent)' : 'inset 0 0 0 1px rgba(0,0,0,.15)';
    });
    document.querySelectorAll('[data-action="draw-size"]').forEach(b => {
      const on = +b.dataset.value === draw.size;
      b.className = `press rounded-rsm w-8 h-8 text-[11px] font-bold border ${on ? 'bg-accent text-[color:var(--accentFg)] border-accent' : 'bg-surface2 text-text2 border-line'}`;
    });
  };
  ED.mountDrawing = function () {
    const canvas = document.querySelector('[data-role="draw-canvas"]');
    if (!canvas || canvas.dataset.mounted) return;
    canvas.dataset.mounted = '1';
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const pushHistory = () => {
      draw.history.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
      if (draw.history.length > 20) draw.history.shift();
    };
    const pos = (ev) => {
      const r = canvas.getBoundingClientRect();
      return { x: (ev.clientX - r.left) * canvas.width / r.width, y: (ev.clientY - r.top) * canvas.height / r.height };
    };
    canvas.addEventListener('pointerdown', (ev) => {
      ev.preventDefault(); pushHistory(); draw.drawing = true; draw.last = pos(ev);
      canvas.setPointerCapture(ev.pointerId);
    });
    canvas.addEventListener('pointermove', (ev) => {
      if (!draw.drawing) return;
      const p = pos(ev);
      ctx.beginPath();
      ctx.moveTo(draw.last.x, draw.last.y); ctx.lineTo(p.x, p.y);
      ctx.globalCompositeOperation = draw.tool === 'eraser' ? 'destination-out' : 'source-over';
      ctx.globalAlpha = draw.tool === 'marker' ? .32 : 1;
      ctx.strokeStyle = draw.color;
      ctx.lineWidth = draw.size * (draw.tool === 'marker' ? 3 : draw.tool === 'eraser' ? 3 : 1) * 2;
      ctx.stroke();
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      draw.last = p;
    });
    const stop = () => { draw.drawing = false; };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);
    draw.undo = () => { const img = draw.history.pop(); if (img) ctx.putImageData(img, 0, 0); };
    draw.clear = () => { pushHistory(); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); };
    draw.toDataURL = () => canvas.toDataURL('image/png');
  };

  /* ---------------- audio ---------------- */
  const rec = { recorder: null, stream: null, chunks: [], timer: null, seconds: 0, url: '', playing: null };
  CN.recState = rec;
  ED.audioModal = function () {
    return `<div class="fixed inset-0 z-[210] flex items-center justify-center p-3 anim-fade">
      <div class="absolute inset-0 bg-[color:var(--scrim)]" data-action="audio-close"></div>
      <div class="relative w-full max-w-[420px] rounded-r-[22px] bg-surface border border-line shadow-pop p-5 text-center">
        <div class="flex items-center justify-between mb-4"><div class="text-[15px] font-bold text-txt">Rekaman audio</div><button type="button" data-action="audio-close" class="icon-btn w-8 h-8 text-text2">${CN.icon('x', 18)}</button></div>
        <div class="h-20 flex items-center justify-center gap-[3px]" data-role="audio-bars">
          ${Array.from({ length: 24 }, (_, i) => `<span class="w-[3px] rounded-full" style="height:${8 + (i % 5) * 7}px;background:var(--accent);opacity:${.35 + (i % 4) * .15}"></span>`).join('')}
        </div>
        <div class="text-[26px] font-bold tabular-nums text-txt my-2" data-role="audio-time">00:00</div>
        <div class="text-[11.5px] text-text3 mb-4">Maksimal 10 menit</div>
        <div class="flex justify-center gap-2">
          <button type="button" data-action="audio-toggle" class="press w-14 h-14 rounded-full flex items-center justify-center text-white" style="background:var(--accent)">${CN.icon('mic', 22)}</button>
        </div>
        <div class="mt-4 text-[11px] text-text3" data-role="audio-hint">Tekan mikrofon untuk mulai merekam</div>
        <div class="mt-4 flex justify-end gap-2">${CN.btn('Batal', 'audio-close')}${CN.btn('Sisipkan', 'audio-insert', 'primary')}</div>
      </div>
    </div>`;
  };
  ED.audioToggle = async function () {
    try {
      if (!rec.recorder) {
        rec.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mime = MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
        rec.recorder = new MediaRecorder(rec.stream, mime ? { mimeType: mime } : undefined);
        rec.chunks = []; rec.seconds = 0; rec.url = '';
        rec.recorder.ondataavailable = (e) => { if (e.data.size) rec.chunks.push(e.data); };
        rec.recorder.onstop = () => {
          const blob = new Blob(rec.chunks, { type: rec.recorder.mimeType || 'audio/webm' });
          const fr = new FileReader();
          fr.onload = () => { rec.url = fr.result; CN.render(); };
          fr.readAsDataURL(blob);
        };
        rec.recorder.start();
        rec.timer = setInterval(() => {
          rec.seconds++;
          const t = document.querySelector('[data-role="audio-time"]');
          if (t) t.textContent = CN.formatDuration(rec.seconds);
          if (rec.seconds >= 600) ED.audioStop();
        }, 1000);
      } else ED.audioStop();
      CN.render();
    } catch (err) { CN.toast('Izin mikrofon ditolak atau tidak tersedia', 'error'); }
  };
  ED.audioStop = function () {
    clearInterval(rec.timer); rec.timer = null;
    if (rec.recorder && rec.recorder.state !== 'inactive') rec.recorder.stop();
    if (rec.stream) rec.stream.getTracks().forEach(t => t.stop());
    rec.stream = null;
  };
  ED.audioClose = function () {
    ED.audioStop(); rec.recorder = null; rec.url = '';
    state().modal = null; CN.render();
  };
  ED.audioPlay = function (id) {
    const audio = document.querySelector(`[data-audio="${id}"]`);
    if (!audio) return;
    if (rec.playing && rec.playing !== audio) { rec.playing.pause(); rec.playing.currentTime = 0; }
    if (audio.paused) { audio.play().catch(() => CN.toast('Audio tidak dapat diputar', 'error')); rec.playing = audio; }
    else { audio.pause(); audio.currentTime = 0; rec.playing = null; }
  };
})();
