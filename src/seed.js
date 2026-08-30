// Jalankan sekali di awal: npm run seed
// Membuat 3 akun awal. Password WAJIB diganti setelah login pertama.
//
// CATATAN: db.read()/db.write() sekarang ASYNC (lihat src/db.js), karena
// bisa mengarah ke Netlify Blobs (panggilan jaringan) atau file lokal.
// Kalau dijalankan lokal biasa (`npm run seed`), ini akan mengisi
// data/db.json seperti sebelumnya. Kalau ingin mengisi data langsung di
// Netlify Blobs (produksi), jalankan lewat `netlify dev:exec node src/seed.js`
// atau panggil endpoint /api/users sebagai admin setelah membuat 1 admin awal.
const bcrypt = require("bcryptjs");
const db = require("./db");

function addUser(data, { username, password, name, role }) {
  const user = {
    id: data.nextUserId++,
    username,
    passwordHash: bcrypt.hashSync(password, 10),
    name,
    role, // 'admin' | 'sekretaris' | 'kepala'
    telegramChatId: null,
    mustChangePassword: true,
    createdAt: new Date().toISOString(),
  };
  data.users.push(user);
  console.log(`Dibuat: ${username} / ${password}  (role: ${role})`);
}

async function main() {
  const data = await db.read();

  if (data.users.length > 0) {
    console.log("Sudah ada user di database. Seed dibatalkan (untuk mencegah duplikasi).");
    console.log("Kalau mau reset total (mode file lokal), hapus file data/db.json lalu jalankan ulang 'npm run seed'.");
    process.exit(0);
  }

  addUser(data, { username: "admin", password: "admin123", name: "Admin", role: "admin" });
  addUser(data, { username: "lisa", password: "lisa123", name: "Lisa", role: "sekretaris" });
  addUser(data, { username: "amir", password: "amir123", name: "Amir", role: "kepala" });

  await db.write(data);
  console.log("\nSelesai. Segera login dan ganti password default di atas.");
}

main().catch((e) => {
  console.error("Gagal seed:", e);
  process.exit(1);
});
