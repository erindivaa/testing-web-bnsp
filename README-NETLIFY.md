# Agenda Sekretariat — Versi Netlify

Versi ini adalah hasil adaptasi dari aplikasi Express aslinya supaya bisa
di-deploy ke **https://app.netlify.com**. Fokus utama: fitur **upload
lampiran oleh Sekretaris (Lisa)** dan fitur **lihat/download lampiran oleh
Kepala Sekretariat (Amir)** dipastikan tetap bisa jalan di Netlify.

## Apa yang diubah, dan kenapa

Netlify itu **hosting statis + serverless functions**: tidak ada server yang
nyala terus-menerus, dan tidak ada disk permanen. Tiga hal di aplikasi asli
yang mengandalkan "server nyala terus + disk lokal" diganti:

| Fitur asli | Masalah di Netlify | Solusi di versi ini |
|---|---|---|
| `express-session` (sesi login di memori) | Tiap request bisa kena instance function berbeda → user ke-logout acak | Cookie JWT (stateless) — lihat `src/sessionAuth.js` |
| `data/db.json` di disk | Disk read-only / hilang tiap saat | **Netlify Blobs** — lihat `src/db.js` |
| Upload PDF ke disk (`multer.diskStorage`) | Sama seperti di atas | File disimpan di **Netlify Blobs** — lihat `src/uploads.js` |
| Bot Telegram mode `polling` | Butuh proses nyala terus, mustahil di serverless | Mode **webhook** — lihat `src/telegram.js` |

Semua route API (`/api/...`) tetap sama persis dari sisi frontend
(`public/js/app.js` **tidak diubah sama sekali**) — perubahan di atas hanya
di sisi backend.

## Keterbatasan penting

- **Ukuran file PDF dibatasi ~4MB** (`MAX_FILE_SIZE_MB` di `.env`), bukan 25MB
  seperti versi asli. Ini karena Netlify Functions punya batas ukuran
  request/response sekitar 6MB. Kalau nanti butuh file lebih besar, aplikasi
  ini perlu dipindah ke hosting yang mendukung proses nyala terus (Render,
  Railway, VPS, dst) — bukan keterbatasan yang bisa diakali di Netlify biasa.
- **Netlify Blobs** dipakai sebagai "database" — cocok untuk skala kantor
  kecil-menengah seperti ini, tapi bukan database relasional sungguhan.
  Data tetap persisten antar-deploy selama Anda tidak menghapus site-nya.

## Cara deploy

1. **Push project ini ke GitHub/GitLab** (atau drag-drop folder langsung di
   dashboard Netlify kalau tidak pakai Git).
2. Di **app.netlify.com** → "Add new site" → hubungkan ke repo ini.
   Netlify otomatis membaca `netlify.toml` (publish dir `public`, functions
   di `netlify/functions`, build command `npm install`).
3. Di **Site settings → Environment variables**, isi minimal:
   - `SESSION_SECRET` — string acak panjang (wajib, jangan pakai nilai default)
   - `NODE_ENV` = `production`
   - `BASE_URL` = URL Netlify Anda, mis. `https://nama-app-anda.netlify.app`
   - (opsional) `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ENABLED=1`
   - (opsional) `MAX_FILE_SIZE_MB` kalau ingin ubah batas ukuran upload
4. **Aktifkan Netlify Blobs**: otomatis aktif untuk semua site Netlify sejak
   akun Netlify Anda mendukungnya — tidak perlu setup tambahan, `@netlify/blobs`
   akan langsung terhubung ke storage milik site ini saat deploy.
5. Deploy. Setelah live, buat user awal — pilih salah satu:
   - Cara termudah: jalankan `netlify dev` di komputer (yang otomatis
     tersambung ke Blobs project ini via Netlify CLI), lalu `npm run seed`.
   - Atau: buat 1 admin manual dulu (lihat catatan di `src/seed.js`), lalu
     tambah user lain lewat panel **Kelola User** di aplikasi.
   - Akun default kalau pakai `npm run seed`: `admin/admin123`,
     `lisa/lisa123` (role sekretaris), `amir/amir123` (role kepala) —
     **segera ganti password** setelah login pertama.
6. **(Opsional) Aktifkan bot Telegram**, setelah site live:
   ```
   TELEGRAM_BOT_TOKEN=xxxx BASE_URL=https://nama-app-anda.netlify.app npm run set-telegram-webhook
   ```

## Menjalankan lokal untuk development

```
npm install
cp .env.example .env   # lalu isi sesuai kebutuhan
npm run seed            # sekali saja, isi 3 user awal
npm run dev
```

Mode ini otomatis fallback ke `data/db.json` & `data/uploads/` di disk lokal
(karena Netlify Blobs tidak tersedia di luar konteks Netlify), jadi tetap
bisa dites tanpa perlu koneksi ke Netlify sama sekali.

Untuk menguji perilaku yang **persis sama seperti di production Netlify**
(termasuk Netlify Blobs & redirect di `netlify.toml`), pakai Netlify CLI:

```
npm install -g netlify-cli
netlify link      # hubungkan ke site Netlify Anda
netlify dev
```

## Alur yang paling penting untuk dites

1. Login sebagai **lisa** (sekretaris) → buat agenda baru → buka agenda →
   **upload lampiran PDF**.
2. Logout, login sebagai **amir** (kepala) → buka agenda yang sama →
   lampiran PDF harus **tampil inline** (bisa dilihat langsung tanpa
   download).
