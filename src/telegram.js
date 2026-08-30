const TelegramBot = require("node-telegram-bot-api");
const db = require("./db");

// ---------------------------------------------------------------------------
// KENAPA FILE INI BERBEDA DARI VERSI ASLI:
//
// Versi asli pakai `polling: true` — bot terus-menerus "nanya" ke server
// Telegram apakah ada pesan baru, lewat proses Node yang harus tetap nyala
// selamanya. Netlify Functions TIDAK punya proses yang nyala terus — sebuah
// function hanya hidup selama memproses 1 request lalu berhenti. Jadi mode
// polling tidak akan pernah jalan di Netlify.
//
// SOLUSI: pakai mode WEBHOOK. Alih-alih bot yang "nanya terus", Telegram
// sendiri yang mengirim (POST) setiap pesan baru ke satu URL Netlify Function
// (lihat netlify/functions/telegram-webhook.js). Ini cara resmi Telegram
// untuk bot yang jalan di infrastruktur serverless.
//
// Mengirim pesan (notifyNewAgenda, notifyStatusUpdate) TIDAK terpengaruh sama
// sekali oleh perubahan ini — mengirim pesan selalu berupa 1 kali panggilan
// HTTPS ke Telegram, baik di mode polling maupun webhook.
//
// SETELAH DEPLOY: webhook harus didaftarkan sekali ke Telegram, lihat
// scripts/set-telegram-webhook.js dan README-NETLIFY.md.
// ---------------------------------------------------------------------------

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const ENABLED = process.env.TELEGRAM_ENABLED === "1" && !!TOKEN;

let bot = null;

// init() sekarang HANYA membuat instance bot untuk mengirim pesan &
// mendaftarkan handler /start. Tidak ada polling yang dimulai.
function init() {
  if (!ENABLED) {
    console.log(
      "[telegram] Nonaktif (TELEGRAM_ENABLED != 1 atau TELEGRAM_BOT_TOKEN kosong). " +
        "Notifikasi Telegram tidak akan dikirim, tapi aplikasi tetap jalan normal."
    );
    return null;
  }

  if (bot) return bot;
  bot = new TelegramBot(TOKEN, { polling: false });
  console.log("[telegram] Bot siap (mode webhook — jalankan scripts/set-telegram-webhook.js setelah deploy).");

  // /start -> catat chat id ini sebagai "pending" supaya admin bisa
  // menghubungkannya ke akun user (mis. Amir) lewat panel admin.
  bot.onText(/\/start/, async (msg) => {
    const chatId = msg.chat.id;
    const name = [msg.chat.first_name, msg.chat.last_name].filter(Boolean).join(" ") || msg.chat.username || "Tanpa nama";

    const data = await db.read();
    const alreadyLinked = data.users.some((u) => u.telegramChatId === chatId);
    const alreadyPending = data.pendingTelegram.some((p) => p.chatId === chatId);

    if (!alreadyLinked && !alreadyPending) {
      data.pendingTelegram.push({ chatId, telegramName: name, requestedAt: new Date().toISOString() });
      await db.write(data);
    }

    if (alreadyLinked) {
      bot.sendMessage(chatId, `Halo ${name}, akun Telegram ini sudah terhubung ke Agenda Sekretariat. Anda akan menerima notifikasi jadwal baru di sini.`);
    } else {
      bot.sendMessage(
        chatId,
        `Halo ${name}!\n\nChat ID Anda sudah tercatat dan menunggu dihubungkan oleh Admin ke akun Anda di aplikasi Agenda Sekretariat.\n\nSilakan info ke Admin bahwa Anda sudah menekan /start di bot ini.`
      );
    }
  });

  return bot;
}

// Dipanggil oleh netlify/functions/telegram-webhook.js setiap kali Telegram
// mengirim update baru (pesan, /start, dsb).
function handleWebhookUpdate(update) {
  if (!ENABLED) return;
  init();
  bot.processUpdate(update);
}

async function notifyNewAgenda(agenda, createdByName) {
  if (!ENABLED) return;
  init();

  const data = await db.read();
  const targets = data.users.filter((u) => u.role === "kepala" && u.telegramChatId);

  if (targets.length === 0) {
    console.log("[telegram] Tidak ada user 'kepala' dengan chat ID terhubung — notifikasi dilewati.");
    return;
  }

  const deepLink = `${BASE_URL}/?agendaId=${agenda.id}`;
  const tagText = agenda.tags && agenda.tags.length ? `\n🏷️ ${agenda.tags.join(", ")}` : "";
  const text =
    `📌 *Agenda Baru Ditambahkan*\n\n` +
    `🗓️ ${agenda.tanggal} pukul ${agenda.jam}\n` +
    `📨 Asal Surat: ${agenda.asalSurat}\n` +
    `📝 ${agenda.keterangan}${tagText}\n\n` +
    `Ditambahkan oleh: ${createdByName}`;

  for (const user of targets) {
    try {
      await bot.sendMessage(user.telegramChatId, text, {
        parse_mode: "Markdown",
        reply_markup: {
          inline_keyboard: [[{ text: "📅 Lihat di Agenda", url: deepLink }]],
        },
      });
    } catch (err) {
      console.error(`[telegram] Gagal kirim notifikasi ke ${user.name} (${user.telegramChatId}):`, err.message);
    }
  }
}

async function notifyStatusUpdate(agenda, updatedByName) {
  if (!ENABLED) return;
  init();

  const data = await db.read();
  const creator = data.users.find((u) => u.id === agenda.createdBy);
  if (!creator || !creator.telegramChatId) return;

  const deepLink = `${BASE_URL}/?agendaId=${agenda.id}`;
  const text =
    `🔄 *Status Agenda Diperbarui*\n\n` +
    `🗓️ ${agenda.tanggal} pukul ${agenda.jam}\n` +
    `📝 ${agenda.keterangan}\n` +
    `Status baru: ${agenda.status}\n\n` +
    `Diperbarui oleh: ${updatedByName}`;

  try {
    await bot.sendMessage(creator.telegramChatId, text, {
      parse_mode: "Markdown",
      reply_markup: { inline_keyboard: [[{ text: "📅 Lihat di Agenda", url: deepLink }]] },
    });
  } catch (err) {
    console.error("[telegram] Gagal kirim update status:", err.message);
  }
}

module.exports = { init, handleWebhookUpdate, notifyNewAgenda, notifyStatusUpdate, isEnabled: () => ENABLED };
