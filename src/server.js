require("dotenv").config();
const express = require("express");
const cookieParser = require("cookie-parser");
const bcrypt = require("bcryptjs");
const path = require("path");

const db = require("./db");
const telegram = require("./telegram");
const { requireLogin, requireRole } = require("./auth");
const { attachSession, createSessionCookie } = require("./sessionAuth");
const { getLocalIPs } = require("./network");
const uploadsModule = require("./uploads");

const app = express();
const PORT = process.env.PORT || 3000;

app.set("trust proxy", 1);

app.use(express.json());
app.use(cookieParser());
app.use(attachSession); // pengganti express-session, lihat src/sessionAuth.js
app.use(express.static(path.join(__dirname, "..", "public")));

app.get("/healthz", (req, res) => res.status(200).send("ok"));

const VALID_TAGS = ["Agendakan", "Mewakili Kepala", "Dadakan", "Ditindaklanjuti"];
const VALID_STATUS = ["baru", "dilihat", "ditindaklanjuti", "selesai"];

function publicUser(u) {
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    role: u.role,
    telegramChatId: u.telegramChatId || null,
    mustChangePassword: !!u.mustChangePassword,
  };
}

// ---------- AUTH ----------

app.post("/api/login", async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: "Username dan password wajib diisi" });

  const data = await db.read();
  const user = data.users.find((u) => u.username.toLowerCase() === String(username).toLowerCase());
  if (!user || !bcrypt.compareSync(password, user.passwordHash)) {
    return res.status(401).json({ error: "Username atau password salah" });
  }

  createSessionCookie(res, user); // set cookie JWT (pengganti req.session.userId = ...)
  res.json({ user: publicUser(user) });
});

app.post("/api/logout", (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get("/api/me", requireLogin, async (req, res) => {
  const data = await db.read();
  const user = data.users.find((u) => u.id === req.session.userId);
  if (!user) return res.status(401).json({ error: "Sesi tidak valid" });
  res.json({ user: publicUser(user) });
});

app.post("/api/change-password", requireLogin, async (req, res) => {
  const { newPassword } = req.body || {};
  if (!newPassword || newPassword.length < 6) {
    return res.status(400).json({ error: "Password baru minimal 6 karakter" });
  }
  const data = await db.read();
  const user = data.users.find((u) => u.id === req.session.userId);
  user.passwordHash = bcrypt.hashSync(newPassword, 10);
  user.mustChangePassword = false;
  await db.write(data);
  res.json({ ok: true });
});

// ---------- AGENDA ----------

app.get("/api/agenda", requireLogin, async (req, res) => {
  const data = await db.read();
  let items = data.agenda;
  if (req.query.tanggal) items = items.filter((a) => a.tanggal === req.query.tanggal);
  items = items.slice().sort((a, b) => (a.tanggal + a.jam).localeCompare(b.tanggal + b.jam));
  res.json({ items });
});

app.get("/api/agenda/:id", requireLogin, async (req, res) => {
  const data = await db.read();
  const item = data.agenda.find((a) => a.id === Number(req.params.id));
  if (!item) return res.status(404).json({ error: "Agenda tidak ditemukan" });
  res.json({ item });
});

// Hanya sekretaris & admin yang boleh membuat agenda
app.post("/api/agenda", requireRole("sekretaris", "admin"), async (req, res) => {
  const { tanggal, jam, asalSurat, keterangan, tags } = req.body || {};
  if (!tanggal || !jam || !asalSurat || !keterangan) {
    return res.status(400).json({ error: "tanggal, jam, asalSurat, dan keterangan wajib diisi" });
  }
  const cleanTags = Array.isArray(tags) ? tags.filter((t) => VALID_TAGS.includes(t)) : [];

  const data = await db.read();
  const creator = data.users.find((u) => u.id === req.session.userId);
  const item = {
    id: data.nextAgendaId++,
    tanggal,
    jam,
    asalSurat: String(asalSurat).trim(),
    keterangan: String(keterangan).trim(),
    tags: cleanTags,
    status: "baru",
    createdBy: creator.id,
    createdByName: creator.name,
    createdAt: new Date().toISOString(),
  };
  data.agenda.push(item);
  await db.write(data);

  telegram.notifyNewAgenda(item, creator.name).catch((e) => console.error("[telegram] notify error:", e.message));

  res.status(201).json({ item });
});

app.put("/api/agenda/:id", requireLogin, async (req, res) => {
  const data = await db.read();
  const item = data.agenda.find((a) => a.id === Number(req.params.id));
  if (!item) return res.status(404).json({ error: "Agenda tidak ditemukan" });

  const user = data.users.find((u) => u.id === req.session.userId);
  const isOwnerOrAdmin = user.role === "admin" || (user.role === "sekretaris" && item.createdBy === user.id);
  const isKepala = user.role === "kepala";

  if (!isOwnerOrAdmin && !isKepala) {
    return res.status(403).json({ error: "Anda tidak punya akses untuk mengubah agenda ini" });
  }

  if (isKepala && !isOwnerOrAdmin) {
    const { status } = req.body || {};
    if (!status || !VALID_STATUS.includes(status)) {
      return res.status(400).json({ error: "Status tidak valid" });
    }
    item.status = status;
    await db.write(data);
    telegram.notifyStatusUpdate(item, user.name).catch((e) => console.error("[telegram] notify error:", e.message));
    return res.json({ item });
  }

  const { tanggal, jam, asalSurat, keterangan, tags, status } = req.body || {};
  if (tanggal) item.tanggal = tanggal;
  if (jam) item.jam = jam;
  if (asalSurat) item.asalSurat = String(asalSurat).trim();
  if (keterangan) item.keterangan = String(keterangan).trim();
  if (Array.isArray(tags)) item.tags = tags.filter((t) => VALID_TAGS.includes(t));
  if (status && VALID_STATUS.includes(status)) item.status = status;

  await db.write(data);
  res.json({ item });
});

app.delete("/api/agenda/:id", requireLogin, async (req, res) => {
  const data = await db.read();
  const item = data.agenda.find((a) => a.id === Number(req.params.id));
  if (!item) return res.status(404).json({ error: "Agenda tidak ditemukan" });

  const user = data.users.find((u) => u.id === req.session.userId);
  const canDelete = user.role === "admin" || (user.role === "sekretaris" && item.createdBy === user.id);
  if (!canDelete) return res.status(403).json({ error: "Anda tidak punya akses untuk menghapus agenda ini" });

  data.agenda = data.agenda.filter((a) => a.id !== item.id);
  await db.write(data);
  res.json({ ok: true });
});

// ---------- LAMPIRAN FILE (upload oleh Sekretaris/Admin — mis. Lisa, dilihat semua role — mis. Amir) ----------

// Upload file baru ke sebuah agenda. Hanya pemilik agenda (sekretaris) atau admin.
app.post("/api/agenda/:id/attachments", requireLogin, async (req, res) => {
  const data = await db.read();
  const item = data.agenda.find((a) => a.id === Number(req.params.id));
  if (!item) return res.status(404).json({ error: "Agenda tidak ditemukan" });

  const user = data.users.find((u) => u.id === req.session.userId);
  const canUpload = user.role === "admin" || (user.role === "sekretaris" && item.createdBy === user.id);
  if (!canUpload) return res.status(403).json({ error: "Anda tidak punya akses untuk mengunggah file ke agenda ini" });

  uploadsModule.upload.single("file")(req, res, async (err) => {
    if (err) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({ error: `Ukuran file maksimal ${uploadsModule.MAX_FILE_SIZE_MB}MB` });
      }
      if (err.message === "Hanya file PDF yang diperbolehkan") {
        return res.status(400).json({ error: err.message });
      }
      console.error("[upload] error:", err.message);
      return res.status(400).json({ error: "Gagal mengunggah file: " + err.message });
    }
    if (!req.file) return res.status(400).json({ error: "Tidak ada file yang dikirim" });

    try {
      // `data`/`item` di sini adalah objek yang sama yang dibaca di awal
      // handler ini (lihat komentar di src/uploads.js kenapa ini penting).
      const attachment = await uploadsModule.attachToAgenda(data, item, req.file, user);
      await db.write(data);
      res.status(201).json({ attachment, item });
    } catch (e) {
      console.error("[upload] gagal menyimpan file:", e.message);
      res.status(500).json({ error: "Gagal menyimpan file di penyimpanan" });
    }
  });
});

// Lihat/unduh file (dipakai Pak Amir untuk membuka lampiran). ?download=1 untuk paksa download,
// default: tampil inline di browser (PDF).
app.get("/api/agenda/:id/attachments/:attId", requireLogin, async (req, res) => {
  const data = await db.read();
  const item = data.agenda.find((a) => a.id === Number(req.params.id));
  if (!item) return res.status(404).json({ error: "Agenda tidak ditemukan" });

  const attachment = (item.attachments || []).find((a) => a.id === Number(req.params.attId));
  if (!attachment) return res.status(404).json({ error: "File tidak ditemukan" });

  const buffer = await uploadsModule.getFileBuffer(attachment);
  if (!buffer) return res.status(404).json({ error: "File fisik tidak ditemukan di penyimpanan" });

  const forceDownload = req.query.download === "1";
  res.setHeader("Content-Type", attachment.mimeType);
  res.setHeader(
    "Content-Disposition",
    `${forceDownload ? "attachment" : "inline"}; filename="${encodeURIComponent(attachment.originalName)}"`
  );
  res.send(buffer);
});

// Hapus lampiran. Hanya pemilik agenda (sekretaris) atau admin.
app.delete("/api/agenda/:id/attachments/:attId", requireLogin, async (req, res) => {
  const data = await db.read();
  const item = data.agenda.find((a) => a.id === Number(req.params.id));
  if (!item) return res.status(404).json({ error: "Agenda tidak ditemukan" });

  const user = data.users.find((u) => u.id === req.session.userId);
  const canDelete = user.role === "admin" || (user.role === "sekretaris" && item.createdBy === user.id);
  if (!canDelete) return res.status(403).json({ error: "Anda tidak punya akses untuk menghapus file ini" });

  const removed = await uploadsModule.removeAttachment(item, req.params.attId);
  if (!removed) return res.status(404).json({ error: "File tidak ditemukan" });
  await db.write(data);
  res.json({ ok: true });
});

// ---------- ADMIN: USERS & TELEGRAM LINKING ----------

app.get("/api/users", requireRole("admin"), async (req, res) => {
  const data = await db.read();
  res.json({ users: data.users.map(publicUser), pendingTelegram: data.pendingTelegram });
});

app.post("/api/users", requireRole("admin"), async (req, res) => {
  const { username, password, name, role } = req.body || {};
  if (!username || !password || !name || !["admin", "sekretaris", "kepala"].includes(role)) {
    return res.status(400).json({ error: "Data user tidak lengkap / role tidak valid" });
  }
  const data = await db.read();
  if (data.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
    return res.status(409).json({ error: "Username sudah dipakai" });
  }
  const user = {
    id: data.nextUserId++,
    username,
    passwordHash: bcrypt.hashSync(password, 10),
    name,
    role,
    telegramChatId: null,
    mustChangePassword: true,
    createdAt: new Date().toISOString(),
  };
  data.users.push(user);
  await db.write(data);
  res.status(201).json({ user: publicUser(user) });
});

app.post("/api/users/:id/link-telegram", requireRole("admin"), async (req, res) => {
  const { chatId } = req.body || {};
  if (!chatId) return res.status(400).json({ error: "chatId wajib diisi" });

  const data = await db.read();
  const user = data.users.find((u) => u.id === Number(req.params.id));
  if (!user) return res.status(404).json({ error: "User tidak ditemukan" });

  user.telegramChatId = Number(chatId);
  data.pendingTelegram = data.pendingTelegram.filter((p) => p.chatId !== Number(chatId));
  await db.write(data);
  res.json({ user: publicUser(user) });
});

app.post("/api/users/:id/unlink-telegram", requireRole("admin"), async (req, res) => {
  const data = await db.read();
  const user = data.users.find((u) => u.id === Number(req.params.id));
  if (!user) return res.status(404).json({ error: "User tidak ditemukan" });
  user.telegramChatId = null;
  await db.write(data);
  res.json({ user: publicUser(user) });
});

app.delete("/api/users/:id", requireRole("admin"), async (req, res) => {
  const data = await db.read();
  if (Number(req.params.id) === req.session.userId) {
    return res.status(400).json({ error: "Tidak bisa menghapus akun sendiri" });
  }
  data.users = data.users.filter((u) => u.id !== Number(req.params.id));
  await db.write(data);
  res.json({ ok: true });
});

// SPA fallback — hanya dipakai saat jalan sebagai server Node biasa (lokal).
// Saat di Netlify, static file & SPA fallback ditangani oleh Netlify sendiri
// lewat publish directory + redirect di netlify.toml (hanya /api/* yang
// diarahkan ke function ini, lihat netlify.toml), bukan oleh route ini.
//
// Route ini TETAP ada sebagai jaga-jaga untuk path /api/... yang tidak
// cocok dengan route manapun di atas (typo, method salah, dst). Sengaja
// balas JSON 404, BUKAN sendFile(index.html): saat jalan di dalam Netlify
// Function, public/index.html belum tentu ikut ter-bundle oleh esbuild
// (itu file statis, bukan dependency JS), jadi sendFile bisa error 500.
// Untuk mode lokal (`node src/server.js`), request non-/api/... memang
// tidak pernah sampai ke sini karena sudah ditangani express.static di atas.
app.use((req, res) => {
  res.status(404).json({ error: "Rute tidak ditemukan" });
});

// ---------------------------------------------------------------------------
// Jalankan app.listen() HANYA kalau file ini dieksekusi langsung
// (`node src/server.js`, dipakai untuk development lokal). Saat file ini
// di-require oleh netlify/functions/api.js untuk dibungkus serverless-http,
// app.listen() TIDAK dipanggil — Netlify yang mengatur siklus hidup request.
// ---------------------------------------------------------------------------
if (require.main === module) {
  app.listen(PORT, () => {
    const ips = getLocalIPs();
    const base = (process.env.BASE_URL || "").trim();

    console.log("\n==============================================");
    console.log(" Agenda Sekretariat (mode lokal) berjalan!");
    console.log("==============================================");
    console.log(` Di komputer ini (browser sendiri) : http://localhost:${PORT}`);
    if (ips.length > 0) {
      ips.forEach((ip) => console.log(` Dari HP di WiFi yang sama          : http://${ip.address}:${PORT}`));
    }
    console.log("==============================================");
    console.log(db.isUsingBlobs() ? "\n💾 Penyimpanan data: Netlify Blobs" : "\n💾 Penyimpanan data: file lokal (data/db.json)");

    if (telegram.isEnabled()) {
      if (!base) {
        console.log("\n⚠️  BASE_URL kosong di .env — tombol notifikasi Telegram tidak akan punya link yang valid.");
      } else {
        console.log(`\n✅ Notifikasi Telegram akan memakai link: ${base}/?agendaId=...`);
      }
      console.log("ℹ️  Mode lokal ini TIDAK menerima update Telegram (webhook perlu URL publik).");
      console.log("   Jalankan `netlify dev` kalau ingin uji webhook Telegram secara lokal.");
    } else {
      console.log("\nℹ️  Bot Telegram nonaktif (isi TELEGRAM_BOT_TOKEN & set TELEGRAM_ENABLED=1 di .env untuk mengaktifkan).");
    }
    console.log("");
  });
}

module.exports = app;
