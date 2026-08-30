const fs = require("fs");
const path = require("path");

// ---------------------------------------------------------------------------
// KENAPA FILE INI BERBEDA DARI VERSI ASLI:
//
// Versi asli menyimpan semua data di file data/db.json di disk server.
// Itu TIDAK BISA dipakai di Netlify Functions karena filesystem di sana
// read-only (kecuali folder /tmp yang sementara dan hilang tiap kali function
// "tidur" lagi / pindah instance). Kalau tetap pakai fs.writeFileSync seperti
// semula, semua data (user, agenda, lampiran) akan HILANG setiap beberapa
// menit atau setiap kali ada deploy baru.
//
// SOLUSI: pakai Netlify Blobs (@netlify/blobs) — penyimpanan key-value bawaan
// Netlify yang PERSISTEN dan otomatis tersedia untuk Netlify Functions tanpa
// perlu setup database eksternal.
//
// Supaya `npm run dev` / `node src/server.js` di komputer sendiri (di luar
// `netlify dev`) tetap bisa jalan untuk development, modul ini otomatis
// fallback ke file lokal data/db.json kalau Netlify Blobs tidak tersedia di
// environment saat ini.
// ---------------------------------------------------------------------------

const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, "..", "data");
const DB_FILE = path.join(DATA_DIR, "db.json");
const BLOB_STORE_NAME = "agenda-db";
const BLOB_KEY = "db.json";

function defaultData() {
  return {
    users: [],
    agenda: [],
    pendingTelegram: [],
    nextAgendaId: 1,
    nextUserId: 1,
    nextAttachmentId: 1,
  };
}

// ---------- Mode lokal (file) — dipakai kalau Netlify Blobs tidak tersedia ----------

function ensureLocalDb() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify(defaultData(), null, 2));
  }
}

function readLocal() {
  ensureLocalDb();
  const raw = fs.readFileSync(DB_FILE, "utf-8");
  try {
    return JSON.parse(raw);
  } catch (e) {
    console.error("db.json rusak / tidak valid, membuat ulang dari kosong:", e.message);
    const fresh = defaultData();
    writeLocal(fresh);
    return fresh;
  }
}

function writeLocal(data) {
  ensureLocalDb();
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

// ---------- Mode Netlify Blobs ----------

let blobsStore = null;
let blobsChecked = false;
let blobsAvailable = false;

function getBlobStore() {
  if (blobsChecked) return blobsAvailable ? blobsStore : null;
  blobsChecked = true;
  try {
    // Import di dalam try/catch: kalau paket belum ter-install (mis. saat
    // masih menjalankan skrip lama) atau environment tidak punya konteks
    // Netlify, kita fallback dengan tenang ke penyimpanan file lokal.
    const { getStore } = require("@netlify/blobs");
    blobsStore = getStore(BLOB_STORE_NAME);
    blobsAvailable = true;
  } catch (e) {
    blobsAvailable = false;
  }
  return blobsAvailable ? blobsStore : null;
}

async function readBlob() {
  const store = getBlobStore();
  const raw = await store.get(BLOB_KEY, { type: "json" });
  if (!raw) {
    const fresh = defaultData();
    await store.setJSON(BLOB_KEY, fresh);
    return fresh;
  }
  return raw;
}

async function writeBlob(data) {
  const store = getBlobStore();
  await store.setJSON(BLOB_KEY, data);
}

// ---------- API publik (async, dipakai oleh seluruh aplikasi) ----------
//
// PENTING: read()/write() di versi asli itu SYNCHRONOUS. Di versi ini
// keduanya jadi ASYNC (mengembalikan Promise) karena Netlify Blobs adalah
// panggilan jaringan, bukan baca file lokal biasa. Semua pemanggil di
// server.js sudah disesuaikan untuk `await` fungsi-fungsi ini.

async function read() {
  if (getBlobStore()) return readBlob();
  return readLocal();
}

async function write(data) {
  if (getBlobStore()) return writeBlob(data);
  return writeLocal(data);
}

module.exports = { read, write, DB_FILE, DATA_DIR, isUsingBlobs: () => !!getBlobStore() };
