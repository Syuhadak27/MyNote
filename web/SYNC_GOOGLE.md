# Panduan singkat: Sync Google (Firebase) untuk versi web

Versi web memakai **Firebase Authentication (Google)** + **Realtime Database**, sama seperti
`AuthManager.kt` dan `SyncManager.kt` di aplikasi Android. Tanpa akun pun aplikasi tetap
bisa dipakai penuh (mode lokal).

> Aplikasi tetap berjalan tanpa Firebase. Tombol "Masuk dengan Google" akan menampilkan
> pesan kesalahan sampai konfigurasi di bawah selesai.

---

## 1. Buat / buka Web App di Firebase

1. Buka https://console.firebase.google.com → pilih proyek **`mynotes-30b82`**
   (proyek yang sudah dipakai Android, lihat `app/google-services.json`).
2. Klik ikon roda gigi → **Project settings** → tab **Your apps**.
3. Klik **Add app** → pilih **Web** (`</>`), beri nama mis. `Catatan Web`, lalu daftarkan.
4. Salin objek `firebaseConfig` yang muncul. Di dalamnya ada `apiKey`, `authDomain`,
   `databaseURL`, `projectId`, `storageBucket`, `messagingSenderId`, dan **`appId`**.

## 2. Tempel konfigurasi ke `web/js/sync.js`

Buka `web/js/sync.js`, bagian paling atas:

```js
const CONFIG = {
  apiKey: '...',
  authDomain: 'mynotes-30b82.firebaseapp.com',
  databaseURL: 'https://mynotes-30b82-default-rtdb.asia-southeast1.firebasedatabase.app/',
  projectId: 'mynotes-30b82',
  storageBucket: 'mynotes-30b82.firebasestorage.app',
  messagingSenderId: '869732787640',
  appId: '1:869732787640:web:GANTI_DENGAN_APP_ID_WEB', // ← ganti ini
};
```

Ganti `appId` dengan `appId` dari langkah 1. Jika kamu memakai proyek Firebase lain,
ganti semua nilai dengan konfigurasi proyek tersebut.

## 3. Aktifkan Google Sign-In

1. Firebase Console → **Authentication** → tab **Sign-in method**.
2. Aktifkan **Google**, simpan.
3. Masih di **Authentication** → tab **Settings** → **Authorized domains**.
   Pastikan domain tempat web diakses terdaftar:
   - `localhost` (saat dijalankan lewat `python -m http.server`)
   - domain GitHub Pages / hosting milikmu
4. Di Google Cloud Console, pastikan OAuth Client ID bertipe **Web application**
   dengan *Authorized JavaScript origins* yang sama.

> Catatan: `GOOGLE_WEB_CLIENT_ID` di Android (`...7344plh...apps.googleusercontent.com`)
> adalah client ID Web untuk proyek ini. Firebase JS SDK akan memakai client ID yang
> sesuai dengan konfigurasi Web App yang kamu daftarkan.

## 4. Atur aturan Realtime Database

Firebase Console → **Realtime Database** → tab **Rules**, lalu simpan:

```json
{
  "rules": {
    "users": {
      "$uid": {
        ".read": "auth != null && auth.uid === $uid",
        ".write": "auth != null && auth.uid === $uid"
      }
    }
  }
}
```

Ini memastikan satu akun hanya bisa membaca/menulis datanya sendiri.

## 5. Cara pakai

1. Jalankan web lewat HTTP (disarankan, karena `getUserMedia`/Firebase butuh origin):
   ```bash
   cd web
   python -m http.server 8080
   ```
   lalu buka `http://localhost:8080`.
2. Buka **Pengaturan → Akun & sinkronisasi → Masuk dengan Google**.
3. Jika di perangkat sudah ada catatan lokal, akan muncul pilihan:
   - **Mulai dari cloud** — pakai data akun saja.
   - **Gabungkan** — catatan lokal digabung dengan data cloud (yang lebih baru menang).
4. Tombol **Sinkronkan sekarang** memaksa sinkronisasi. Sakelar **Sinkronisasi otomatis**
   menjalankan sinkronisasi 4 detik setelah perubahan dan saat halaman dibuka.

---

## Struktur data di cloud

Sama persis dengan Android:

```
users/{uid}/
  notes/{noteId}        = JSON string (Note)
  categories/{folderId} = JSON string (Category)
  revisions/{revId}     = JSON string (Revision)
  settings              = JSON string (AppSettings)
```

Konflik diselesaikan per item berdasarkan `updatedAt` / `createdAt` / `settingsUpdatedAt`
(nilai terbaru menang). Penghapusan permanen memakai tombstone agar item tidak muncul lagi.

## Batasan yang sama dengan Android

- Gambar dan rekaman audio **disimpan lokal** (di web: data URL di `localStorage`),
  tidak ikut tersinkron ke Firebase. Pindahkan media lewat **Ekspor backup JSON**.
- Penghapusan permanen antarperangkat memakai tombstone lokal; untuk kondisi yang benar-benar
  bersih, gunakan backup/restore manual.
- `localStorage` browser biasanya berukuran ±5 MB. Kompresi gambar otomatis
  (maks. 1600 px, JPEG kualitas 86) sudah dilakukan sebelum disimpan.

## Troubleshooting

| Gejala | Penyebab / solusi |
|---|---|
| "Firebase Web App ID belum diisi" | `appId` di `sync.js` masih placeholder |
| Pop-up Google diblokir | Izinkan pop-up untuk alamat web tersebut |
| `auth/unauthorized-domain` | Tambahkan domain di *Authorized domains* Firebase |
| `permission-denied` | Cek Rules Realtime Database seperti di atas |
| Sinkronisasi tidak jalan | Cek koneksi internet dan sakelar *Sinkronisasi otomatis* |
