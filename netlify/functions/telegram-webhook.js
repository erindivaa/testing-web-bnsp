// Function terpisah khusus untuk menerima update dari Telegram (webhook).
// Telegram akan mengirim POST ke URL function ini setiap kali ada pesan baru
// (mis. seseorang menekan /start di bot). Lihat src/telegram.js untuk
// penjelasan kenapa ini menggantikan mode "polling" di versi asli, dan
// scripts/set-telegram-webhook.js untuk cara mendaftarkan URL ini ke Telegram
// setelah deploy.

const { connectLambda } = require("@netlify/blobs");
const telegram = require("../../src/telegram");

exports.handler = async (event) => {
  // Sama seperti di netlify/functions/api.js: wajib ada, supaya db.read()/
  // db.write() (dipanggil oleh src/telegram.js) bisa terhubung ke Netlify
  // Blobs. Tanpa ini, mencatat chat ID baru dari /start akan gagal diam-diam.
  connectLambda(event);

  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Method Not Allowed" };
  }

  try {
    const update = JSON.parse(event.body || "{}");
    telegram.handleWebhookUpdate(update);
  } catch (e) {
    console.error("[telegram-webhook] gagal memproses update:", e.message);
  }

  // Selalu balas 200 ke Telegram secepatnya supaya Telegram tidak mengulang
  // pengiriman update yang sama berkali-kali.
  return { statusCode: 200, body: "ok" };
};
