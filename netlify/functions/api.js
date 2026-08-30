// Entry point Netlify Function untuk seluruh REST API (/api/*).
//
// serverless-http membungkus aplikasi Express yang sama persis (src/server.js)
// supaya semua route (login, agenda, upload, users, dst.) tetap jalan tanpa
// perlu ditulis ulang jadi function terpisah satu-satu.
//
// Opsi `binary` di bawah PENTING untuk fitur upload PDF-nya Lisa: tanpa ini,
// body multipart/form-data akan rusak (di-treat sebagai teks) saat lewat
// jalur Netlify Function, dan multer gagal membaca file yang diunggah.
const serverless = require("serverless-http");
const { connectLambda } = require("@netlify/blobs");
const app = require("../../src/server");

const serverlessHandler = serverless(app, {
  binary: ["multipart/form-data", "application/pdf", "application/octet-stream", "image/*"],
});

// PENTING (bug kritis kalau tidak ada ini): fungsi ini pakai gaya handler
// "Lambda compatibility mode" (`exports.handler = (event, context) => ...`,
// dihasilkan oleh serverless-http). Netlify Blobs TIDAK otomatis mengisi
// konteksnya (site ID, token) untuk gaya handler ini — beda dengan gaya
// function modern `export default (req, context) => ...`. Tanpa
// connectLambda(event) di sini, setiap panggilan getStore() di src/db.js /
// src/uploads.js akan gagal terhubung ke Netlify Blobs saat live di Netlify,
// dan SELURUH aplikasi (login, lihat agenda, upload Lisa, lihat file Amir)
// akan error. Baca: https://github.com/netlify/blobs#usage
exports.handler = async (event, context) => {
  connectLambda(event);
  return serverlessHandler(event, context);
};
