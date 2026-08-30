const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");
const db = require("./db");

// ---------------------------------------------------------------------------
// KENAPA FILE INI BERBEDA DARI VERSI ASLI:
//
// Versi asli pakai multer.diskStorage — file PDF hasil upload Lisa langsung
// ditulis ke folder data/uploads/ di disk server. Sama seperti db.json,
// ini TIDAK BISA dipakai di Netlify Functions (disk read-only / sementara).
//
// SOLUSI: file disimpan sebagai BINARY di Netlify Blobs (bukan disk), dengan
// multer.memoryStorage() supaya file ditangkap di memori dulu (req.file.buffer)
// sebelum kita upload manual ke Blobs. Sama seperti db.js, ada fallback ke
// disk lokal kalau Netlify Blobs tidak tersedia (mis. saat `node src/server.js`
// biasa tanpa `netlify dev`).
//
// KETERBATASAN PENTING DI NETLIFY (baca README-NETLIFY.md untuk detail):
// Netlify Functions punya batas ukuran request/response (~6MB per panggilan).
// Karena itu MAX_FILE_SIZE diturunkan jadi lebih kecil dari versi asli (25MB)
// supaya upload & lihat-PDF tetap berhasil saat di-deploy ke Netlify. Kalau
// nanti aplikasi ini di-host di tempat lain (VPS/Render/dst, bukan Netlify),
// batas ini bisa dinaikkan lagi lewat env var MAX_FILE_SIZE_MB.
// ---------------------------------------------------------------------------

const UPLOADS_DIR = path.join(db.DATA_DIR, "uploads");
const BLOB_STORE_NAME = "agenda-uploads";

const MAX_FILE_SIZE_MB = Number(process.env.MAX_FILE_SIZE_MB) || 4; // default aman untuk Netlify Functions
const MAX_FILE_SIZE = MAX_FILE_SIZE_MB * 1024 * 1024;

let blobsStore = null;
let blobsChecked = false;
let blobsAvailable = false;

function getBlobStore() {
  if (blobsChecked) return blobsAvailable ? blobsStore : null;
  blobsChecked = true;
  try {
    const { getStore } = require("@netlify/blobs");
    blobsStore = getStore(BLOB_STORE_NAME);
    blobsAvailable = true;
  } catch (e) {
    blobsAvailable = false;
  }
  return blobsAvailable ? blobsStore : null;
}

function ensureUploadsDir() {
  if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// multer: tangkap file di memori (bukan langsung ke disk), supaya bisa kita
// arahkan sendiri ke Blobs atau ke disk lokal tergantung environment.
const storage = multer.memoryStorage();

// Hanya PDF yang diterima — sama seperti versi asli, supaya Pak Amir bisa
// langsung lihat isinya di popup tanpa perlu download.
function fileFilter(req, file, cb) {
  const isPdfMime = file.mimetype === "application/pdf";
  const isPdfExt = path.extname(file.originalname).toLowerCase() === ".pdf";
  if (isPdfMime && isPdfExt) return cb(null, true);
  cb(new Error("Hanya file PDF yang diperbolehkan"));
}

const upload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter,
});

function nextAttachmentId(data) {
  data.nextAttachmentId = data.nextAttachmentId || 1;
  return data.nextAttachmentId++;
}

// Simpan file fisik (buffer di memori) ke tempat penyimpanan yang aktif,
// lalu simpan metadata-nya ke agenda item. Dipanggil setelah multer selesai
// menangkap file ke memori (req.file.buffer).
//
// PENTING (beda dari versi asli): fungsi ini TIDAK memanggil db.read()/db.write()
// sendiri lagi. `data` dan `item` diberikan oleh pemanggil (server.js), dan
// pemanggil-lah yang bertanggung jawab memanggil db.write(data) satu kali di
// akhir. Ini disengaja: karena db.read() ke Netlify Blobs adalah panggilan
// jaringan baru setiap kali (tidak di-cache di memori seperti versi file
// lokal semula), memanggil db.read() lagi di sini akan mengembalikan OBJEK
// LAIN yang terpisah dari `data`/`item` yang sedang dipegang pemanggil —
// akibatnya perubahan attachment bisa hilang saat ditulis. Dengan menerima
// `data`/`item` dari pemanggil, keduanya dijamin merujuk ke objek yang sama.
async function attachToAgenda(data, item, file, uploadedBy) {
  const ext = path.extname(file.originalname).slice(0, 20);
  const storedName = `${crypto.randomBytes(16).toString("hex")}${ext}`;

  const store = getBlobStore();
  if (store) {
    await store.set(storedName, file.buffer, { metadata: { mimeType: file.mimetype } });
  } else {
    ensureUploadsDir();
    fs.writeFileSync(path.join(UPLOADS_DIR, storedName), file.buffer);
  }

  const attachment = {
    id: nextAttachmentId(data),
    originalName: file.originalname,
    storedName,
    mimeType: file.mimetype || "application/octet-stream",
    size: file.size,
    uploadedBy: uploadedBy.id,
    uploadedByName: uploadedBy.name,
    uploadedAt: new Date().toISOString(),
  };
  item.attachments = item.attachments || [];
  item.attachments.push(attachment);
  return attachment;
}

// Sama seperti attachToAgenda: TIDAK memanggil db.write() sendiri.
// Pemanggil (server.js) wajib memanggil db.write(data) setelah ini.
async function removeAttachment(item, attachmentId) {
  item.attachments = item.attachments || [];
  const idx = item.attachments.findIndex((a) => a.id === Number(attachmentId));
  if (idx === -1) return null;
  const [removed] = item.attachments.splice(idx, 1);

  const store = getBlobStore();
  if (store) {
    await store.delete(removed.storedName);
  } else {
    const filePath = path.join(UPLOADS_DIR, removed.storedName);
    fs.unlink(filePath, (err) => {
      if (err && err.code !== "ENOENT") console.error("[uploads] Gagal hapus file fisik:", err.message);
    });
  }
  return removed;
}

// Ambil isi file (dipakai saat Pak Amir "lihat/download" lampiran). Mengembalikan
// Buffer, bukan path — karena di Netlify tidak selalu ada path fisik di disk.
async function getFileBuffer(attachment) {
  const store = getBlobStore();
  if (store) {
    const arrayBuffer = await store.get(attachment.storedName, { type: "arrayBuffer" });
    if (!arrayBuffer) return null;
    return Buffer.from(arrayBuffer);
  }
  const filePath = path.join(UPLOADS_DIR, attachment.storedName);
  if (!fs.existsSync(filePath)) return null;
  return fs.readFileSync(filePath);
}

module.exports = {
  upload,
  attachToAgenda,
  removeAttachment,
  getFileBuffer,
  UPLOADS_DIR,
  MAX_FILE_SIZE,
  MAX_FILE_SIZE_MB,
};
