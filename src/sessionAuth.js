// Pengganti express-session.
//
// KENAPA DIGANTI: express-session (dengan MemoryStore bawaan) menyimpan data
// sesi di memori proses Node yang sedang jalan. Itu cocok untuk server
// tradisional yang nyala terus. Tapi di Netlify Functions, setiap request
// bisa "dilempar" ke instance/container function yang berbeda-beda (bahkan
// bisa spin-up baru tiap saat) — jadi memori tidak konsisten antar-request,
// dan user akan sering ke-logout sendiri secara acak.
//
// SOLUSI: sesi disimpan langsung di dalam cookie itu sendiri, dalam bentuk
// JWT yang ditandatangani (signed) pakai SESSION_SECRET. Jadi cookie = bukti
// login yang sah, tidak perlu tempat penyimpanan sesi di server sama sekali
// (stateless). Ini pola yang umum dipakai untuk serverless.

const jwt = require("jsonwebtoken");

const SECRET = process.env.SESSION_SECRET || "dev-secret-ganti-ini";
const COOKIE_NAME = "agenda_session";
const MAX_AGE_MS = 1000 * 60 * 60 * 12; // 12 jam, sama seperti sebelumnya

function attachSession(req, res, next) {
  let payload = null;
  const token = req.cookies && req.cookies[COOKIE_NAME];
  if (token) {
    try {
      payload = jwt.verify(token, SECRET);
    } catch (e) {
      payload = null; // token tidak valid / kedaluwarsa -> anggap belum login
    }
  }

  req.session = {
    userId: payload ? payload.userId : undefined,
    role: payload ? payload.role : undefined,
    // Kompatibel dengan pemakaian req.session.destroy(cb) di server.js
    destroy(cb) {
      res.clearCookie(COOKIE_NAME, { path: "/" });
      req.session.userId = undefined;
      req.session.role = undefined;
      if (cb) cb();
    },
  };

  next();
}

// Dipanggil setelah login berhasil untuk "membuat sesi" (dalam bentuk cookie JWT)
function createSessionCookie(res, user) {
  const token = jwt.sign({ userId: user.id, role: user.role }, SECRET, {
    expiresIn: Math.floor(MAX_AGE_MS / 1000),
  });
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: MAX_AGE_MS,
    path: "/",
  });
}

module.exports = { attachSession, createSessionCookie, COOKIE_NAME };
