/* ============================================================
   core.js — data layer (port dari app/src/main/java/com/catatan/app/data)
   Model, blok editor, HtmlCodec, Query, penyimpanan, backup, format.
   Kontrak HTML & JSON sengaja dibuat sama persis dengan versi Android.
   ============================================================ */
(function () {
  'use strict';
  const CN = (window.CN = window.CN || {});

  /* ---------------- util dasar ---------------- */
  CN.uid = function () {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  };
  CN.now = () => Date.now();
  CN.clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  CN.escapeHtml = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  CN.escapeAttr = (s) => CN.escapeHtml(s);
  const ID_MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const ID_MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const ID_DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const pad = (n) => String(n).padStart(2, '0');
  const DAY_MS = 86400000;

  CN.fmtDate = function (ts) {
    const d = new Date(ts);
    return `${pad(d.getDate())} ${ID_MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
  };
  CN.fmtDateLong = function (ts) {
    const d = new Date(ts);
    return `${ID_DAYS[d.getDay()]}, ${d.getDate()} ${ID_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  };
  CN.fmtTime = function (ts) {
    const d = new Date(ts);
    return `${pad(d.getHours())}.${pad(d.getMinutes())}`;
  };
  CN.fmtDateTime = (ts) => `${CN.fmtDate(ts)} · ${CN.fmtTime(ts)}`;
  CN.relativeTime = function (ts) {
    if (!ts || ts <= 0) return 'Baru saja';
    const diff = Date.now() - ts;
    if (diff < 60000) return 'Baru saja';
    if (diff < 3600000) return `${Math.floor(diff / 60000)} mnt lalu`;
    if (diff < DAY_MS) return `${Math.floor(diff / 3600000)} jam lalu`;
    const days = Math.floor(diff / DAY_MS);
    if (days === 1) return 'Kemarin';
    if (days < 7) return `${days} hari lalu`;
    if (days < 30) return `${Math.floor(days / 7)} mgg lalu`;
    return CN.fmtDate(ts);
  };
  CN.noteTimeLabel = function (ts) {
    if (!ts || ts <= 0) return '';
    const a = new Date(ts), b = new Date();
    if (a.toDateString() === b.toDateString()) return CN.fmtTime(ts);
    const yesterday = new Date(b.getTime() - DAY_MS);
    if (a.toDateString() === yesterday.toDateString()) return 'Kemarin';
    if (a.getFullYear() === b.getFullYear()) return `${a.getDate()} ${ID_MONTHS_SHORT[a.getMonth()]}`;
    return CN.fmtDate(ts);
  };
  CN.dateGroupLabel = function (ts) {
    if (!ts || ts <= 0) return 'Lebih lama';
    const a = new Date(ts), b = new Date();
    if (a.toDateString() === b.toDateString()) return 'Hari ini';
    const days = Math.floor((Date.now() - ts) / DAY_MS);
    if (days <= 1) return 'Kemarin';
    if (days < 7) return '7 hari terakhir';
    if (days < 30) return '30 hari terakhir';
    if (a.getFullYear() === b.getFullYear()) return ID_MONTHS[a.getMonth()];
    return `${ID_MONTHS[a.getMonth()]} ${a.getFullYear()}`;
  };
  CN.trashDaysLeft = function (ts, days = 30) {
    if (!ts || ts <= 0) return days;
    return Math.max(0, days - Math.floor((Date.now() - ts) / DAY_MS));
  };
  CN.formatBytes = function (bytes) {
    if (!bytes || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let v = bytes, i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
  };
  CN.formatDuration = function (sec) { return `${pad(Math.floor(sec / 60))}:${pad(sec % 60)}`; };

  function rgb(hex) {
    const c = String(hex || '').replace('#', '');
    const full = c.length === 3 ? c.split('').map(x => x + x).join('') : c;
    if (!/^[0-9a-f]{6}$/i.test(full)) return [91, 124, 250];
    return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
  }
  CN.hexToRgba = (hex, alpha) => { const [r, g, b] = rgb(hex); return `rgba(${r},${g},${b},${alpha})`; };
  CN.darkenHex = function (hex, percent = 10) {
    const f = 1 - percent / 100;
    return '#' + rgb(hex).map(v => pad(Math.round(CN.clamp(v * f, 0, 255)).toString(16)).slice(-2)).join('');
  };
  CN.contrastColor = function (hex) {
    const [r, g, b] = rgb(hex);
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > .62 ? '#111827' : '#ffffff';
  };
  CN.sanitizeFilename = function (name, fallback = 'catatan') {
    const c = String(name || '').replace(/[\\/:*?"<>|]/g, '-').trim().replace(/\s+/g, ' ').slice(0, 80).trim();
    return c || fallback;
  };

  /* ---------------- Model ---------------- */
  CN.defaultSettings = function () {
    return {
      theme: 'system', accent: '#5b7cfa', viewMode: 'list', sortBy: 'updatedAt',
      groupByDate: true, fontSize: 17, editorFont: 'sans', haptics: true,
      confirmDelete: true, swipeActions: true, autoPurgeTrash: true, moveChecked: false,
      spellcheck: true, enterCreatesBlock: false, lastBackupAt: 0,
      recentSearches: [], settingsUpdatedAt: 0,
    };
  };
  CN.newNote = function (o = {}) {
    const t = Date.now();
    return Object.assign({
      id: CN.uid(), title: '', content: '', plainText: '', categoryId: null,
      tags: [], color: null, paper: 'blank', font: null, isPinned: false,
      isFavorite: false, isArchived: false, isDeleted: false, isLocked: false,
      createdAt: t, updatedAt: t, deletedAt: null, revAt: 0, wordCount: 0,
    }, o);
  };
  CN.newCategory = function (o = {}) {
    const t = Date.now();
    return Object.assign({ id: CN.uid(), name: 'Folder', color: '#5b7cfa', icon: 'folder', createdAt: t, updatedAt: t }, o);
  };
  CN.defaultStore = function () {
    return { notes: [], categories: [], revisions: [], settings: CN.defaultSettings(), tombstones: [] };
  };
  CN.normalizeStore = function (raw) {
    const s = CN.defaultStore();
    if (!raw || typeof raw !== 'object') return s;
    s.notes = Array.isArray(raw.notes) ? raw.notes.map(n => Object.assign(CN.newNote(), n, {
      tags: Array.isArray(n.tags) ? n.tags : [], id: n.id || CN.uid(),
    })) : [];
    s.categories = Array.isArray(raw.categories) ? raw.categories.map(c => Object.assign(CN.newCategory(), c)) : [];
    s.revisions = Array.isArray(raw.revisions) ? raw.revisions : [];
    s.settings = Object.assign(CN.defaultSettings(), raw.settings || {});
    if (!Array.isArray(s.settings.recentSearches)) s.settings.recentSearches = [];
    s.tombstones = Array.isArray(raw.tombstones) ? raw.tombstones : [];
    return s;
  };

  /* ---------------- Blok editor ---------------- */
  CN.MARK_TYPES = ['BOLD', 'ITALIC', 'UNDERLINE', 'STRIKE', 'HIGHLIGHT', 'COLOR', 'LINK'];
  CN.block = function (kind, o = {}) {
    const b = { id: o.id || CN.uid(), kind: kind };
    switch (kind) {
      case 'paragraph': b.text = o.text || ''; b.marks = o.marks || []; b.align = o.align || 0; break;
      case 'heading': b.level = CN.clamp(o.level || 1, 1, 3); b.text = o.text || ''; b.marks = o.marks || []; b.align = o.align || 0; break;
      case 'quote': b.text = o.text || ''; b.marks = o.marks || []; break;
      case 'code': b.text = o.text || ''; break;
      case 'checklist': b.items = (o.items || []).map(i => ({ id: i.id || CN.uid(), text: i.text || '', done: !!i.done, marks: i.marks || [] })); break;
      case 'bullet': case 'numbered': b.items = (o.items || []).map(i => ({ id: i.id || CN.uid(), text: i.text || '', marks: i.marks || [] })); break;
      case 'divider': break;
      case 'image': b.src = o.src || ''; b.alt = o.alt || ''; b.widthPct = CN.clamp(o.widthPct || 100, 25, 100); b.drawing = !!o.drawing; break;
      case 'audio': b.src = o.src || ''; break;
      case 'table': b.rows = (o.rows || []).map(r => r.slice()); b.header = o.header !== false; break;
      default: b.kind = 'paragraph'; b.text = ''; b.marks = []; b.align = 0;
    }
    return b;
  };
  CN.cloneBlock = function (b) {
    const copy = JSON.parse(JSON.stringify(b));
    copy.id = CN.uid();
    if (copy.items) copy.items.forEach(i => i.id = CN.uid());
    return copy;
  };
  CN.blockIsTextEmpty = function (b) {
    if (['divider', 'image', 'audio', 'table'].includes(b.kind)) return false;
    if (b.items) return b.items.every(i => !i.text);
    return !b.text;
  };
  CN.blocksTextLength = function (blocks) {
    return blocks.reduce((n, b) => n + (b.items ? b.items.reduce((m, i) => m + i.text.length, 0) : (b.text || '').length), 0);
  };

  /* ---------------- HtmlCodec ---------------- */
  const BLOCK_TAGS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'ul', 'ol', 'table', 'figure', 'section', 'article', 'figcaption', 'hr']);
  const CONTAINER_TAGS = new Set(['div', 'section', 'article', 'figure', 'main', 'body', 'span', 'strong', 'em', 'b', 'i', 'u', 'a', 'mark', 'code', 'small', 'ins', 'del']);
  const PREFIX = 'catatan-media:';
  CN.MEDIA_PREFIX = PREFIX;

  function normalizeHex(v) {
    const c = String(v).replace('#', '').toLowerCase();
    if (c.length === 3) return '#' + c.split('').map(x => x + x).join('');
    if (c.length === 6 || c.length === 8) return '#' + c.slice(0, 6);
    return v;
  }
  function safeSrc(src, kind) {
    if (!src) return false;
    if (/^https?:\/\//i.test(src) || src.startsWith(PREFIX)) return true;
    return kind === 'image' ? /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(src)
      : /^data:audio\/[^;]+;base64,/i.test(src);
  }
  function newStyle(s = {}) {
    return Object.assign({ bold: false, italic: false, underline: false, strike: false, highlight: null, color: null, link: null }, s);
  }
  /* Browser menulis warna sebagai rgb()/rgba() atau nama warna, bukan hex.
     Konversi semuanya ke #rrggbb agar mark COLOR/HIGHLIGHT konsisten. */
  function toHexColor(value) {
    const v = String(value || '').trim().toLowerCase();
    if (!v || v === 'transparent' || v === 'inherit' || v === 'currentcolor') return null;
    if (/^#[0-9a-f]{3,8}$/.test(v)) return normalizeHex(v);
    const m = v.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
    if (m) return '#' + [m[1], m[2], m[3]].map(n => Math.min(255, parseInt(n, 10)).toString(16).padStart(2, '0')).join('');
    if (/^[a-z]+$/.test(v)) {
      try {
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.fillStyle = '#000000'; ctx.fillStyle = v;
        return /^#[0-9a-f]{6}$/.test(ctx.fillStyle) ? ctx.fillStyle : null;
      } catch (_) { return null; }
    }
    return null;
  }
  function styleFor(base, tag, el) {
    const s = newStyle(base);
    if (tag === 'strong' || tag === 'b') s.bold = true;
    if (tag === 'em' || tag === 'i') s.italic = true;
    if (tag === 'u' || tag === 'ins') s.underline = true;
    if (tag === 's' || tag === 'del' || tag === 'strike') s.strike = true;
    if (tag === 'mark') s.highlight = s.highlight || '#fef08a';
    if (tag === 'a') {
      const href = (el.getAttribute('href') || '').trim();
      if (/^https?:\/\//i.test(href) || /^mailto:/i.test(href) || /^tel:/i.test(href) || href === '#') s.link = href;
    }
    const attr = el.getAttribute('style') || '';
    if (attr) {
      const bg = attr.match(/background-color:\s*([^;]+)/i);
      if (bg) { const hex = toHexColor(bg[1]); if (hex) s.highlight = hex; }
      const withoutBg = attr.replace(/background-color:[^;]+;?/gi, '');
      const color = withoutBg.match(/(?:^|;)\s*color:\s*([^;]+)/i);
      if (color) { const hex = toHexColor(color[1]); if (hex) s.color = hex; }
      const low = attr.toLowerCase();
      if (/font-weight:\s*(bold|700)/.test(low)) s.bold = true;
      if (/font-style:\s*italic/.test(low)) s.italic = true;
      if (/text-decoration:\s*underline/.test(low)) s.underline = true;
      if (/line-through/.test(low)) s.strike = true;
    }
    return s;
  }
  function Flow() { this.text = ''; this.marks = []; }
  Flow.prototype.append = function (text, style) {
    if (!text) return;
    const start = this.text.length;
    this.text += text;
    const end = this.text.length;
    const add = (type, value) => this.marks.push({ start, end, type, value });
    if (style.bold) add('BOLD');
    if (style.italic) add('ITALIC');
    if (style.underline) add('UNDERLINE');
    if (style.strike) add('STRIKE');
    if (style.highlight) add('HIGHLIGHT', style.highlight);
    if (style.color) add('COLOR', style.color);
    if (style.link) add('LINK', style.link);
  };
  Flow.prototype.take = function () {
    const out = { text: this.text, marks: this.marks.filter(m => m.end > m.start && m.start < this.text.length).map(m => ({ ...m, end: Math.min(m.end, this.text.length) })) };
    this.text = ''; this.marks = [];
    return out;
  };
  function walk(node, style, flow, onMedia) {
    if (node.nodeType === 3) { flow.append(node.nodeValue, style); return; }
    if (node.nodeType !== 1) return;
    const tag = node.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'template' || tag === 'input') return;
    if (tag === 'img' || tag === 'audio') { if (onMedia) onMedia(node); return; }
    if (tag === 'br') { flow.append('\n', style); return; }
    const next = styleFor(style, tag, node);
    for (const child of Array.from(node.childNodes)) walk(child, next, flow, onMedia);
  }
  function alignOf(el) {
    const s = (el.getAttribute('style') || '').toLowerCase().replace(/\s+/g, '');
    if (s.includes('text-align:center')) return 1;
    if (s.includes('text-align:right')) return 2;
    return 0;
  }
  function parseInline(el) {
    const flow = new Flow();
    for (const child of Array.from(el.childNodes)) walk(child, newStyle(), flow, null);
    return flow.take();
  }
  CN.parseInline = parseInline;
  function imageBlock(el) {
    const src = (el.getAttribute('src') || '').trim();
    if (!safeSrc(src, 'image')) return null;
    const pct = parseInt(((el.getAttribute('style') || '').match(/width:\s*(\d{1,3})%/) || [])[1] || '100', 10);
    return CN.block('image', { src, alt: el.getAttribute('alt') || '', widthPct: CN.clamp(pct || 100, 25, 100), drawing: (el.getAttribute('class') || '').includes('note-drawing') });
  }
  function audioBlock(el) {
    let src = (el.getAttribute('src') || '').trim();
    if (!src) { const source = el.querySelector('source'); src = source ? (source.getAttribute('src') || '').trim() : ''; }
    if (!safeSrc(src, 'audio')) return null;
    return CN.block('audio', { src });
  }
  function tableBlock(el) {
    const rows = Array.from(el.querySelectorAll('tr')).map(tr => Array.from(tr.children).filter(c => /^(td|th)$/i.test(c.tagName)).map(c => c.textContent.trim())).filter(r => r.length);
    if (!rows.length) return null;
    const header = Array.from(el.querySelector('tr')?.children || []).some(c => /^th$/i.test(c.tagName));
    return CN.block('table', { rows, header });
  }
  function parseList(el, out) {
    const ordered = el.tagName.toLowerCase() === 'ol';
    const list = [], checks = [];
    let anyCheck = (el.getAttribute('class') || '').includes('checklist');
    for (const li of Array.from(el.children)) {
      if (li.tagName.toLowerCase() !== 'li') continue;
      const input = Array.from(li.children).find(c => c.tagName.toLowerCase() === 'input' && (!c.getAttribute('type') || c.getAttribute('type').toLowerCase() === 'checkbox'));
      const clone = li.cloneNode(true);
      if (input) {
        Array.from(clone.children).filter(c => c.tagName.toLowerCase() === 'input').forEach(c => c.remove());
        const { text, marks } = parseInline(clone);
        checks.push({ text, marks, done: input.hasAttribute('checked') || (li.getAttribute('class') || '').includes('is-done') });
        anyCheck = true;
      } else {
        const { text, marks } = parseInline(clone);
        list.push({ text, marks });
      }
    }
    if (anyCheck && checks.length) out.push(CN.block('checklist', { items: checks }));
    else if (list.length) out.push(CN.block(ordered ? 'numbered' : 'bullet', { items: list }));
    else if (anyCheck) out.push(CN.block('checklist', { items: [{}] }));
  }
  function parseElement(el, out) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'hr') { out.push(CN.block('divider')); return; }
    if (tag === 'img') { const b = imageBlock(el); if (b) out.push(b); return; }
    if (tag === 'audio') { const b = audioBlock(el); if (b) out.push(b); return; }
    if (tag === 'table') { const b = tableBlock(el); if (b) out.push(b); return; }
    if (tag === 'ul' || tag === 'ol') { parseList(el, out); return; }
    if (/^h[1-6]$/.test(tag)) {
      const align = alignOf(el), flow = new Flow();
      for (const c of Array.from(el.childNodes)) walk(c, newStyle(), flow, null);
      const r = flow.take();
      out.push(CN.block('heading', { level: CN.clamp(parseInt(tag[1], 10), 1, 3), text: r.text, marks: r.marks, align }));
      return;
    }
    if (tag === 'blockquote') {
      const flow = new Flow();
      for (const c of Array.from(el.childNodes)) walk(c, newStyle(), flow, null);
      const r = flow.take();
      out.push(CN.block('quote', { text: r.text, marks: r.marks }));
      return;
    }
    if (tag === 'pre') { out.push(CN.block('code', { text: el.textContent.trim() })); return; }
    if (CONTAINER_TAGS.has(tag) && Array.from(el.children).some(c => BLOCK_TAGS.has(c.tagName.toLowerCase()) || ['img', 'audio', 'li'].includes(c.tagName.toLowerCase()))) {
      parseChildren(el, out); return;
    }
    const align = alignOf(el), flow = new Flow();
    for (const c of Array.from(el.childNodes)) walk(c, newStyle(), flow, null);
    const r = flow.take();
    out.push(CN.block('paragraph', { text: r.text, marks: r.marks, align }));
  }
  function parseChildren(parent, out) {
    for (const node of Array.from(parent.childNodes)) {
      if (node.nodeType === 3) {
        const text = node.nodeValue.trim();
        if (text) out.push(CN.block('paragraph', { text }));
      } else if (node.nodeType === 1) parseElement(node, out);
    }
  }
  CN.parseHtml = function (html) {
    if (!html || !html.trim()) return [CN.block('paragraph')];
    const doc = new DOMParser().parseFromString(String(html), 'text/html');
    const out = [];
    parseChildren(doc.body, out);
    return out.length ? out : [CN.block('paragraph')];
  };

  function openTag(m) {
    const v = m.value || '';
    switch (m.type) {
      case 'BOLD': return '<strong>';
      case 'ITALIC': return '<em>';
      case 'UNDERLINE': return '<u>';
      case 'STRIKE': return '<s>';
      case 'HIGHLIGHT': return `<span style="background-color:${v || '#fef08a'}">`;
      case 'COLOR': return `<span style="color:${v || '#111827'}">`;
      case 'LINK': return `<a href="${CN.escapeAttr(v || '#')}" target="_blank" rel="noopener noreferrer nofollow">`;
      default: return '';
    }
  }
  function closeTag(m) {
    if (['BOLD', 'ITALIC', 'UNDERLINE', 'STRIKE'].includes(m.type)) return `</${{ BOLD: 'strong', ITALIC: 'em', UNDERLINE: 'u', STRIKE: 's' }[m.type]}>`;
    if (m.type === 'LINK') return '</a>';
    return '</span>';
  }
  CN.inlineHtml = function (text, marks) {
    text = text || '';
    const valid = (marks || []).filter(m => m.end > m.start && m.start >= 0 && m.start <= text.length)
      .map(m => ({ ...m, end: Math.min(m.end, text.length) }))
      .sort((a, b) => a.start - b.start || b.end - a.end);
    if (!valid.length) return CN.escapeHtml(text).replace(/\n/g, '<br>');
    let html = '', idx = 0;
    const open = [];
    for (let i = 0; i <= text.length; i++) {
      let changed = true;
      while (changed) {
        changed = false;
        for (let j = open.length - 1; j >= 0; j--) {
          if (open[j].end <= i) { html += closeTag(open[j]); open.splice(j, 1); changed = true; }
        }
      }
      if (i === text.length) break;
      while (idx < valid.length && valid[idx].start === i) {
        const m = valid[idx];
        if (!open.some(o => o.type === m.type && o.value === m.value && o.end >= m.end)) { html += openTag(m); open.push(m); }
        idx++;
      }
      const c = text[i];
      html += c === '\n' ? '<br>' : CN.escapeHtml(c);
    }
    for (let j = open.length - 1; j >= 0; j--) html += closeTag(open[j]);
    return html;
  };
  function alignAttr(align) { return align === 1 ? ' style="text-align:center"' : align === 2 ? ' style="text-align:right"' : ''; }
  CN.serializeBlock = function (b) {
    switch (b.kind) {
      case 'paragraph': return b.text ? `<p${alignAttr(b.align)}>${CN.inlineHtml(b.text, b.marks)}</p>` : '<p><br></p>';
      case 'heading': { const l = CN.clamp(b.level || 1, 1, 3); return `<h${l}${alignAttr(b.align)}>${CN.inlineHtml(b.text, b.marks)}</h${l}>`; }
      case 'quote': return `<blockquote>${CN.inlineHtml(b.text, b.marks)}</blockquote>`;
      case 'code': return `<pre><code>${CN.escapeHtml(b.text)}</code></pre>`;
      case 'checklist': return '<ul class="checklist">' + b.items.map(i => `<li class="check-item${i.done ? ' is-done' : ''}"><input type="checkbox"${i.done ? ' checked' : ''}>${CN.inlineHtml(i.text, i.marks)}</li>`).join('') + '</ul>';
      case 'bullet': return '<ul>' + b.items.map(i => `<li>${CN.inlineHtml(i.text, i.marks)}</li>`).join('') + '</ul>';
      case 'numbered': return '<ol>' + b.items.map(i => `<li>${CN.inlineHtml(i.text, i.marks)}</li>`).join('') + '</ol>';
      case 'divider': return '<hr>';
      case 'image': return `<img class="note-image${b.drawing ? ' note-drawing' : ''}" src="${CN.escapeAttr(b.src)}" alt="${CN.escapeAttr(b.alt || 'Gambar catatan')}" style="max-width:100%;width:${CN.clamp(b.widthPct || 100, 25, 100)}%">`;
      case 'audio': return `<audio controls preload="metadata" src="${CN.escapeAttr(b.src)}"></audio>`;
      case 'table': return '<table class="note-table"><tbody>' + b.rows.map((row, i) => '<tr>' + row.map(cell => { const tag = b.header && i === 0 ? 'th' : 'td'; return `<${tag}>${CN.escapeHtml(cell)}</${tag}>`; }).join('') + '</tr>').join('') + '</tbody></table>';
      default: return '<p><br></p>';
    }
  };
  CN.serializeBlocks = (blocks) => (blocks || []).map(CN.serializeBlock).join('');
  CN.cleanHtml = (html) => CN.serializeBlocks(CN.parseHtml(html));

  function tidyText(raw) {
    let out = '', spaces = 0, newlines = 0;
    for (const c of raw) {
      if (c === '\n') { newlines++; spaces = 0; }
      else if (c === ' ' || c === '\t' || c === '\r') { if (!newlines) spaces++; }
      else {
        if (out) {
          for (let i = 0; i < Math.min(newlines, 2); i++) out += '\n';
          if (!newlines && spaces > 0) out += ' ';
        }
        newlines = 0; spaces = 0; out += c;
      }
    }
    return out;
  }
  CN.htmlToText = function (html) {
    if (!html || !html.trim()) return '';
    const doc = new DOMParser().parseFromString(String(html), 'text/html');
    let out = '';
    function nodeWalk(node) {
      if (node.nodeType === 3) { out += node.nodeValue; return; }
      if (node.nodeType !== 1) return;
      const tag = node.tagName.toLowerCase();
      if (tag === 'script' || tag === 'style' || tag === 'template') return;
      if (tag === 'br') { out += '\n'; return; }
      if (tag === 'hr') { out += '\n---\n'; return; }
      if (tag === 'img') { out += node.getAttribute('alt') || '[Gambar]'; return; }
      if (tag === 'input') { out += node.hasAttribute('checked') ? '☑' : '☐'; return; }
      if (tag === 'li') { out += '\n• '; Array.from(node.childNodes).forEach(nodeWalk); return; }
      if (BLOCK_TAGS.has(tag) || ['td', 'th', 'tr'].includes(tag)) {
        Array.from(node.childNodes).forEach(nodeWalk); out += '\n'; return;
      }
      Array.from(node.childNodes).forEach(nodeWalk);
    }
    Array.from(doc.body.childNodes).forEach(nodeWalk);
    return tidyText(out);
  };
  CN.blocksToText = function (blocks) {
    let out = '';
    (blocks || []).forEach((b, index) => {
      if (index > 0) out += '\n';
      switch (b.kind) {
        case 'paragraph': case 'heading': case 'quote': case 'code': out += b.text || ''; break;
        case 'checklist': b.items.forEach((i, n) => { if (n) out += '\n'; out += (i.done ? '☑ ' : '☐ ') + i.text; }); break;
        case 'bullet': b.items.forEach((i, n) => { if (n) out += '\n'; out += '• ' + i.text; }); break;
        case 'numbered': b.items.forEach((i, n) => { if (n) out += '\n'; out += `${n + 1}. ${i.text}`; }); break;
        case 'divider': out += '\n---\n'; break;
        case 'image': out += b.alt || '[Gambar]'; break;
        case 'audio': out += '[Rekaman audio]'; break;
        case 'table': b.rows.forEach((row, r) => { if (r) out += '\n'; out += row.join('\t'); }); break;
      }
    });
    return tidyText(out);
  };
  CN.countWords = function (text) {
    let n = 0, inWord = false;
    for (const c of String(text || '')) {
      if (/\s/.test(c)) inWord = false;
      else if (!inWord) { n++; inWord = true; }
    }
    return n;
  };
  CN.hasChecklist = h => /<input[^>]+type=["']?checkbox/i.test(h || '');
  CN.hasImage = h => /<img[\s>]/i.test(h || '');
  CN.hasAudio = h => /<audio[\s>]/i.test(h || '');
  CN.hasLink = h => /<a[\s>]/i.test(h || '');
  CN.hasTable = h => /<table[\s>]/i.test(h || '');
  CN.firstImageSrc = function (html) {
    try { const d = new DOMParser().parseFromString(String(html || ''), 'text/html'); return d.querySelector('img')?.getAttribute('src') || ''; } catch (_) { return ''; }
  };
  CN.countChecklist = function (html) {
    try {
      const d = new DOMParser().parseFromString(String(html || ''), 'text/html');
      const inputs = Array.from(d.querySelectorAll('input[type=checkbox]'));
      return { total: inputs.length, done: inputs.filter(i => i.hasAttribute('checked')).length };
    } catch (_) { return { total: 0, done: 0 }; }
  };
  CN.extractHashtags = function (text) {
    if (!text) return [];
    return Array.from(String(text).matchAll(/(?:^|[\s(])#([\p{L}\p{N}_-]{1,40})/gu)).map(m => m[1].toLowerCase()).filter((v, i, a) => a.indexOf(v) === i);
  };
  CN.noteTags = function (n) {
    const direct = (n.tags || []).map(t => String(t).trim().replace(/^#/, '').toLowerCase()).filter(Boolean);
    const source = n.plainText || CN.htmlToText(n.content);
    return Array.from(new Set([...direct, ...CN.extractHashtags(source)])).slice(0, 30);
  };
  CN.notePreview = function (n, max = 180) {
    const plain = n.plainText || CN.htmlToText(n.content);
    const collapsed = plain.replace(/\s+/g, ' ').trim();
    if (!collapsed) return CN.hasImage(n.content) ? 'Gambar' : '';
    return collapsed.slice(0, max);
  };
  CN.noteText = function (n) { return [n.title || 'Tanpa judul', n.plainText || CN.htmlToText(n.content)].filter(Boolean).join('\n\n'); };

  /* ---------------- Query ---------------- */
  CN.parseQuery = function (raw) {
    const input = String(raw || '').trim();
    if (!input) return { text: '', tags: [], isFilters: [], hasFilters: [], before: null, after: null };
    const tokens = Array.from(input.matchAll(/"([^"]+)"|(\S+)/g)).map(m => m[1] ? `"${m[1]}"` : m[2]);
    const textParts = [], tags = [], isFilters = [], hasFilters = [];
    let before = null, after = null;
    for (const tok of tokens) {
      const low = tok.toLowerCase();
      if (tok.length >= 2 && tok.startsWith('"') && tok.endsWith('"')) textParts.push(tok.slice(1, -1));
      else if (tok.startsWith('#') && tok.length > 1) tags.push(tok.slice(1).toLowerCase());
      else if (low.startsWith('is:') && tok.length > 3) isFilters.push(low.slice(3));
      else if (low.startsWith('has:') && tok.length > 4) hasFilters.push(low.slice(4));
      else if (low.startsWith('before:') && tok.length > 7) { const ms = parseISODate(tok.slice(7), true); if (ms) before = ms; }
      else if (low.startsWith('after:') && tok.length > 6) { const ms = parseISODate(tok.slice(6), false); if (ms) after = ms; }
      else textParts.push(tok);
    }
    return { text: textParts.join(' ').trim(), tags: Array.from(new Set(tags)), isFilters, hasFilters, before, after };
  };
  function parseISODate(v, end) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
    const d = new Date(v + 'T' + (end ? '23:59:59.999' : '00:00:00.000'));
    return isNaN(d.getTime()) ? null : d.getTime();
  }
  CN.baseNotes = function (notes, view, folderId, tag) {
    switch (view) {
      case 'trash': return notes.filter(n => n.isDeleted);
      case 'archive': return notes.filter(n => n.isArchived && !n.isDeleted);
      case 'favorites': return notes.filter(n => n.isFavorite && !n.isDeleted && !n.isArchived);
      case 'folder': return notes.filter(n => !n.isDeleted && !n.isArchived && n.categoryId === folderId);
      case 'tag': return notes.filter(n => !n.isDeleted && !n.isArchived && CN.noteTags(n).includes(tag));
      default: return notes.filter(n => !n.isDeleted && !n.isArchived);
    }
  };
  CN.quickCounts = function (notes) {
    let checklist = 0, image = 0, audio = 0;
    notes.forEach(n => { if (CN.hasChecklist(n.content)) checklist++; if (CN.hasImage(n.content)) image++; if (CN.hasAudio(n.content)) audio++; });
    return { all: notes.length, checklist, image, audio };
  };
  CN.applyQuickFilter = function (notes, quick) {
    if (quick === 'checklist') return notes.filter(n => CN.hasChecklist(n.content));
    if (quick === 'image') return notes.filter(n => CN.hasImage(n.content));
    if (quick === 'audio') return notes.filter(n => CN.hasAudio(n.content));
    return notes;
  };
  CN.searchNotes = function (notes, raw, ui, folderId, categories) {
    const q = CN.parseQuery(raw);
    let pool = notes.slice();
    const wantsTrash = q.isFilters.includes('trash');
    if (wantsTrash) pool = pool.filter(n => n.isDeleted);
    if (q.isFilters.includes('locked')) return [];
    if (ui.archived || q.isFilters.includes('archived')) pool = pool.filter(n => n.isArchived && !n.isDeleted);
    else if (!wantsTrash) pool = pool.filter(n => !n.isArchived);
    if (ui.favorite || q.isFilters.includes('favorite')) pool = pool.filter(n => n.isFavorite);
    if (q.isFilters.includes('pinned')) pool = pool.filter(n => n.isPinned);
    if (ui.checklist || q.hasFilters.includes('checklist')) pool = pool.filter(n => CN.hasChecklist(n.content));
    if (ui.image || q.hasFilters.includes('image')) pool = pool.filter(n => CN.hasImage(n.content));
    if (ui.audio || q.hasFilters.includes('audio')) pool = pool.filter(n => CN.hasAudio(n.content));
    if (q.hasFilters.includes('link')) pool = pool.filter(n => CN.hasLink(n.content));
    if (q.hasFilters.includes('table')) pool = pool.filter(n => CN.hasTable(n.content));
    if (folderId) pool = pool.filter(n => n.categoryId === folderId);
    if (q.tags.length) pool = pool.filter(n => { const tags = CN.noteTags(n); return q.tags.every(t => tags.includes(t)); });
    if (q.before) pool = pool.filter(n => n.updatedAt <= q.before);
    if (q.after) pool = pool.filter(n => n.updatedAt >= q.after);
    const words = q.text.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length) {
      const folderName = Object.fromEntries(categories.map(c => [c.id, c.name.toLowerCase()]));
      pool = pool.filter(n => {
        const hay = [n.title.toLowerCase(), n.plainText.toLowerCase(), CN.noteTags(n).join(' ').toLowerCase(), n.categoryId ? (folderName[n.categoryId] || '') : ''].join(' ');
        return words.every(w => hay.includes(w));
      });
    }
    return pool;
  };
  CN.sortNotes = function (notes, sortBy, trashView) {
    const time = n => trashView ? (n.deletedAt || n.updatedAt) : n.updatedAt;
    const cmp = (a, b) => {
      if (sortBy === 'title') return a.title.toLowerCase().localeCompare(b.title.toLowerCase());
      if (sortBy === 'createdAt') return b.createdAt - a.createdAt;
      if (sortBy === 'oldest') return a.createdAt - b.createdAt;
      return time(b) - time(a);
    };
    const pinned = trashView ? [] : notes.filter(n => n.isPinned);
    const rest = trashView ? notes.slice() : notes.filter(n => !n.isPinned);
    return pinned.sort(cmp).concat(rest.sort(cmp));
  };
  CN.groupNotes = function (notes, groupByDate, trashView) {
    if (!notes.length) return [];
    if (!groupByDate) return [{ label: trashView ? 'Sampah' : 'Catatan', notes }];
    const out = [];
    const pinned = notes.filter(n => n.isPinned);
    const rest = notes.filter(n => !n.isPinned);
    if (pinned.length) out.push({ label: 'Disematkan', notes: pinned });
    const groups = new Map();
    rest.forEach(n => {
      const label = CN.dateGroupLabel(trashView ? (n.deletedAt || n.updatedAt) : n.updatedAt);
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(n);
    });
    groups.forEach((notes, label) => out.push({ label, notes }));
    return out;
  };
  CN.allTags = function (notes) {
    const counts = new Map();
    notes.forEach(n => { if (n.isDeleted || n.isArchived) return; CN.noteTags(n).forEach(t => counts.set(t, (counts.get(t) || 0) + 1)); });
    return counts;
  };
  CN.folderCounts = function (notes) {
    const counts = new Map();
    notes.forEach(n => { if (n.isDeleted || n.isArchived || !n.categoryId) return; counts.set(n.categoryId, (counts.get(n.categoryId) || 0) + 1); });
    return counts;
  };

  /* ---------------- Penyimpanan lokal ---------------- */
  CN.storeKey = scope => scope === 'local' ? 'catatan-store.json' : `catatan-store-${String(scope).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80)}.json`;
  CN.revKey = scope => scope === 'local' ? 'catatan-revisions.json' : `catatan-revisions-${String(scope).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80)}.json`;
  CN.SYNC_PREFS = 'catatan-sync';
  CN.AUTH_PREFS = 'catatan-auth';

  CN.loadStore = function (scope = 'local') {
    try {
      const raw = JSON.parse(localStorage.getItem(CN.storeKey(scope)) || 'null');
      const rev = JSON.parse(localStorage.getItem(CN.revKey(scope)) || '[]');
      const store = CN.normalizeStore(raw);
      store.revisions = Array.isArray(rev) ? rev : [];
      return store;
    } catch (_) { return CN.defaultStore(); }
  };
  CN.saveStore = function (scope, store) {
    try {
      const { revisions, ...rest } = store;
      localStorage.setItem(CN.storeKey(scope), JSON.stringify(rest));
      localStorage.setItem(CN.revKey(scope), JSON.stringify(revisions));
      return true;
    } catch (e) {
      console.warn('Gagal menyimpan:', e);
      return false;
    }
  };
  CN.storageUsage = function () {
    let total = 0;
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); total += (k.length + (localStorage.getItem(k) || '').length) * 2; } } catch (_) {}
    return total;
  };
  CN.purgeExpiredTrash = function (store) {
    if (!store.settings.autoPurgeTrash) return 0;
    const cutoff = Date.now() - 30 * DAY_MS;
    const expired = store.notes.filter(n => n.isDeleted && (n.deletedAt || 0) < cutoff);
    if (!expired.length) return 0;
    const ids = new Set(expired.map(n => n.id));
    store.notes = store.notes.filter(n => !ids.has(n.id));
    store.revisions = store.revisions.filter(r => !ids.has(r.noteId));
    ids.forEach(id => store.tombstones.push({ id, kind: 'note', deletedAt: Date.now() }));
    return expired.length;
  };

  /* ---------------- Backup & Markdown ---------------- */
  CN.exportBackup = function (store) {
    const active = store.notes.filter(n => !n.isDeleted && !n.isArchived).length;
    return {
      app: 'Catatan Premium', version: 2, appVersion: '2.0.0',
      exportedAt: new Date().toISOString(),
      counts: {
        notes: store.notes.length, categories: store.categories.length,
        revisions: store.revisions.length, settings: 1,
      },
      data: {
        notes: store.notes,
        categories: store.categories,
        settings: Object.entries(store.settings).filter(([k]) => k !== 'settingsUpdatedAt').map(([key, value]) => ({ key, value })),
        revisions: store.revisions,
      },
    };
  };
  CN.importBackup = function (obj) {
    if (!obj || typeof obj !== 'object') throw new Error('File JSON rusak atau tidak dapat dibaca.');
    if (String(obj.app || '') !== 'Catatan' && String(obj.app || '') !== 'Catatan Premium') throw new Error('File ini bukan backup aplikasi Catatan.');
    const d = obj.data || {};
    const settings = {};
    (Array.isArray(d.settings) ? d.settings : []).forEach(row => { if (row && row.key) settings[row.key] = row.value; });
    return {
      store: CN.normalizeStore({ notes: Array.isArray(d.notes) ? d.notes : [], categories: Array.isArray(d.categories) ? d.categories : [], revisions: Array.isArray(d.revisions) ? d.revisions : [], settings }),
      counts: obj.counts || {},
    };
  };
  CN.mergeStores = function (current, incoming) {
    const byId = (list) => new Map(list.map(x => [x.id, x]));
    const notes = byId(current.notes), cats = byId(current.categories);
    incoming.notes.forEach(n => { const prev = notes.get(n.id); if (!prev || (n.updatedAt || 0) > (prev.updatedAt || 0)) notes.set(n.id, n); });
    incoming.categories.forEach(c => { const prev = cats.get(c.id); if (!prev || (c.updatedAt || 0) > (prev.updatedAt || 0)) cats.set(c.id, c); });
    const revIds = new Set(current.revisions.map(r => r.id));
    const revisions = current.revisions.concat(incoming.revisions.filter(r => !revIds.has(r.id)));
    return CN.normalizeStore({ notes: Array.from(notes.values()), categories: Array.from(cats.values()), revisions, settings: current.settings, tombstones: current.tombstones });
  };
  CN.exportMarkdown = function (store, notes) {
    const cat = Object.fromEntries(store.categories.map(c => [c.id, c.name]));
    const htmlToMd = (html) => {
      const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
      function walk(node, style = { b: false, i: false, u: false, s: false }) {
        if (node.nodeType === 3) {
          let t = node.nodeValue || '';
          if (style.b) t = `**${t}**`;
          if (style.i) t = `*${t}*`;
          if (style.u) t = `__${t}__`;
          if (style.s) t = `~~${t}~~`;
          return t;
        }
        if (node.nodeType !== 1) return '';
        const tag = node.tagName.toLowerCase(), st = { ...style };
        if (['strong', 'b'].includes(tag)) st.b = true;
        if (['em', 'i'].includes(tag)) st.i = true;
        if (['u', 'ins'].includes(tag)) st.u = true;
        if (['s', 'del', 'strike'].includes(tag)) st.s = true;
        const inner = Array.from(node.childNodes).map(c => walk(c, st)).join('');
        if (/^h[1-6]$/.test(tag)) return `\n${'#'.repeat(+tag[1])} ${inner}\n`;
        if (tag === 'p' || tag === 'div') return `${inner}\n\n`;
        if (tag === 'br') return '\n';
        if (tag === 'blockquote') return `\n> ${inner.replace(/\n/g, '\n> ')}\n\n`;
        if (tag === 'pre') return `\n\`\`\`\n${inner}\n\`\`\`\n\n`;
        if (tag === 'code') return `\`${inner}\``;
        if (tag === 'a') return `[${inner}](${node.getAttribute('href') || '#'})`;
        if (tag === 'img') return `![${node.getAttribute('alt') || 'Gambar'}](${node.getAttribute('src') || ''})`;
        if (tag === 'hr') return '\n---\n\n';
        if (tag === 'input') return node.hasAttribute('checked') ? '[x] ' : '[ ] ';
        if (tag === 'li') {
          const parent = node.parentElement?.tagName.toLowerCase();
          const checked = node.querySelector('input')?.hasAttribute('checked');
          const prefix = parent === 'ol' ? '1. ' : (node.getAttribute('class')?.includes('check-item') ? `- [${checked ? 'x' : ' '}] ` : '- ');
          return `${prefix}${inner}\n`;
        }
        if (tag === 'table') return `\n${inner}\n`;
        if (tag === 'tr') return `| ${Array.from(node.children).map(c => walk(c, st)).join(' | ')} |\n`;
        if (['td', 'th'].includes(tag)) return inner;
        if (tag === 'ul' || tag === 'ol') return `\n${inner}\n`;
        return inner;
      }
      return Array.from(doc.body.childNodes).map(n => walk(n)).join('').replace(/\n{3,}/g, '\n\n').trim();
    };
    return notes.map(n => {
      const meta = [n.categoryId ? `Folder: ${cat[n.categoryId] || ''}` : '', CN.noteTags(n).map(t => '#' + t).join(' '), `Dibuat: ${CN.fmtDate(n.createdAt)}`, `Diperbarui: ${CN.fmtDate(n.updatedAt)}`].filter(Boolean).join(' · ');
      return `# ${n.title || 'Tanpa judul'}\n\n${meta}\n\n${htmlToMd(n.content)}\n\n---\n`;
    }).join('\n');
  };
  CN.download = function (filename, content, mime = 'application/json') {
    const blob = new Blob([content], { type: mime + ';charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  CN.readFileAsDataURL = function (file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(file);
    });
  };
  CN.compressImage = function (file, maxPx = 1600, quality = .86) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Gambar tidak dapat dibaca.'));
        img.onload = () => {
          const scale = Math.min(1, maxPx / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          try { resolve(canvas.toDataURL('image/jpeg', quality)); } catch (e) { resolve(reader.result); }
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  };

  /* Media pointer `catatan-media:` — di web data URL dipakai langsung.
     Fungsi ini menjaga kompatibilitas dengan backup dari Android. */
  CN.mediaMap = {};
  CN.mediaSrc = function (src) {
    if (!src) return '';
    if (src.startsWith(PREFIX)) return CN.mediaMap[src.slice(PREFIX.length)] || '';
    return src;
  };
})();
