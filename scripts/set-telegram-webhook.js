// Jalankan SEKALI setelah aplikasi berhasil di-deploy ke Netlify, supaya
// Telegram tahu ke mana harus mengirim update (pesan, /start, dll).
//
// Cara pakai:
//   TELEGRAM_BOT_TOKEN=xxxx BASE_URL=https://nama-app-anda.netlify.app node scripts/set-telegram-webhook.js
//
// (BASE_URL harus URL Netlify yang sudah live, bukan localhost.)

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const BASE_URL = process.env.BASE_URL;

if (!TOKEN || !BASE_URL) {
  console.error("Wajib set env var TELEGRAM_BOT_TOKEN dan BASE_URL sebelum menjalankan script ini.");
  console.error('Contoh: TELEGRAM_BOT_TOKEN=xxxx BASE_URL=https://nama-app.netlify.app node scripts/set-telegram-webhook.js');
  process.exit(1);
}

const webhookUrl = `${BASE_URL.replace(/\/$/, "")}/telegram-webhook`;

fetch(`https://api.telegram.org/bot${TOKEN}/setWebhook?url=${encodeURIComponent(webhookUrl)}`)
  .then((r) => r.json())
  .then((data) => {
    console.log(data);
    if (data.ok) {
      console.log(`\n✅ Webhook terdaftar ke: ${webhookUrl}`);
    } else {
      console.log("\n❌ Gagal mendaftarkan webhook. Cek pesan error di atas.");
    }
  })
  .catch((e) => console.error("Gagal menghubungi Telegram API:", e.message));
