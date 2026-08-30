const state = {
  user: null,
  currentDate: new Date(),
  agendaItems: [],
  deepLinkAgendaId: null,
  activeTab: "agenda",
  viewMode: "list", // "list" = semua jadwal (lalu & akan datang), "daily" = per tanggal
};

const TAG_CLASS = {
  Dadakan: "tag-dadakan",
  "Mewakili Kepala": "tag-mewakili",
  Ditindaklanjuti: "tag-ditindaklanjuti",
};
const TAG_PILL_COLOR = {
  Agendakan: "",
  "Mewakili Kepala": "red",
  Dadakan: "red",
  Ditindaklanjuti: "orange",
};

// ---------- API helper ----------
async function api(path, method = "GET", body) {
  const res = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Terjadi kesalahan");
  return data;
}

// Upload file (multipart) — dipisah dari api() karena tidak pakai JSON body
async function apiUpload(path, file) {
  const formData = new FormData();
  formData.append("file", file);
  const res = await fetch(path, { method: "POST", body: formData });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Gagal mengunggah file");
  return data;
}

function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  setTimeout(() => el.classList.add("hidden"), 2500);
}

function fmtDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function fmtDateLabel(d) {
  return d.toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

// ---------- Bootstrap ----------
async function boot() {
  const params = new URLSearchParams(window.location.search);
  state.deepLinkAgendaId = params.get("agendaId");

  try {
    const { user } = await api("/api/me");
    state.user = user;
    showApp();
  } catch {
    showLogin();
  }
}

function showLogin() {
  document.getElementById("loginView").classList.remove("hidden");
  document.getElementById("appView").classList.add("hidden");
}

async function showApp() {
  document.getElementById("loginView").classList.add("hidden");
  document.getElementById("appView").classList.remove("hidden");
  document.getElementById("userName").textContent = state.user.name;
  document.getElementById("userRole").textContent = roleLabel(state.user.role);

  document.getElementById("addAgendaBtn").classList.toggle("hidden", state.user.role === "kepala");

  buildTabs();

  if (state.deepLinkAgendaId) {
    try {
      const { item } = await api(`/api/agenda/${state.deepLinkAgendaId}`);
      state.currentDate = new Date(item.tanggal + "T00:00:00");
    } catch {
      /* item mungkin sudah dihapus — abaikan, tetap tampilkan hari ini */
    }
  }

  await refreshAgendaView();

  if (state.user.mustChangePassword) {
    toast("Disarankan: ganti password default Anda di menu profil.");
  }
}

function roleLabel(role) {
  return { admin: "Admin", sekretaris: "Sekretaris", kepala: "Kepala Sekretariat" }[role] || role;
}

function buildTabs() {
  const bar = document.getElementById("tabBar");
  bar.innerHTML = "";

  const agendaBtn = document.createElement("button");
  agendaBtn.textContent = "Agenda";
  agendaBtn.className = "active";
  agendaBtn.onclick = () => switchTab("agenda", agendaBtn);
  bar.appendChild(agendaBtn);

  if (state.user.role === "admin") {
    const usersBtn = document.createElement("button");
    usersBtn.textContent = "Kelola User & Telegram";
    usersBtn.onclick = () => switchTab("users", usersBtn);
    bar.appendChild(usersBtn);
  }
}

function switchTab(tab, btnEl) {
  state.activeTab = tab;
  document.querySelectorAll("#tabBar button").forEach((b) => b.classList.remove("active"));
  btnEl.classList.add("active");
  document.getElementById("panelAgenda").classList.toggle("hidden", tab !== "agenda");
  document.getElementById("panelUsers").classList.toggle("hidden", tab !== "users");
  if (tab === "users") loadUsers();
}

// ---------- Agenda ----------

// Satu pintu untuk refresh tampilan agenda, sesuai mode yang sedang aktif
function refreshAgendaView() {
  return state.viewMode === "list" ? loadAgendaList() : loadAgenda();
}

function switchViewMode(mode) {
  state.viewMode = mode;
  document.getElementById("viewListBtn").classList.toggle("active", mode === "list");
  document.getElementById("viewDailyBtn").classList.toggle("active", mode === "daily");
  document.getElementById("listViewWrap").classList.toggle("hidden", mode !== "list");
  document.getElementById("dailyViewWrap").classList.toggle("hidden", mode !== "daily");
  refreshAgendaView();
}

// Label relatif ala Google Calendar: "Hari Ini", "Besok", "Kemarin", atau tanggal lengkap + selisih hari
function relativeDayLabel(dateStr) {
  const d = new Date(dateStr + "T00:00:00");
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.round((d - today) / 86400000);
  const full = fmtDateLabel(d);

  if (diffDays === 0) return `🔵 Hari Ini · ${full}`;
  if (diffDays === 1) return `Besok · ${full}`;
  if (diffDays === -1) return `Kemarin · ${full}`;
  if (diffDays > 1) return `${full} · ${diffDays} hari lagi`;
  return `${full} · ${Math.abs(diffDays)} hari lalu`;
}

function scrollToTodayOrNearest(behavior) {
  const todayEl = document.querySelector(".date-group-today");
  if (todayEl) {
    todayEl.scrollIntoView({ behavior, block: "start" });
    return;
  }
  const next = Array.from(document.querySelectorAll(".date-group")).find((g) => !g.classList.contains("date-group-past"));
  if (next) next.scrollIntoView({ behavior, block: "start" });
}

// Tampilan "Semua Jadwal": semua agenda (lalu & akan datang), dikelompokkan per tanggal —
// jadi Pak Amir/siapapun tidak perlu klik tanggal satu-satu untuk lihat riwayat/rencana ke depan.
async function loadAgendaList() {
  const { items } = await api("/api/agenda"); // tanpa filter tanggal -> semua, sudah terurut oleh backend
  const emptyEl = document.getElementById("listEmptyState");
  const jumpBtn = document.getElementById("jumpTodayBtn");
  const container = document.getElementById("agendaListContainer");
  container.innerHTML = "";

  if (items.length === 0) {
    emptyEl.classList.remove("hidden");
    jumpBtn.classList.add("hidden");
    return;
  }
  emptyEl.classList.add("hidden");
  jumpBtn.classList.remove("hidden");

  // Kelompokkan per tanggal — data dari backend sudah terurut tanggal+jam ascending
  const groups = [];
  items.forEach((item) => {
    const last = groups[groups.length - 1];
    if (!last || last.tanggal !== item.tanggal) {
      groups.push({ tanggal: item.tanggal, items: [item] });
    } else {
      last.items.push(item);
    }
  });

  const todayStr = fmtDate(new Date());

  groups.forEach((group) => {
    const section = document.createElement("div");
    section.className = "date-group";
    if (group.tanggal === todayStr) section.classList.add("date-group-today");
    if (group.tanggal < todayStr) section.classList.add("date-group-past");

    const header = document.createElement("div");
    header.className = "date-group-header";
    header.textContent = relativeDayLabel(group.tanggal);
    section.appendChild(header);

    const grid = document.createElement("div");
    grid.className = "agenda-grid";
    group.items.forEach((item, idx) => grid.appendChild(renderCard(item, idx + 1)));
    section.appendChild(grid);

    container.appendChild(section);
  });

  if (state.deepLinkAgendaId) {
    const el = container.querySelector(`[data-id="${state.deepLinkAgendaId}"]`);
    if (el) {
      el.classList.add("highlighted");
      requestAnimationFrame(() => el.scrollIntoView({ behavior: "smooth", block: "center" }));
    }
    state.deepLinkAgendaId = null; // hanya highlight sekali
  } else {
    requestAnimationFrame(() => scrollToTodayOrNearest("auto"));
  }
}

async function loadAgenda() {
  document.getElementById("dateLabel").textContent = fmtDateLabel(state.currentDate);
  const { items } = await api(`/api/agenda?tanggal=${fmtDate(state.currentDate)}`);
  state.agendaItems = items;
  renderAgenda();
}

function renderAgenda() {
  const grid = document.getElementById("agendaGrid");
  const empty = document.getElementById("emptyState");
  grid.innerHTML = "";

  if (state.agendaItems.length === 0) {
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");

  state.agendaItems.forEach((item, idx) => {
    grid.appendChild(renderCard(item, idx + 1));
  });

  if (state.deepLinkAgendaId) {
    const el = document.querySelector(`[data-id="${state.deepLinkAgendaId}"]`);
    if (el) {
      el.classList.add("highlighted");
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    state.deepLinkAgendaId = null; // hanya highlight sekali
  }
}

function renderCard(item, num) {
  const card = document.createElement("div");
  const primaryTagClass = item.tags.map((t) => TAG_CLASS[t]).find(Boolean);
  card.className = "agenda-card" + (primaryTagClass ? " " + primaryTagClass : "");
  card.dataset.id = item.id;

  const canEdit = state.user.role === "admin" || (state.user.role === "sekretaris" && item.createdBy === state.user.id);

  card.innerHTML = `
    ${canEdit ? '<button class="close-x" title="Hapus">&times;</button>' : ""}
    <span class="agenda-num">${num}</span>
    <span class="agenda-time">🕐 ${item.jam}</span>
    <p><span class="label">Asal Surat:</span> <strong>${escapeHtml(item.asalSurat)}</strong></p>
    <p><span class="label">Ket:</span> ${escapeHtml(item.keterangan)}</p>
    <div class="tags-row">
      ${item.tags.map((t) => `<span class="tag-pill ${TAG_PILL_COLOR[t]}">${t}</span>`).join("")}
      <span class="tag-pill" style="background:#eef2fb;color:#1e3a8a;">${statusLabel(item.status)}</span>
    </div>
    <div class="attachments-list"></div>
    <div class="card-actions"></div>
  `;

  renderAttachments(card, item, canEdit);

  const actions = card.querySelector(".card-actions");

  if (canEdit) {
    const editBtn = document.createElement("button");
    editBtn.textContent = "Edit";
    editBtn.onclick = () => openAgendaModal(item);
    actions.appendChild(editBtn);

    card.querySelector(".close-x").onclick = async () => {
      if (!confirm("Hapus agenda ini?")) return;
      await api(`/api/agenda/${item.id}`, "DELETE");
      toast("Agenda dihapus");
      refreshAgendaView();
    };
  }

  if (state.user.role === "kepala") {
    const select = document.createElement("select");
    ["baru", "dilihat", "ditindaklanjuti", "selesai"].forEach((s) => {
      const opt = document.createElement("option");
      opt.value = s;
      opt.textContent = statusLabel(s);
      if (s === item.status) opt.selected = true;
      select.appendChild(opt);
    });
    select.onchange = async () => {
      await api(`/api/agenda/${item.id}`, "PUT", { status: select.value });
      toast("Status diperbarui");
      refreshAgendaView();
    };
    actions.appendChild(select);
  }

  if (canEdit) {
    const uploadBtn = document.createElement("button");
    uploadBtn.textContent = "📎 Upload PDF";
    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = ".pdf,application/pdf";
    fileInput.className = "hidden";
    fileInput.onchange = async () => {
      if (!fileInput.files.length) return;
      try {
        uploadBtn.disabled = true;
        uploadBtn.textContent = "Mengunggah...";
        await apiUpload(`/api/agenda/${item.id}/attachments`, fileInput.files[0]);
        toast("File berhasil diunggah");
        refreshAgendaView();
      } catch (e) {
        alert(e.message);
        uploadBtn.disabled = false;
        uploadBtn.textContent = "📎 Upload PDF";
      }
    };
    uploadBtn.onclick = () => fileInput.click();
    actions.appendChild(uploadBtn);
    actions.appendChild(fileInput);
  }

  return card;
}

function renderAttachments(card, item, canEdit) {
  const wrap = card.querySelector(".attachments-list");
  const attachments = item.attachments || [];
  if (attachments.length === 0) return;

  wrap.innerHTML = attachments
    .map(
      (a) => `
      <div class="attachment-row" data-att-id="${a.id}">
        <span class="attachment-icon">📄</span>
        <span class="attachment-name" title="${escapeHtml(a.originalName)}">${escapeHtml(a.originalName)}</span>
        <span class="attachment-size">${formatFileSize(a.size)}</span>
        <button class="attachment-action attachment-view">👁 Lihat</button>
        ${canEdit ? `<button class="attachment-del" title="Hapus file">&times;</button>` : ""}
      </div>`
    )
    .join("");

  wrap.querySelectorAll(".attachment-view").forEach((btn) => {
    const row = btn.closest(".attachment-row");
    const attId = Number(row.dataset.attId);
    const attachment = attachments.find((a) => a.id === attId);
    btn.onclick = () => openPdfViewer(item, attachment);
  });

  if (canEdit) {
    wrap.querySelectorAll(".attachment-del").forEach((btn) => {
      const row = btn.closest(".attachment-row");
      const attId = row.dataset.attId;
      btn.onclick = async () => {
        if (!confirm("Hapus file ini?")) return;
        await api(`/api/agenda/${item.id}/attachments/${attId}`, "DELETE");
        toast("File dihapus");
        refreshAgendaView();
      };
    });
  }
}

// Popup untuk melihat isi PDF langsung di halaman — tidak perlu download.
function openPdfViewer(item, attachment) {
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop pdf-viewer-backdrop";
  backdrop.innerHTML = `
    <div class="modal-card pdf-viewer-card">
      <div class="pdf-viewer-header">
        <span class="pdf-viewer-title" title="${escapeHtml(attachment.originalName)}">📄 ${escapeHtml(attachment.originalName)}</span>
        <button class="ghost-btn pdf-viewer-close">Tutup</button>
      </div>
      <iframe class="pdf-viewer-frame" src="/api/agenda/${item.id}/attachments/${attachment.id}" title="${escapeHtml(attachment.originalName)}"></iframe>
    </div>
  `;
  document.body.appendChild(backdrop);

  const close = () => backdrop.remove();
  backdrop.querySelector(".pdf-viewer-close").onclick = close;
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) close();
  });
}

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function statusLabel(s) {
  return { baru: "Baru", dilihat: "Dilihat", ditindaklanjuti: "Ditindaklanjuti", selesai: "Selesai" }[s] || s;
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// ---------- Agenda modal (add/edit) ----------
function openAgendaModal(existing) {
  const isEdit = !!existing;
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `
    <div class="modal-card">
      <h3>${isEdit ? "Edit Agenda" : "Tambah Agenda"}</h3>
      <label>Tanggal</label>
      <input type="date" id="mTanggal" value="${isEdit ? existing.tanggal : fmtDate(state.currentDate)}" />
      <label>Jam</label>
      <input type="time" id="mJam" value="${isEdit ? existing.jam : "08:00"}" />
      <label>Asal Surat</label>
      <input type="text" id="mAsal" value="${isEdit ? escapeHtml(existing.asalSurat) : ""}" placeholder="Contoh: LAN" />
      <label>Keterangan</label>
      <textarea id="mKet" placeholder="Contoh: Diklat PKN 1. Via Zoom">${isEdit ? escapeHtml(existing.keterangan) : ""}</textarea>
      <div class="checkbox-row" id="mTags">
        ${["Agendakan", "Mewakili Kepala", "Dadakan", "Ditindaklanjuti"]
          .map(
            (t) =>
              `<label><input type="checkbox" value="${t}" ${isEdit && existing.tags.includes(t) ? "checked" : ""}/> ${t}</label>`
          )
          .join("")}
      </div>
      <div class="modal-actions">
        <button class="ghost-btn" id="mCancel">Batal</button>
        <button class="primary-btn" id="mSave">Simpan</button>
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);

  backdrop.querySelector("#mCancel").onclick = () => backdrop.remove();

  backdrop.querySelector("#mSave").onclick = async () => {
    const payload = {
      tanggal: backdrop.querySelector("#mTanggal").value,
      jam: backdrop.querySelector("#mJam").value,
      asalSurat: backdrop.querySelector("#mAsal").value.trim(),
      keterangan: backdrop.querySelector("#mKet").value.trim(),
      tags: Array.from(backdrop.querySelectorAll('#mTags input:checked')).map((i) => i.value),
    };
    if (!payload.tanggal || !payload.jam || !payload.asalSurat || !payload.keterangan) {
      alert("Mohon lengkapi semua field.");
      return;
    }
    try {
      if (isEdit) {
        await api(`/api/agenda/${existing.id}`, "PUT", payload);
        toast("Agenda diperbarui");
      } else {
        await api("/api/agenda", "POST", payload);
        toast("Agenda ditambahkan & notifikasi Telegram dikirim ke Kepala Sekretariat");
      }
      backdrop.remove();
      state.currentDate = new Date(payload.tanggal + "T00:00:00");
      refreshAgendaView();
    } catch (e) {
      alert(e.message);
    }
  };
}

// ---------- Admin: Users ----------
async function loadUsers() {
  const { users, pendingTelegram } = await api("/api/users");

  const table = document.getElementById("usersTable");
  table.innerHTML = `
    <tr><th>Nama</th><th>Username</th><th>Role</th><th>Telegram</th><th></th></tr>
    ${users
      .map(
        (u) => `
      <tr>
        <td>${escapeHtml(u.name)}</td>
        <td>${escapeHtml(u.username)}</td>
        <td>${roleLabel(u.role)}</td>
        <td>${u.telegramChatId ? `Terhubung (${u.telegramChatId}) <button data-unlink="${u.id}">Putuskan</button>` : "Belum terhubung"}</td>
        <td>${u.id !== state.user.id ? `<button data-deluser="${u.id}">Hapus</button>` : ""}</td>
      </tr>`
      )
      .join("")}
  `;
  table.querySelectorAll("[data-unlink]").forEach((btn) => {
    btn.onclick = async () => {
      await api(`/api/users/${btn.dataset.unlink}/unlink-telegram`, "POST");
      toast("Telegram diputuskan");
      loadUsers();
    };
  });
  table.querySelectorAll("[data-deluser]").forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm("Hapus user ini?")) return;
      await api(`/api/users/${btn.dataset.deluser}`, "DELETE");
      toast("User dihapus");
      loadUsers();
    };
  });

  const pendingTable = document.getElementById("pendingTable");
  if (pendingTelegram.length === 0) {
    pendingTable.innerHTML = `<tr><td>Tidak ada chat yang menunggu.</td></tr>`;
  } else {
    pendingTable.innerHTML = `
      <tr><th>Nama Telegram</th><th>Chat ID</th><th>Hubungkan ke</th></tr>
      ${pendingTelegram
        .map(
          (p) => `
        <tr>
          <td>${escapeHtml(p.telegramName)}</td>
          <td>${p.chatId}</td>
          <td>
            <select data-chatid="${p.chatId}">
              <option value="">Pilih user...</option>
              ${users.map((u) => `<option value="${u.id}">${escapeHtml(u.name)} (${roleLabel(u.role)})</option>`).join("")}
            </select>
            <button data-linkbtn="${p.chatId}">Hubungkan</button>
          </td>
        </tr>`
        )
        .join("")}
    `;
    pendingTable.querySelectorAll("[data-linkbtn]").forEach((btn) => {
      btn.onclick = async () => {
        const chatId = btn.dataset.linkbtn;
        const select = pendingTable.querySelector(`select[data-chatid="${chatId}"]`);
        if (!select.value) return alert("Pilih user tujuan dulu.");
        await api(`/api/users/${select.value}/link-telegram`, "POST", { chatId });
        toast("Telegram terhubung");
        loadUsers();
      };
    });
  }
}

document.getElementById("addUserForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await api("/api/users", "POST", {
      name: document.getElementById("newName").value.trim(),
      username: document.getElementById("newUsername").value.trim(),
      password: document.getElementById("newPassword").value,
      role: document.getElementById("newRole").value,
    });
    toast("User ditambahkan");
    e.target.reset();
    loadUsers();
  } catch (err) {
    alert(err.message);
  }
});

// ---------- Event bindings ----------
document.getElementById("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = document.getElementById("loginError");
  errEl.classList.add("hidden");
  try {
    const { user } = await api("/api/login", "POST", {
      username: document.getElementById("loginUsername").value.trim(),
      password: document.getElementById("loginPassword").value,
    });
    state.user = user;
    showApp();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove("hidden");
  }
});

document.getElementById("logoutBtn").addEventListener("click", async () => {
  await api("/api/logout", "POST");
  state.user = null;
  window.location.href = "/";
});

document.getElementById("addAgendaBtn").addEventListener("click", () => openAgendaModal(null));

document.getElementById("viewListBtn").addEventListener("click", () => switchViewMode("list"));
document.getElementById("viewDailyBtn").addEventListener("click", () => switchViewMode("daily"));
document.getElementById("jumpTodayBtn").addEventListener("click", () => scrollToTodayOrNearest("smooth"));

document.getElementById("prevDay").addEventListener("click", () => {
  state.currentDate.setDate(state.currentDate.getDate() - 1);
  loadAgenda();
});
document.getElementById("nextDay").addEventListener("click", () => {
  state.currentDate.setDate(state.currentDate.getDate() + 1);
  loadAgenda();
});
document.getElementById("todayBtn").addEventListener("click", () => {
  state.currentDate = new Date();
  loadAgenda();
});

boot();
