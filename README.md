> 📦 **Deploy ke Netlify?** Baca **README-NETLIFY.md** dulu — ada perubahan
> penting di backend (penyimpanan data, login, upload file, bot Telegram)
> supaya kompatibel dengan Netlify Functions.

# Agenda Sekretariat (3 Role + Notifikasi Telegram)

Aplikasi web untuk mengelola jadwal/agenda dengan 3 role:

- **Admin** (Anda) — kelola user & hubungkan akun Telegram, akses penuh ke semua agenda.
- **Sekretaris** (Mba Lisa) — tambah/edit/hapus agenda.
- **Kepala Sekretariat** (Pak Amir) — lihat agenda, ubah status (Dilihat / Ditindaklanjuti / Selesai), menerima notifikasi Telegram otomatis saat ada agenda baru.

## Alur yang diminta

```
Lisa tambah agenda baru
        │
        ▼
Server simpan agenda + kirim pesan Telegram ke Amir (via Bot API)
        │
        ▼
Amir menerima notifikasi di Telegram, berisi tombol "Lihat di Agenda"
        │
        ▼
Amir tap tombol → dibuka browser → langsung ke web, agenda ter-highlight
```

Tombol notifikasi berisi deep link: `BASE_URL/?agendaId=123`. Saat halaman
dibuka, `app.js` membaca `agendaId` dari URL, memuat tanggal agenda tersebut,
lalu men-scroll & meng-highlight kartu itu otomatis. Jika Amir belum login,
ia akan diarahkan ke halaman login dulu, lalu (opsional, lihat bagian
"Pengembangan lanjut") bisa diarahkan otomatis kembali ke agenda tsb.

## Struktur proyek

```
agenda-app/
├─ src/
│  ├─ server.js       # Express app + semua route API
│  ├─ db.js           # Penyimpanan JSON sederhana (data/db.json)
│  ├─ auth.js         # Middleware login & role-check
│  ├─ telegram.js      # Bot Telegram: tangkap /start & kirim notifikasi
│  └─ seed.js          # Skrip pembuat 3 akun awal
├─ public/             # Frontend (HTML/CSS/JS polos, tanpa build step)
├─ data/db.json         # "Database" — dibuat otomatis saat pertama jalan
├─ .env.example
└─ package.json
```

Kenapa JSON file, bukan SQL? Supaya `npm install` tidak perlu compile native
module apa pun — cukup `npm install` lalu langsung jalan di komputer mana
pun yang ada Node.js. Kalau nanti datanya sudah besar/multi-server, tinggal
ganti isi `src/db.js` ke Postgres/SQLite tanpa mengubah route lain.

## 1. Install

Butuh Node.js 18+.

```bash
cd agenda-app
npm install
cp .env.example .env
```

Isi `.env`:

```
PORT=3000
NODE_ENV=development
BASE_URL=http://localhost:3000   # ganti setelah deploy, lihat bagian "Deploy publik" di bawah
SESSION_SECRET=<string acak panjang>
TELEGRAM_BOT_TOKEN=<dari BotFather>
TELEGRAM_ENABLED=1
```

## 2. Buat akun awal (Admin, Lisa, Amir)

```bash
npm run seed
```

Ini mencetak username/password default, misalnya:

```
admin / admin123   (role: admin)
lisa  / lisa123     (role: sekretaris)
amir  / amir123     (role: kepala)
```

**Segera login dan ganti password masing-masing** — aplikasi akan
menampilkan pengingat setelah login pertama.

## 3. Buat bot Telegram

1. Buka Telegram, chat ke **@BotFather**.
2. Kirim `/newbot`, ikuti instruksi (nama bot bebas, username harus
   berakhiran `bot`, misal `SekretariatAgendaBot`).
3. BotFather memberi **token** — salin ke `TELEGRAM_BOT_TOKEN` di `.env`.

## 4. Jalankan aplikasi

```bash
npm start
```

Buka `http://localhost:3000`, login sebagai admin.

## 5. Hubungkan Telegram Pak Amir

1. Pak Amir buka bot Telegram yang sudah dibuat, kirim `/start`.
2. Bot akan membalas bahwa chat ID-nya sudah tercatat dan menunggu
   dihubungkan.
3. Admin login ke web → tab **"Kelola User & Telegram"** → di bagian
   "Chat Telegram Menunggu Dihubungkan", pilih nama Amir dari dropdown →
   klik **Hubungkan**.
4. Setelah terhubung, setiap kali Lisa menambah agenda baru, Amir otomatis
   dapat notifikasi.

## Deploy publik — bisa diakses client dari mana saja, WiFi apapun

Kalau requirement-nya "siapapun bisa buka dari jaringan manapun, kapan
saja", solusinya memang deploy ke server publik dengan URL tetap — bukan
lagi tunnel/LAN. Ini rekomendasi jujur soal opsinya:

| Opsi | Biaya | Data aman saat server restart? | Cocok untuk |
|---|---|---|---|
| **Render — plan Starter** | ~US$7/bulan | ✅ Ya (disk persisten) | Direkomendasikan — testing client yang datanya harus tetap ada |
| Render — plan Free | Gratis | ❌ Tidak — disk sementara, ke-reset tiap kali service "tidur" lalu bangun lagi | Cuma untuk lihat-lihat tampilan/UI, bukan buat input data sungguhan |
| VPS sendiri (mis. Contabo/DigitalOcean) | ~US$4–6/bulan | ✅ Ya | Kalau mau kontrol penuh, effort setup lebih besar (Nginx, PM2, dst) |

Untuk kasus Anda (client mau coba input agenda beneran, notifikasi
Telegram, dst — datanya harus tetap ada), **plan Starter Render** paling
masuk akal: murah, setup 10 menit, sudah saya siapkan konfigurasinya
(`render.yaml`).

### Langkah deploy ke Render

1. **Push project ini ke GitHub** (Render deploy dari repo Git):
   ```bash
   cd agenda-app
   git init
   git add .
   git commit -m "Agenda Sekretariat"
   # buat repo kosong di GitHub dulu, lalu:
   git remote add origin <url-repo-github-anda>
   git branch -M main
   git push -u origin main
   ```
2. Login ke [render.com](https://render.com) → **New** → **Blueprint** →
   pilih repo GitHub yang baru di-push. Render otomatis membaca
   `render.yaml` di project ini (sudah termasuk konfigurasi disk
   persisten, health check, dan env var yang dibutuhkan).
3. Saat diminta, isi 2 env var yang sengaja dikosongkan demi keamanan:
   - `TELEGRAM_BOT_TOKEN` → token dari @BotFather
   - `BASE_URL` → **isi setelah service pertama kali jadi**, karena Render
     baru kasih tahu URL final (`https://agenda-sekretariat-xxxx.onrender.com`)
     setelah service dibuat. Setelah tahu URL-nya, buka tab **Environment**
     di dashboard Render, isi `BASE_URL` dengan URL tersebut, service akan
     redeploy otomatis.
4. Selesai. URL `https://agenda-sekretariat-xxxx.onrender.com` itu yang
   dibagikan ke Lisa & Amir — bisa dibuka dari WiFi/jaringan apapun,
   kapan saja, tanpa tunnel, tanpa harus komputer Anda menyala.
5. Jalankan `npm run seed` **sekali** lewat Render Shell (tab *Shell* di
   dashboard service) supaya akun admin/Lisa/Amir awal langsung ada di
   server, bukan cuma di lokal:
   ```bash
   npm run seed
   ```

Kalau nanti sudah pakai domain sendiri (bukan `*.onrender.com`), tinggal
tambahkan custom domain di Render dan update `BASE_URL` — tidak ada
perubahan kode lagi yang dibutuhkan.

### Kalau tetap mau coba dulu tanpa keluar biaya

Boleh pakai plan Free Render untuk sekadar menunjukkan tampilan & alur ke
client — jalannya sama persis. Yang perlu disadari: setelah ~15 menit
tanpa trafik service akan "tidur", lalu saat dibuka lagi butuh beberapa
detik untuk bangun, **dan data yang sempat diinput bisa hilang** karena
disk-nya tidak persisten di plan gratis. Begitu client sudah setuju lanjut
dan mau input data sungguhan, tinggal upgrade ke Starter dari dashboard
Render — data yang ada saat itu tidak akan hilang lagi setelahnya.

## Lampiran file (upload & lihat langsung, tanpa perlu download)

- **Sekretaris/Admin**: di tiap kartu agenda ada tombol **"📎 Upload PDF"** — khusus PDF (maks 25MB per file, tipe lain otomatis ditolak). Bisa upload lebih dari satu file per agenda, dan bisa dihapus lagi.
- **Semua role** (termasuk Kepala): klik **"👁 Lihat"** di kartu yang sama untuk membuka PDF-nya langsung dalam popup di halaman — tidak perlu download atau buka aplikasi lain.
- File dibatasi PDF supaya bisa ditampilkan langsung di browser lewat popup tadi; tipe file lain (gambar, docx, dll.) sengaja belum didukung di versi ini.
- File fisik disimpan di `data/uploads/` (ikut folder `DATA_DIR` yang sama dengan `db.json` — jadi otomatis ikut persisten juga kalau di-deploy pakai `render.yaml`, tidak perlu setting tambahan).

## Tampilan di HP

Layout sudah responsif — tab, kartu agenda, form, tabel user, dan popup PDF viewer otomatis menyesuaikan ke satu kolom & ukuran layar kecil di HP. Tidak perlu setting tambahan, tinggal dibuka dari browser HP seperti biasa.

## Tampilan agenda: "Semua Jadwal" vs "Per Tanggal"

- **📋 Semua Jadwal** (tampilan default saat dibuka) — semua agenda, yang sudah lewat maupun yang akan datang, ditampilkan sekaligus dan dikelompokkan per tanggal (mirip tampilan Agenda/Schedule di Google Calendar). Halaman otomatis scroll ke bagian "Hari Ini" saat dibuka, dan ada tombol **"🔵 Lompat ke Hari Ini"** untuk kembali kapan saja. Grup tanggal yang sudah lewat ditampilkan lebih pudar supaya fokus tetap ke hari ini & ke depan, tapi tetap bisa di-scroll untuk lihat riwayat.
- **📅 Per Tanggal** — tampilan lama, satu hari dengan tombol navigasi ‹ › dan "Hari Ini", masih tersedia untuk yang mau fokus input/lihat di tanggal tertentu saja.

Ini menjawab kebutuhan supaya Pak Amir (atau siapapun) tidak perlu klik tanggal satu per satu untuk tahu ada agenda apa saja yang terlewat atau yang akan datang — tinggal buka aplikasi, semuanya langsung kelihatan.

## Ringkasan hak akses tiap role

| Aksi | Admin | Sekretaris (Lisa) | Kepala (Amir) |
|---|---|---|---|
| Tambah agenda | ✅ | ✅ | ❌ |
| Edit/hapus semua agenda | ✅ | hanya miliknya sendiri | ❌ |
| Ubah status agenda (Dilihat/Ditindaklanjuti/Selesai) | ✅ | ❌ | ✅ |
| Kelola user & hubungkan Telegram | ✅ | ❌ | ❌ |
| Upload file ke agenda | ✅ (semua) | ✅ (miliknya sendiri) | ❌ |
| Lihat/unduh file lampiran | ✅ | ✅ | ✅ |
| Terima notifikasi Telegram agenda baru | — | — | ✅ (jika sudah terhubung) |

## Pengembangan lanjut (belum termasuk di versi ini, sesuai arahan untuk fokus dulu ke inti alur)

Beberapa hal yang biasanya menyusul setelah alur inti ini stabil, dan bisa
dikerjakan begitu ada kabar lanjutan dari Anda:

- Redirect otomatis kembali ke `?agendaId=` setelah login (saat ini
  fallback-nya: user login dulu, lalu buka lagi link notifikasi/tab agenda).
- Notifikasi juga ke grup Telegram (bukan cuma personal chat), kalau
  dibutuhkan lebih dari satu Kepala/atasan.
- Riwayat perubahan (audit log) per agenda.
- Reminder H-1 / pengingat otomatis terjadwal (cron) via Telegram.
- Export agenda mingguan/bulanan ke PDF atau Excel.

Kabari saja fitur mana yang mau diprioritaskan berikutnya.
