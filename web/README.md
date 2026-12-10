# Catatan — Versi Web

Versi web dari aplikasi Catatan (Android) dengan **fitur yang sama persis**, dibuat dengan
HTML + Tailwind CSS dan JavaScript murni. Folder Android tidak diubah sama sekali.

## Menjalankan

Cara terbaik (disarankan karena Firebase / mikrofon membutuhkan origin HTTP):

```bash
cd web
python -m http.server 8080
```

Buka `http://localhost:8080`. File `index.html` juga bisa dibuka langsung, tetapi beberapa
fitur (Google Sign-In, rekaman audio, dan Tailwind CDN) memerlukan koneksi internet.

## Yang tersedia

- Daftar catatan (Semua, Favorit, Arsip, Sampah, Folder, Tag) + grid/list, chip filter,
  pengelompokan tanggal, swipe (pin/hapus), seleksi banyak, dan muat bertahap.
- Editor 11 jenis blok: paragraf, judul, kutipan, kode, checklist, daftar, daftar angka,
  garis, gambar, audio, dan tabel — lengkap dengan mark tebal/miring/garis bawah/coret,
  warna, sorot, tautan, undo/redo, autosave, revisi, dan cari dalam catatan.
- Gambar (kompresi otomatis), gambar tangan (canvas), dan rekaman audio.
- Pencarian dengan operator `#tag`, `"frasa"`, `is:`, `has:`, `before:`, `after:`.
- Folder, warna & ikon, tampilan kertas, font, pengaturan lengkap, backup JSON/Markdown,
  impor (gabungkan/ganti), riwayat versi, dan info catatan.
- Tema terang/gelap/sistem, warna aksen, dan sinkronisasi Google opsional.

Aktivasi sinkronisasi Google ada di [`SYNC_GOOGLE.md`](SYNC_GOOGLE.md).

## PWA

Web ini bisa dipasang seperti aplikasi:

- `manifest.json` + `sw.js` (service worker) membuatnya installable dan tetap bisa dibuka offline.
- Saat dibuka di Chrome/Edge akan muncul banner **Pasang Catatan** (atau lewat menu browser
  “Tambahkan ke layar utama”).
- Ikon aplikasi diambil dari folder contoh (`web/CONTOH/icons`) dan disalin ke `web/icons/`.
- Pintasan manifest mendukung `?action=new` (catatan baru) dan `?action=search` (pencarian).

## Desain

Tampilan mengikuti desain referensi di `web/CONTOH/` (folder contoh **tidak diubah**):
sidebar tetap di desktop dan drawer di mobile, appbar blur, tab bar mobile, FAB,
selection bar melayang, baris catatan/kartu, chip filter, serta tipografi dan warnanya.
Tailwind tetap dipakai untuk utilitas, sedangkan komponen inti ada di `css/style.css`.

## Struktur

```
web/
├── index.html          # shell + konfigurasi tema Tailwind
├── manifest.json       # manifest PWA
├── sw.js               # service worker (offline shell)
├── icons/              # ikon aplikasi (disalin dari CONTOH/icons)
├── css/style.css       # token desain, komponen, kertas, animasi
├── js/core.js          # model, HtmlCodec, Query, penyimpanan, backup
├── js/ui.js            # set ikon SVG + komponen UI bersama
├── js/screens.js       # sidebar, daftar, folder, pencarian, pengaturan, pratinjau
├── js/editor.js        # editor blok + media
├── js/sync.js          # Firebase Auth + Realtime Database
├── js/app.js           # state, router, modal, aksi, event, PWA
├── CONTOH/             # referensi desain (jangan diubah)
└── SYNC_GOOGLE.md      # tutorial singkat sinkronisasi Google
```

Data disimpan di `localStorage` dengan kunci `catatan-store.json` / `catatan-revisions.json`
(dan varian `<uid>` untuk akun), mengikuti format versi Android.
