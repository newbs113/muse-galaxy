/* Muse Galaxy web — aplikasi utama. Data lokal di localStorage,
   sinkron ke server PythonAnywhere yang sama dengan Android bila diatur. */
"use strict";
var L = window.MuseLogic;
var WARNA = ["#7c3aed", "#0d9488", "#db2777", "#2563eb", "#d97706", "#059669", "#9333ea", "#0891b2"];
var WALLPAPER = [
  ["istana-galaksi", "Istana Galaksi"], ["hutan-ajaib", "Hutan Ajaib"], ["naga-api", "Naga Api"],
  ["istana-bawah-laut", "Istana Bawah Laut"], ["kota-neon", "Kota Neon"], ["kuil-langit", "Kuil Langit"],
  ["kastel-bulan", "Kastel Bulan"], ["oasis-gurun", "Oasis Gurun"]
];
var TEKS = {
  id: { belumMasuk: "Belum masuk", sudahMasuk: "Sudah masuk", diam: "Diam, terakhir", bekerja: "Bekerja…",
    bukaSlot: "Buka Slot", kirimBrief: "Kirim Brief", slotBaru: "Slot baru" },
  en: { belumMasuk: "Not signed in", sudahMasuk: "Signed in", diam: "Idle, last", bekerja: "Working…",
    bukaSlot: "Open Slot", kirimBrief: "Send Brief", slotBaru: "New slot" }
};

function muat(kunci, bawaan) {
  try { var v = localStorage.getItem("museGalaxy." + kunci); return v ? JSON.parse(v) : bawaan; }
  catch (e) { return bawaan; }
}
function simpan(kunci, nilai) {
  try { localStorage.setItem("museGalaxy." + kunci, JSON.stringify(nilai)); return true; }
  catch (e) { return false; }
}
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 9); }
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function jam(ts) {
  var d = new Date(ts || Date.now());
  return String(d.getHours()).padStart(2, "0") + "." + String(d.getMinutes()).padStart(2, "0");
}
function $(id) { return document.getElementById(id); }
function toast(pesan) {
  var t = $("toast"); t.textContent = pesan; t.classList.remove("tersembunyi");
  clearTimeout(t._timer); t._timer = setTimeout(function () { t.classList.add("tersembunyi"); }, 3200);
}

var state = {
  slots: muat("slots", []),
  quests: muat("quests", []),
  // ID quest yang sudah dihapus di perangkat ini. Quest lama tetap ada di
  // pesan server, jadi daftar ini yang mencegahnya hidup lagi saat Sinkron.
  questTerhapus: muat("questTerhapus", []),
  pesan: muat("pesan", []),
  // Epoch penanda bersih [[MG-BERSIH]] terakhir (revisi 5). Disimpan
  // persisten agar history lama tetap tersembunyi walau server masih
  // mengembalikan pesan sebelum penanda.
  epochBersih: muat("epochBersih", 0),
  // Waktu DM terakhir dibaca per slot (revisi 6) untuk badge belum dibaca.
  dmTerbaca: muat("dmTerbaca", {}),
  pengaturan: muat("pengaturan", { bahasa: "id", tampilan: "grid", tema: "aurora", wallpaper: "gradien", namaSaya: "Joe" }),
  server: muat("server", { url: "", token: "" }),
  lampiranLokal: {}
};
/* Auto-refresh dari server: default aktif tiap 10 detik. Pengaturan lama
   yang belum punya field ini dimigrasikan ke default tersebut. */
if (state.pengaturan.autoRefresh !== false) state.pengaturan.autoRefresh = true;
if ([5, 10, 30].indexOf(state.pengaturan.intervalRefresh) < 0) state.pengaturan.intervalRefresh = 10;
/* v1.6.1: token dibaca otomatis dari usage Muse tiap slot; data isian
   manual lama dibersihkan dan tidak dipakai lagi. */
state.slots.forEach(function (s) {
  delete s.batasToken; delete s.tokenTerpakai; delete s.tokenReset;
});
function teks() { return TEKS[state.pengaturan.bahasa] || TEKS.id; }
function slotById(id) { return state.slots.find(function (s) { return s.id === id; }); }
function warnaSlot(s) { return s.warna || WARNA[Math.abs(hash(s.id)) % WARNA.length]; }
function hash(s) { var h = 0; for (var i = 0; i < String(s).length; i++) h = (h * 31 + String(s).charCodeAt(i)) | 0; return h; }
function simpanSemua() {
  simpan("slots", state.slots); simpan("quests", state.quests);
  simpan("questTerhapus", state.questTerhapus.slice(-2000));
  simpan("pesan", state.pesan.slice(-300)); simpan("epochBersih", state.epochBersih || 0);
  simpan("pengaturan", state.pengaturan); simpan("server", state.server);
  simpan("dmTerbaca", state.dmTerbaca);
}
function tandaiQuestTerhapus(ids) {
  var ada = {};
  state.questTerhapus.forEach(function (id) { ada[id] = true; });
  (ids || []).forEach(function (id) {
    if (id && !ada[id]) { state.questTerhapus.push(id); ada[id] = true; }
  });
  state.questTerhapus = state.questTerhapus.slice(-2000);
}
/* Terapkan epoch bersih ke data lokal: buang pesan/brief sebelum epoch
   dan quest yang berasal dari brief sebelum epoch (id-nya ditombstone
   agar tidak hidup lagi saat sinkron). Quest/pesan sesudah epoch tetap.
   Mengembalikan true bila ada yang berubah. */
function terapkanEpochBersih(epoch) {
  if (!epoch) return false;
  var berubah = epoch > (state.epochBersih || 0);
  if (berubah) state.epochBersih = epoch;
  var pesanBaru = L.saringEpochBersih(state.pesan, state.epochBersih);
  if (pesanBaru.length !== state.pesan.length) berubah = true;
  state.pesan = pesanBaru;
  var hasil = L.saringQuestEpoch(state.quests, state.epochBersih);
  if (hasil.idTerbuang.length) {
    tandaiQuestTerhapus(hasil.idTerbuang);
    var slotAktifTerbuang = {};
    state.quests.forEach(function (q) {
      if (hasil.idTerbuang.indexOf(q.id) >= 0 &&
          (q.status === "Antre" || q.status === "Dikerjakan")) slotAktifTerbuang[q.slotId] = true;
    });
    state.quests = hasil.dipertahankan;
    state.slots.forEach(function (s) {
      if (slotAktifTerbuang[s.id] && !state.quests.some(function (q) {
        return q.slotId === s.id && (q.status === "Antre" || q.status === "Dikerjakan");
      })) s.bekerja = false;
    });
    berubah = true;
  }
  return berubah;
}
/* Saat aplikasi dibuka, hormati penanda bersih yang mungkin sudah ada
   di pesan lokal tersimpan sebelum render pertama. */
if (terapkanEpochBersih(L.epochBersih(state.pesan, state.epochBersih))) simpanSemua();

/* ---------- Server sinkronisasi ---------- */
function serverSiap() { return /^https?:\/\//.test(state.server.url) && !!state.server.token; }
function api(metode, path, body) {
  return fetch(state.server.url.replace(/\/+$/, "") + path, {
    method: metode,
    headers: { "X-Access-Token": state.server.token, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined
  }).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (j) {
      if (!r.ok) {
        var err = new Error(j.error || ("HTTP " + r.status));
        err.status = r.status;
        throw err;
      }
      return j;
    });
  });
}
function statusServerUI(ok, pesan) {
  var el = $("status-server");
  el.textContent = pesan; el.classList.toggle("ok", !!ok);
}
function jamDetik(ts) {
  var d = new Date(ts || Date.now());
  return jam(ts) + "." + String(d.getSeconds()).padStart(2, "0");
}
/* Keadaan mesin auto-refresh: satu permintaan berjalan pada satu waktu,
   timer berikutnya dijadwalkan setelah permintaan selesai (bukan
   setInterval) agar tidak pernah tumpang-tindih. */
var sinkron = { berjalan: false, timer: null, gagalBerturut: 0,
  terakhirBerhasil: 0, terakhirMulai: 0, tandaTerakhir: "", pesanBaru: 0 };
function statusTerhubungUI() {
  var host = state.server.url.replace(/^https?:\/\//, "");
  var auto = state.pengaturan.autoRefresh
    ? "Auto-refresh aktif tiap " + state.pengaturan.intervalRefresh + " dtk"
    : "Auto-refresh mati";
  var terakhir = sinkron.terakhirBerhasil
    ? " • terakhir " + jamDetik(sinkron.terakhirBerhasil) : "";
  statusServerUI(true, "Terhubung ✓ " + host + " • " + auto + terakhir);
}
function jadwalkanAutoRefresh(jedaDetik) {
  clearTimeout(sinkron.timer); sinkron.timer = null;
  if (!state.pengaturan.autoRefresh || !serverSiap() || document.hidden) return;
  var jeda = jedaDetik != null ? jedaDetik : state.pengaturan.intervalRefresh;
  sinkron.timer = setTimeout(function () {
    muatDariServer({ senyap: true, auto: true });
  }, jeda * 1000);
}
function sinkronSegera() {
  /* Dipanggil saat jendela fokus/visible lagi atau pindah tab penting.
     Dihormati hanya bila auto-refresh aktif, dan dilewati bila baru saja
     sinkron agar fokus+visible yang berurutan tidak dobel. */
  if (!state.pengaturan.autoRefresh || !serverSiap() || document.hidden) return;
  if (sinkron.berjalan) return;
  if (Date.now() - sinkron.terakhirMulai < 3000) { jadwalkanAutoRefresh(); return; }
  clearTimeout(sinkron.timer); sinkron.timer = null;
  muatDariServer({ senyap: true, auto: true });
}
function kirimPesanServer(sender, role, kind, text) {
  if (!serverSiap()) return Promise.resolve(null);
  return api("POST", "/api/messages", { sender: sender, role: role, kind: kind, text: text })
    .catch(function (e) { toast("Gagal kirim ke server: " + e.message); return null; });
}
/* muatDariServer() manual menampilkan toast; mode senyap dipakai
   auto-refresh agar tidak mengganggu. Hasil gabungan hanya di-render
   ulang bila tanda datanya berubah. */
function muatDariServer(opsi) {
  opsi = opsi || {};
  if (!serverSiap()) {
    if (!opsi.senyap) toast("Atur URL + token server dulu di Pengaturan.");
    return Promise.resolve(false);
  }
  if (sinkron.berjalan) return Promise.resolve(false);
  sinkron.berjalan = true;
  sinkron.terakhirMulai = Date.now();
  clearTimeout(sinkron.timer); sinkron.timer = null;
  return api("GET", "/api/messages").then(function (j) {
    var dariServer = j.messages || [];
    /* Epoch bersih: penanda [[MG-BERSIH]] terakhir di server/lokal.
       Semua pesan, brief, dan quest dari sebelum epoch disembunyikan,
       jadi history lama tidak hidup lagi walau masih ada di server. */
    var epochSebelum = state.epochBersih || 0;
    var epoch = L.epochBersih(dariServer.concat(state.pesan), epochSebelum);
    var terhapus = {};
    state.questTerhapus.forEach(function (id) { terhapus[id] = true; });
    var questLama = {};
    state.quests.forEach(function (q) { questLama[q.id] = q; });
    /* Quest lokal dari brief sebelum epoch dibuang + ditombstone. */
    var hasilLokal = L.saringQuestEpoch(state.quests, epoch);
    var idTerbuangEpoch = hasilLokal.idTerbuang.slice();
    var questMap = {};
    hasilLokal.dipertahankan.forEach(function (q) { if (!terhapus[q.id]) questMap[q.id] = q; });
    var pesanRoom = [];
    dariServer.forEach(function (m) {
      if (L.adalahPenandaBersih(m.text)) return;
      if (L.adalahQuest(m.text)) {
        var q = L.decodeQuest(m.text);
        if (!q) return;
        var dibuat = q.dibuat || m.createdAt || 0;
        if (epoch && dibuat && dibuat <= epoch) {
          if (idTerbuangEpoch.indexOf(q.id) < 0) idTerbuangEpoch.push(q.id);
          return;
        }
        if (!terhapus[q.id] && (!questMap[q.id] || q.diubah > questMap[q.id].diubah)) questMap[q.id] = q;
      } else if (!epoch || !m.createdAt || m.createdAt > epoch) pesanRoom.push(m);
    });
    if (idTerbuangEpoch.length) {
      tandaiQuestTerhapus(idTerbuangEpoch);
      idTerbuangEpoch.forEach(function (id) { delete questMap[id]; });
    }
    var epochBerubah = epoch > epochSebelum || idTerbuangEpoch.length > 0;
    if (epoch > epochSebelum) state.epochBersih = epoch;
    var questsBaru = Object.values(questMap).sort(function (a, b) { return b.dibuat - a.dibuat; });
    /* Pesan lokal yang belum terkonfirmasi server jangan hilang tertimpa,
       kecuali yang waktunya sebelum epoch bersih. */
    var pesanBaru = L.saringEpochBersih(
      L.gabungPesan(state.pesan, pesanRoom, state.lampiranLokal, Date.now()), epoch);
    var tanda = L.tandaSinkron(questsBaru, pesanBaru);
    var berubah = tanda !== sinkron.tandaTerakhir &&
      tanda !== L.tandaSinkron(state.quests, state.pesan);
    sinkron.tandaTerakhir = tanda;
    sinkron.gagalBerturut = 0;
    sinkron.terakhirBerhasil = Date.now();
    if (berubah || epochBerubah) {
      var idPesanLama = {};
      state.pesan.forEach(function (m) { idPesanLama[m.id] = true; });
      /* Gema pesan sendiri dari server tidak dihitung pesan baru. */
      var jumlahPesanBaru = pesanBaru.filter(function (m) {
        return !idPesanLama[m.id] && m.sender !== state.pengaturan.namaSaya &&
          !L.adalahDM(m.text);
      }).length;
      /* Cerminkan tindakan agent ke penanda slot: quest aktif yang baru/
         berubah menyalakan "bekerja", quest yang masuk Review/Selesai
         mematikannya bila tidak ada quest aktif lain untuk slot itu. */
      var slotBerubah = false;
      questsBaru.forEach(function (q) {
        var lama = questLama[q.id];
        if (lama && lama.status === q.status && lama.diubah === q.diubah) return;
        var s = slotById(q.slotId); if (!s) return;
        if (q.status === "Antre" || q.status === "Dikerjakan") {
          if (!s.bekerja) { s.bekerja = true; slotBerubah = true; }
        } else if (s.bekerja && !questsBaru.some(function (x) {
          return x.slotId === s.id && (x.status === "Antre" || x.status === "Dikerjakan");
        })) { s.bekerja = false; slotBerubah = true; }
      });
      /* Slot yang quest aktifnya terbuang epoch berhenti "bekerja"
         bila tidak ada quest aktif sesudah epoch untuk slot itu. */
      if (idTerbuangEpoch.length) {
        state.quests.forEach(function (q) {
          if (idTerbuangEpoch.indexOf(q.id) < 0) return;
          if (q.status !== "Antre" && q.status !== "Dikerjakan") return;
          var s = slotById(q.slotId);
          if (s && s.bekerja && !questsBaru.some(function (x) {
            return x.slotId === s.id && (x.status === "Antre" || x.status === "Dikerjakan");
          })) { s.bekerja = false; slotBerubah = true; }
        });
      }
      var room = $("room-pesan");
      var dekatBawah = room.scrollHeight - room.scrollTop - room.clientHeight < 120;
      state.quests = questsBaru;
      state.pesan = pesanBaru;
      simpanSemua();
      /* Render seperlunya saja: composer tidak disentuh, jadi ketikan
         dan fokus pengguna aman. */
      renderQuest(); renderRoom(); renderMonitor(); renderAgent(); renderToken(); dataOffice();
      if (slotBerubah) renderSlot();
      if (jumlahPesanBaru > 0) {
        if (tabAktif === "talk" && dekatBawah) {
          sinkron.pesanBaru = 0; perbaruiIndikatorPesanBaru(); gulirRoom();
        } else {
          sinkron.pesanBaru += jumlahPesanBaru; perbaruiIndikatorPesanBaru();
        }
      }
    }
    statusTerhubungUI();
    /* Katalog Repositories/Skills ikut diperbarui dari server
       (dibatasi ±60 detik di cekKatalogServer, gagal = diam). */
    cekKatalogServer(false);
    if (!opsi.senyap) toast("Data dimuat dari server.");
    sinkron.berjalan = false;
    jadwalkanAutoRefresh();
    return true;
  }).catch(function (e) {
    sinkron.gagalBerturut++;
    sinkron.berjalan = false;
    if (opsi.senyap) {
      /* Tanpa toast berulang: cukup status sidebar + backoff. */
      statusServerUI(false, "Server gagal: " + e.message +
        (state.pengaturan.autoRefresh ? " • coba lagi otomatis" : ""));
    } else {
      statusServerUI(false, "Server gagal: " + e.message);
      toast("Gagal memuat dari server: " + e.message);
    }
    jadwalkanAutoRefresh(L.jedaGagal(sinkron.gagalBerturut, state.pengaturan.intervalRefresh));
    return false;
  });
}
function perbaruiIndikatorPesanBaru() {
  var btn = $("btn-pesan-baru");
  if (!btn) return;
  btn.classList.toggle("tersembunyi", sinkron.pesanBaru <= 0);
  btn.textContent = "↓ " + sinkron.pesanBaru + " pesan baru";
}

/* ---------- Navigasi tab ---------- */
var tabAktif = "akun";
function pindahTab(nama) {
  tabAktif = nama;
  document.querySelectorAll("#nav button").forEach(function (b) {
    b.classList.toggle("aktif", b.dataset.tab === nama);
  });
  document.querySelectorAll(".tab").forEach(function (s) {
    s.classList.toggle("aktif", s.id === "tab-" + nama);
  });
  if (nama === "office") mulaiOffice(); else window.MuseOffice.berhenti();
  if (nama === "talk") {
    renderRoom(); gulirRoom();
    sinkron.pesanBaru = 0; perbaruiIndikatorPesanBaru();
  }
  /* Tab yang menampilkan data server langsung disegarkan, tanpa
     menunggu interval berikutnya. */
  if (nama === "agent") { renderAgent(); gulirThreadAgent(); }
  if (nama === "token") renderToken();
  if (nama === "repositories" || nama === "skills") {
    renderKatalog(nama);
    cekKatalogServer(true);
  }
  if (["talk", "quest", "monitor", "office", "agent", "token"].indexOf(nama) >= 0) sinkronSegera();
}
document.addEventListener("visibilitychange", function () {
  if (document.hidden) {
    /* Jeda polling saat jendela tidak terlihat agar hemat. */
    clearTimeout(sinkron.timer); sinkron.timer = null;
  } else sinkronSegera();
});
window.addEventListener("focus", sinkronSegera);
document.querySelectorAll("#nav button").forEach(function (b) {
  b.addEventListener("click", function () { pindahTab(b.dataset.tab); });
});

/* Efek tilt 3D kartu mengikuti mouse */
document.addEventListener("mousemove", function (e) {
  var kartu = e.target.closest ? e.target.closest(".kartu,.kartu-slot,.kotak") : null;
  document.querySelectorAll(".tilt-aktif").forEach(function (el) {
    if (el !== kartu) { el.style.transform = ""; el.classList.remove("tilt-aktif"); }
  });
  if (!kartu || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  var r = kartu.getBoundingClientRect();
  var rx = ((e.clientY - r.top) / r.height - .5) * -5;
  var ry = ((e.clientX - r.left) / r.width - .5) * 6;
  kartu.classList.add("tilt-aktif");
  kartu.style.transform = "perspective(900px) rotateX(" + rx + "deg) rotateY(" + ry + "deg) translateY(-4px)";
});

/* ---------- Akun / Slot ---------- */
function statusSlotTeks(s) {
  var t = teks();
  if (s.bekerja) return '<span class="titik">●</span> ' + t.bekerja;
  if (s.statusMasuk) return '<span class="titik">●</span> ' + t.sudahMasuk + (s.terakhir ? " • " + t.diam + " " + jam(s.terakhir) : "");
  return "○ " + t.belumMasuk;
}
var AVATAR_OMEGA = "assets/omega.webp";
function avatarDataValid(nilai) {
  // Hanya data URL gambar raster yang ditampilkan (pindai/manual).
  return !!(typeof nilai === "string" &&
    /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(nilai) &&
    nilai.length < 900000);
}
function avatarValid(s) { return !!(s && avatarDataValid(s.avatar)); }
function slotOmega(s) {
  if (!s) return false;
  var nama = String(s.nama || "").trim().toLowerCase();
  return s.peran === "Mastermind" || nama === "omega" || nama === "mastermind";
}
/* Urutan menang: avatar manual unggahan Joe, lalu hasil pindai akun,
   lalu avatar Omega bawaan khusus slot Mastermind/Omega. Slot lain
   tidak pernah memakai avatar Omega. */
function avatarSlot(s) {
  if (!s) return null;
  if (avatarDataValid(s.avatarManual)) return { src: s.avatarManual, judul: "Avatar manual slot ini" };
  if (avatarValid(s)) return { src: s.avatar, judul: "Avatar dari akun Muse slot ini" };
  if (slotOmega(s)) return { src: AVATAR_OMEGA, judul: "Avatar Omega" };
  return null;
}
function avatarHTML(s, kecil) {
  var warna = warnaSlot(s);
  var foto = avatarSlot(s);
  if (foto) {
    return '<div class="avatar avatar-foto" title="' + esc(foto.judul) + '">' +
      '<img class="avatar-img" src="' + esc(foto.src) + '" alt="">' +
      (s.badge ? '<span class="badge-angka">' + s.badge + "</span>" : "") + "</div>";
  }
  if (!s.statusMasuk && !kecil) return '<div class="avatar kosong">+</div>';
  return '<div class="avatar" style="background:radial-gradient(circle at 32% 28%,#fff8,' + warna + ' 45%,' + warna + ')">' +
    esc((s.nama || "?").charAt(0).toUpperCase()) +
    (s.badge ? '<span class="badge-angka">' + s.badge + "</span>" : "") + "</div>";
}
/* Catat awal sesi login hanya saat transisi masuk benar-benar
   teramati app. sumber "ditandai" = Joe menandai sudah masuk di Edit
   slot; "terpantau" = app melihat slot sudah masuk (avatar terdeteksi
   / slot dibuka dalam keadaan masuk), jadi waktunya waktu observasi,
   bukan waktu login persis. */
function catatSesiMasuk(s, sumber) {
  if (!s || !s.statusMasuk || s.masukSejak) return false;
  s.masukSejak = Date.now(); s.masukSumber = sumber || "terpantau";
  return true;
}
function bersihkanSesi(s) { delete s.masukSejak; delete s.masukSumber; }
function renderSlot() {
  var grid = $("grid-slot");
  grid.className = "grid-slot" + (state.pengaturan.tampilan === "list" ? " list" : "");
  var html = state.slots.map(function (s, i) {
    return '<div class="kartu kartu-slot" style="animation-delay:' + (i * 70) + 'ms" data-slot="' + esc(s.id) + '">' +
      avatarHTML(s) +
      '<div class="nama-slot">' + esc(s.nama) + (s.peran ? '<span class="badge-peran">' + esc(s.peran) + "</span>" : "") + "</div>" +
      '<div class="status-slot">' + statusSlotTeks(s) + "</div>" +
      '<div class="sesi-login" data-sesi-slot="' + esc(s.id) + '">' + esc(L.teksSesi(s)) + "</div>" +
      '<div class="aksi-slot"><button class="btn utama" data-aksi="buka">' + teks().bukaSlot + "</button>" +
      '<button class="btn" data-aksi="brief">' + teks().kirimBrief + "</button></div>" +
      '<div class="edit-reset"><button data-aksi="edit">Edit</button> • <button class="reset" data-aksi="reset">Reset</button></div>' +
      "</div>";
  }).join("");
  html += '<div class="kartu kartu-slot" data-aksi="baru"><div class="avatar kosong">+</div>' +
    '<div class="nama-slot">' + teks().slotBaru + '</div><div class="status-slot">Tambah akun Muse</div></div>';
  grid.innerHTML = html;
  grid.querySelectorAll("[data-slot]").forEach(function (kartu) {
    kartu.addEventListener("click", function (e) {
      var aksi = e.target.dataset ? e.target.dataset.aksi : "";
      var s = slotById(kartu.dataset.slot); if (!s) return;
      if (aksi === "buka") bukaSlot(s);
      else if (aksi === "brief") { pindahTab("talk"); $("composer-target").value = s.nama; $("composer-teks").focus(); }
      else if (aksi === "edit") dialogSlot(s);
      else if (aksi === "reset") resetSlot(s);
    });
  });
  var baru = grid.querySelector('[data-aksi="baru"]');
  if (baru) baru.addEventListener("click", function () { dialogSlot(null); });
  renderTargetComposer(); renderFilterAgent();
}
function bukaSlot(s) {
  s.terakhir = Date.now(); s.badge = 0;
  catatSesiMasuk(s, "terpantau");
  simpanSemua(); renderSlot(); renderAgent();
  if (window.museGalaxy && window.museGalaxy.bukaSlot) {
    window.museGalaxy.bukaSlot(s.id, s.nama);
    /* Proses utama membaca token slot ini setelah pindai avatar. */
    if (window.museGalaxy.bacaUsage) { membacaToken[s.id] = true; renderToken(); }
    toast("Slot " + s.nama + " dibuka di jendela terpisah (sesi terisolasi).");
  } else {
    window.open("https://muse.ai", "_blank", "noopener");
    toast("muse.ai dibuka di tab baru. Di browser biasa sesi antar slot tidak terisolasi.");
  }
}
function resetSlot(s) {
  if (!confirm("Reset slot " + s.nama + "? Status masuk, avatar tersimpan, dan penanda lokal slot ini dibersihkan. Akun Muse-nya tidak terhapus.")) return;
  s.statusMasuk = false; s.bekerja = false; s.badge = 0;
  bersihkanSesi(s);
  delete s.avatar; delete s.avatarDiperbarui; delete s.avatarManual;
  delete s.usageToken; delete s.batasToken; delete s.tokenTerpakai; delete s.tokenReset;
  if (window.museGalaxy && window.museGalaxy.resetSlot) window.museGalaxy.resetSlot(s.id);
  simpanSemua(); renderSemua(); toast("Slot " + s.nama + " direset.");
}
/* Perkecil gambar unggahan avatar manual: potong persegi tengah,
   maks 256x256, hasil data URL PNG/JPEG yang aman disimpan lokal. */
function perkecilGambarUnggahan(berkas, selesai) {
  if (!berkas || !/^image\//.test(berkas.type || "")) { selesai(null); return; }
  var url = URL.createObjectURL(berkas);
  var img = new Image();
  img.onload = function () {
    try {
      var sisi = Math.min(img.naturalWidth, img.naturalHeight);
      if (!sisi) { selesai(null); return; }
      var target = Math.min(256, sisi);
      var kanvas = document.createElement("canvas");
      kanvas.width = target; kanvas.height = target;
      var ctx = kanvas.getContext("2d");
      ctx.drawImage(img, (img.naturalWidth - sisi) / 2, (img.naturalHeight - sisi) / 2,
        sisi, sisi, 0, 0, target, target);
      var dataUrl = kanvas.toDataURL("image/png");
      if (dataUrl.length > 450000) dataUrl = kanvas.toDataURL("image/jpeg", 0.85);
      selesai(avatarDataValid(dataUrl) ? dataUrl : null);
    } catch (e) { selesai(null); }
    URL.revokeObjectURL(url);
  };
  img.onerror = function () { URL.revokeObjectURL(url); selesai(null); };
  img.src = url;
}
function dialogSlot(s) {
  var baru = !s;
  s = s || { id: uid(), nama: "", peran: "Anggota", email: "", statusMasuk: false, bekerja: false, badge: 0, terakhir: 0 };
  bukaModal(
    "<h3>" + (baru ? "Slot baru" : "Edit slot") + "</h3>" +
    '<label>Nama slot<input id="f-nama" value="' + esc(s.nama) + '" placeholder="mis. Alpha"></label>' +
    '<label>Peran<select id="f-peran">' +
    ["Mastermind", "Manager", "Anggota"].map(function (p) {
      return '<option' + (s.peran === p ? " selected" : "") + ">" + p + "</option>";
    }).join("") + "</select></label>" +
    '<label>Email akun (catatan saja)<input id="f-email" value="' + esc(s.email || "") + '" placeholder="nama@email.com"></label>' +
    '<label><input type="checkbox" id="f-masuk"' + (s.statusMasuk ? " checked" : "") + ' style="width:auto"> Sudah masuk (penanda manual di web)</label>' +
    '<p class="redup">Token agent ini dibaca otomatis dari usage Muse dan ditampilkan di menu Token — tidak perlu diisi manual.</p>' +
    '<label>Avatar manual (menang atas hasil pindai akun)' +
    '<input type="file" id="f-avatar-manual" accept="image/*"></label>' +
    '<div id="f-avatar-pratinjau">' + avatarHTML(s, true) + "</div>" +
    '<p class="redup" id="f-avatar-keterangan">' +
    (avatarDataValid(s.avatarManual) ? "Avatar manual aktif. Unggah gambar lain untuk mengganti, atau hapus untuk kembali ke avatar hasil pindai."
      : "Belum ada avatar manual; unggah gambar bila avatar akun belum terdeteksi otomatis.") + "</p>" +
    (avatarDataValid(s.avatarManual)
      ? '<div class="baris-tombol"><button class="btn bahaya" id="f-avatar-hapus" type="button">Hapus avatar manual</button></div>' : "") +
    '<div class="baris-tombol"><button class="btn utama" id="f-simpan">Simpan</button>' +
    (baru ? "" : '<button class="btn bahaya" id="f-hapus">Hapus slot</button>') +
    '<button class="btn" id="f-batal">Batal</button></div>'
  );
  $("f-batal").onclick = tutupModal;
  var avatarManualBaru; // undefined = tidak diubah, null = dihapus, string = data URL baru
  $("f-avatar-manual").onchange = function () {
    var berkas = this.files && this.files[0];
    if (!berkas) return;
    perkecilGambarUnggahan(berkas, function (dataUrl) {
      if (!dataUrl) { toast("Gambar avatar tidak bisa dibaca."); return; }
      avatarManualBaru = dataUrl;
      $("f-avatar-pratinjau").innerHTML =
        '<div class="avatar avatar-foto"><img class="avatar-img" src="' + dataUrl + '" alt=""></div>';
      $("f-avatar-keterangan").textContent =
        "Avatar manual baru siap; tekan Simpan untuk memasangnya.";
    });
  };
  var btnHapusAvatar = $("f-avatar-hapus");
  if (btnHapusAvatar) btnHapusAvatar.onclick = function () {
    avatarManualBaru = null;
    $("f-avatar-pratinjau").innerHTML = avatarHTML(
      { nama: s.nama, peran: s.peran, avatar: s.avatar, statusMasuk: s.statusMasuk, badge: 0 }, true);
    $("f-avatar-keterangan").textContent =
      "Avatar manual akan dihapus saat Simpan; slot kembali ke avatar hasil pindai.";
    btnHapusAvatar.remove();
  };
  $("f-simpan").onclick = function () {
    var nama = $("f-nama").value.trim();
    if (!nama) { toast("Nama slot wajib diisi."); return; }
    s.nama = nama; s.peran = $("f-peran").value; s.email = $("f-email").value.trim();
    var masukSebelum = !!s.statusMasuk;
    s.statusMasuk = $("f-masuk").checked;
    if (s.statusMasuk && !masukSebelum) { bersihkanSesi(s); catatSesiMasuk(s, "ditandai"); }
    else if (!s.statusMasuk) bersihkanSesi(s);
    delete s.batasToken; delete s.tokenTerpakai; delete s.tokenReset;
    if (avatarManualBaru === null) delete s.avatarManual;
    else if (typeof avatarManualBaru === "string") s.avatarManual = avatarManualBaru;
    if (baru) state.slots.push(s);
    simpanSemua(); tutupModal(); renderSemua(); toast("Slot " + nama + " tersimpan.");
    if (s.statusMasuk) bacaTokenSlot(s);
  };
  var hapus = $("f-hapus");
  if (hapus) hapus.onclick = function () {
    if (!confirm("Hapus slot " + s.nama + " dari aplikasi ini?")) return;
    state.slots = state.slots.filter(function (x) { return x.id !== s.id; });
    simpanSemua(); tutupModal(); renderSemua();
  };
}

/* ---------- Broadcast ---------- */
function dialogBroadcast() {
  if (!state.slots.length) { toast("Tambah slot dulu."); return; }
  bukaModal("<h3>Broadcast ke semua slot</h3>" +
    '<label>Pesan<textarea id="f-broadcast" rows="5" placeholder="Tulis brief untuk semua agent…"></textarea></label>' +
    '<p class="redup">Pesan tercatat di Muse Talk, jadi quest tiap agent, dan disalin ke clipboard. ' +
    (window.museGalaxy ? "Di aplikasi Windows pesan juga diisikan ke jendela slot yang terbuka." :
      "Di browser biasa tempel manual di tab muse.ai tiap akun.") + "</p>" +
    '<div class="baris-tombol"><button class="btn utama" id="f-kirim-broadcast">Kirim Broadcast</button>' +
    '<button class="btn" id="f-batal">Batal</button></div>');
  $("f-batal").onclick = tutupModal;
  $("f-kirim-broadcast").onclick = function () {
    var isi = $("f-broadcast").value.trim();
    if (!isi) { toast("Pesan kosong."); return; }
    tutupModal(); kirimKeRoom(isi, "Semua", true);
  };
}

/* ---------- Quest ---------- */
function buatQuest(slot, brief, pemberi) {
  var q = { id: uid(), slotId: slot.id, judul: L.judulDariBrief(brief), deskripsi: brief,
    pemberi: pemberi || state.pengaturan.namaSaya, prioritas: "Sedang", status: "Dikerjakan",
    dibuat: Date.now(), diubah: Date.now() };
  state.quests.unshift(q);
  kirimPesanServer("Quest", "Mastermind", "brief", L.encodeQuest(q));
  return q;
}
function sinkronQuest(q) {
  q.diubah = Date.now();
  kirimPesanServer("Quest", "Mastermind", "brief", L.encodeQuest(q));
}
function renderQuest() {
  var btnHapusSemua = $("btn-quest-hapus-semua");
  if (btnHapusSemua) {
    btnHapusSemua.disabled = !state.quests.length;
    btnHapusSemua.textContent = state.quests.length ?
      "Hapus semua quest (" + state.quests.length + ")" : "Hapus semua quest";
  }
  var hitung = { Antre: 0, Dikerjakan: 0, Review: 0, Selesai: 0 };
  state.quests.forEach(function (q) { if (hitung[q.status] != null) hitung[q.status]++; });
  $("ringkasan-quest").innerHTML = L.STATUS.map(function (s, i) {
    return '<div class="kotak" style="animation-delay:' + (i * 70) + 'ms"><b>' + hitung[s] + "</b><span>" + s + "</span></div>";
  }).join("");
  var fa = $("filter-agent").value, fs = $("filter-status").value;
  var daftar = state.quests.filter(function (q) {
    return (!fa || q.slotId === fa) && (!fs || q.status === fs);
  });
  $("daftar-quest").innerHTML = daftar.length ? daftar.map(function (q, i) {
    var s = slotById(q.slotId);
    return '<div class="kartu kartu-quest" style="animation-delay:' + (i * 60) + 'ms" data-quest="' + esc(q.id) + '">' +
      '<div class="atas"><b>⚔ ' + esc(q.judul) + '</b><span><span class="chip ' + esc(q.prioritas) + '">' + esc(q.prioritas) +
      '</span> <span class="chip ' + esc(q.status) + '">' + esc(q.status) + "</span></span></div>" +
      '<p class="redup">' + esc(L.potong(q.deskripsi, 240)) + "</p>" +
      '<p class="redup">Agent: <b>' + esc(s ? s.nama : "(slot terhapus)") + "</b> • Pemberi: " + esc(q.pemberi) +
      " • " + jam(q.dibuat) + " — ketuk untuk majukan status, ketuk lama/kanan untuk edit</p></div>";
  }).join("") : '<div class="kartu"><p class="redup">Belum ada quest. Kirim brief dari Muse Talk atau Broadcast, quest-nya muncul di sini.</p></div>';
  $("daftar-quest").querySelectorAll("[data-quest]").forEach(function (el) {
    el.addEventListener("click", function () {
      var q = state.quests.find(function (x) { return x.id === el.dataset.quest; });
      if (!q) return;
      q.status = L.statusBerikut(q.status); sinkronQuest(q); simpanSemua(); renderQuest(); dataOffice();
      toast("Quest " + q.judul + " → " + q.status);
    });
    el.addEventListener("contextmenu", function (e) { e.preventDefault(); dialogQuest(el.dataset.quest); });
  });
}
function renderFilterAgent() {
  var sel = $("filter-agent"), nilai = sel.value;
  sel.innerHTML = '<option value="">Semua agent</option>' + state.slots.map(function (s) {
    return '<option value="' + esc(s.id) + '">' + esc(s.nama) + "</option>";
  }).join("");
  sel.value = nilai;
}
function dialogQuest(id) {
  var q = id ? state.quests.find(function (x) { return x.id === id; }) : null;
  var baru = !q;
  if (!state.slots.length) { toast("Tambah slot dulu."); return; }
  q = q || { id: uid(), slotId: state.slots[0].id, judul: "", deskripsi: "", pemberi: state.pengaturan.namaSaya,
    prioritas: "Sedang", status: "Antre", dibuat: Date.now(), diubah: Date.now() };
  bukaModal("<h3>" + (baru ? "Quest manual" : "Edit quest") + "</h3>" +
    '<label>Agent<select id="f-q-agent">' + state.slots.map(function (s) {
      return '<option value="' + esc(s.id) + '"' + (q.slotId === s.id ? " selected" : "") + ">" + esc(s.nama) + "</option>";
    }).join("") + "</select></label>" +
    '<label>Judul<input id="f-q-judul" value="' + esc(q.judul) + '"></label>' +
    '<label>Deskripsi<textarea id="f-q-deskripsi" rows="4">' + esc(q.deskripsi) + "</textarea></label>" +
    '<label>Prioritas<select id="f-q-prioritas">' + L.PRIORITAS.map(function (p) {
      return '<option' + (q.prioritas === p ? " selected" : "") + ">" + p + "</option>";
    }).join("") + "</select></label>" +
    '<label>Status<select id="f-q-status">' + L.STATUS.map(function (s) {
      return '<option' + (q.status === s ? " selected" : "") + ">" + s + "</option>";
    }).join("") + "</select></label>" +
    '<div class="baris-tombol"><button class="btn utama" id="f-q-simpan">Simpan</button>' +
    (baru ? "" : '<button class="btn bahaya" id="f-q-hapus">Hapus</button>') +
    '<button class="btn" id="f-batal">Batal</button></div>');
  $("f-batal").onclick = tutupModal;
  $("f-q-simpan").onclick = function () {
    q.slotId = $("f-q-agent").value; q.judul = $("f-q-judul").value.trim() || "Quest";
    q.deskripsi = $("f-q-deskripsi").value.trim(); q.prioritas = $("f-q-prioritas").value;
    q.status = $("f-q-status").value;
    if (baru) state.quests.unshift(q);
    sinkronQuest(q); simpanSemua(); tutupModal(); renderQuest(); dataOffice();
  };
  var hapus = $("f-q-hapus");
  if (hapus) hapus.onclick = function () {
    tandaiQuestTerhapus([q.id]);
    state.quests = state.quests.filter(function (x) { return x.id !== q.id; });
    simpanSemua(); tutupModal(); renderQuest(); renderMonitor(); dataOffice();
    toast("Quest dihapus dan tidak akan muncul lagi saat Sinkron di perangkat ini.");
  };
}
function dialogHapusSemuaQuest() {
  var jumlah = state.quests.length;
  if (!jumlah) { toast("Tidak ada quest yang bisa dihapus."); return; }
  bukaModal("<h3>Hapus semua quest?</h3>" +
    '<p class="redup">' + jumlah + " quest yang sudah diberikan (semua status: Antre, Dikerjakan, " +
    "Review, dan Selesai) akan dihapus dari aplikasi ini. Quest lama yang masih tersimpan di server " +
    "tidak akan muncul lagi saat Sinkron di perangkat ini. Tindakan ini tidak bisa dibatalkan.</p>" +
    '<div class="baris-tombol"><button class="btn bahaya" id="f-q-hapus-semua">Ya, hapus ' + jumlah + " quest</button>" +
    '<button class="btn" id="f-batal">Batal</button></div>');
  $("f-batal").onclick = tutupModal;
  $("f-q-hapus-semua").onclick = function () {
    var slotAktif = {};
    state.quests.forEach(function (q) {
      if (q.status === "Antre" || q.status === "Dikerjakan") slotAktif[q.slotId] = true;
    });
    tandaiQuestTerhapus(state.quests.map(function (q) { return q.id; }));
    state.quests = [];
    state.slots.forEach(function (s) { if (slotAktif[s.id]) s.bekerja = false; });
    simpanSemua(); tutupModal(); renderQuest(); renderMonitor(); renderSlot(); dataOffice();
    toast(jumlah + " quest dihapus. Quest lama tidak akan muncul lagi saat Sinkron.");
  };
}

/* ---------- Muse Talk ---------- */
function renderTargetComposer() {
  var sel = $("composer-target"), nilai = sel.value;
  sel.innerHTML = '<option value="Semua">Semua</option>' + state.slots.map(function (s) {
    return '<option value="' + esc(s.nama) + '">' + esc(s.nama) + "</option>";
  }).join("");
  if (nilai) sel.value = nilai;
  $("composer-teks").placeholder = "Tulis pesan sebagai " + state.pengaturan.namaSaya + "…";
}
function namaWarna(nama) { return WARNA[Math.abs(hash(nama)) % WARNA.length]; }
function renderRoom() {
  var peserta = state.slots.length + 1;
  $("room-avatars").innerHTML = state.slots.slice(0, 5).map(function (s) { return avatarHTML(s, true); }).join("") +
    '<div class="avatar" style="background:radial-gradient(circle at 32% 28%,#fff8,#7c3aed 50%,#4c1d95)">' +
    esc(state.pengaturan.namaSaya.charAt(0).toUpperCase()) + "</div>";
  $("room-jumlah").textContent = peserta;
  var html = state.pesan.filter(function (m) {
    return !L.adalahQuest(m.text) && !L.adalahPenandaBersih(m.text) && !L.adalahDM(m.text);
  }).map(function (m) {
    var p = L.parsePesan(m.text);
    if (p.lampiran) return gelembungLampiran(m, p);
    var slot = p.slotId ? slotById(p.slotId) : null;
    if (!slot && m.sender) {
      slot = state.slots.find(function (s) { return s.nama === m.sender; }) || null;
    }
    var nama = p.saya ? state.pengaturan.namaSaya : (slot ? slot.nama : (m.sender || "Peserta"));
    var peran = slot ? slot.peran : (m.role || "");
    var isi = esc(p.isi).replace(/@[\p{L}0-9_.\-]+/gu, function (x) {
      return '<span class="mention">' + x + "</span>";
    });
    if (p.isi.indexOf(L.AWAL_POLLING) === 0) isi = renderPolling(p.isi);
    var avatarPengirim = "";
    if (!p.saya) {
      if (String(m.sender || "").trim().toLowerCase() === "omega") {
        avatarPengirim = '<div class="avatar avatar-foto" title="Avatar Omega">' +
          '<img class="avatar-img" src="' + AVATAR_OMEGA + '" alt=""></div>';
      } else if (slot) avatarPengirim = avatarHTML(slot, true);
      else avatarPengirim = '<div class="avatar" style="background:radial-gradient(circle at 32% 28%,#fff8,' +
        namaWarna(nama) + ' 50%,' + namaWarna(nama) + ')">' +
        esc(nama.charAt(0).toUpperCase()) + "</div>";
    }
    return '<div class="baris-pesan' + (p.saya ? " saya" : "") + '">' +
      avatarPengirim +
      '<div><div class="meta-pesan"><b style="color:' + (p.saya ? "#c4b5fd" : namaWarna(nama)) + '">' + esc(nama) + "</b>" +
      (peran && !p.saya ? '<span class="badge-peran">' + esc(peran) + "</span>" : "") +
      '<span class="jam">' + jam(m.createdAt) + (p.target ? " • ke " + esc(p.target) : "") + "</span></div>" +
      '<div class="gelembung">' + isi + "</div></div></div>";
  }).join("");
  $("room-pesan").innerHTML = html || '<div class="kartu"><p class="redup">Room masih kosong. Kirim brief pertamamu ke Semua atau slot tertentu — brief itu otomatis jadi quest para agent.</p></div>';
}
function renderPolling(isi) {
  var bagian = isi.slice(L.AWAL_POLLING.length).split("|");
  var id = (bagian[0] || "").trim(), tanya = bagian[1] || "Polling", opsi = bagian.slice(2);
  var suara = L.hitungSuara(state.pesan.map(function (m) { return m.text; }), id);
  return "<b>📊 " + esc(tanya) + "</b><br>" + opsi.map(function (o) {
    return esc(o) + " — " + (suara[o.trim()] || 0) + " suara " +
      '<button class="btn" style="padding:4px 12px;font-size:12px" onclick="suaraPolling(\'' +
      esc(id) + "','" + esc(o.trim()).replace(/'/g, "") + "')\">Pilih</button>";
  }).join("<br>");
}
window.suaraPolling = function (id, opsi) {
  var teksSuara = L.AWAL_SUARA + id + "|" + opsi;
  state.pesan.push({ id: uid(), sender: state.pengaturan.namaSaya, role: "", kind: "pesan",
    text: teksSuara, createdAt: Date.now() });
  kirimPesanServer(state.pengaturan.namaSaya, "", "pesan", teksSuara);
  simpanSemua(); renderRoom();
};
function gelembungLampiran(m, p) {
  var lokal = state.lampiranLokal[m.id];
  var isi = "📎 <b>" + esc(p.isi) + "</b>";
  if (lokal) {
    if (lokal.jenis.indexOf("image/") === 0) isi += '<img class="pratinjau" src="' + lokal.url + '" alt="">';
    else if (lokal.jenis.indexOf("video/") === 0) isi += '<video controls src="' + lokal.url + '"></video>';
    else if (lokal.jenis.indexOf("audio/") === 0) isi += '<br><audio controls src="' + lokal.url + '"></audio>';
    isi += '<div class="status-lampiran">' + esc(lokal.nama) + " • " + Math.round(lokal.ukuran / 1024) +
      " KB • tersimpan di perangkat ini, belum diteruskan ke slot/server</div>";
  } else {
    isi += '<div class="status-lampiran">Berkas hanya ada di perangkat pengirim.</div>';
  }
  return '<div class="baris-pesan saya"><div><div class="meta-pesan"><b style="color:#c4b5fd">' +
    esc(state.pengaturan.namaSaya) + '</b><span class="jam">' + jam(m.createdAt) + '</span></div>' +
    '<div class="gelembung">' + isi + "</div></div></div>";
}
function gulirRoom() {
  var el = $("room-pesan"); el.scrollTop = el.scrollHeight;
}
function kirimKeRoom(isi, target, dariBroadcast) {
  var pesan = { id: uid(), sender: state.pengaturan.namaSaya, role: "Mastermind", kind: "brief",
    text: L.bungkusSaya(target === "Semua" ? "" : target, isi), createdAt: Date.now() };
  state.pesan.push(pesan);
  kirimPesanServer(pesan.sender, pesan.role, "brief", pesan.text);
  var penerima = target === "Semua" ? state.slots :
    state.slots.filter(function (s) { return s.nama === target; });
  penerima.forEach(function (s) { buatQuest(s, isi, state.pengaturan.namaSaya); s.bekerja = true; });
  if (navigator.clipboard) navigator.clipboard.writeText(isi).catch(function () {});
  if (window.museGalaxy && window.museGalaxy.broadcast) {
    window.museGalaxy.broadcast(isi, penerima.map(function (s) { return s.id; })).then(function (hasil) {
      toast(hasil && hasil.terisi ? "Brief diisikan ke " + hasil.terisi + " jendela slot. Tekan kirim di slotnya." :
        "Brief tercatat jadi quest. Buka slotnya lalu tempel brief (sudah disalin).");
    });
  } else {
    toast("Brief tercatat jadi quest " + penerima.length + " agent dan disalin ke clipboard.");
  }
  simpanSemua(); renderSemua(); gulirRoom();
}
$("btn-kirim").addEventListener("click", function () {
  var isi = $("composer-teks").value.trim();
  if (!isi) return;
  $("composer-teks").value = "";
  kirimKeRoom(isi, $("composer-target").value, false);
});
$("composer-teks").addEventListener("keydown", function (e) {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("btn-kirim").click(); }
});
$("btn-pesan-baru").addEventListener("click", function () {
  sinkron.pesanBaru = 0; perbaruiIndikatorPesanBaru(); gulirRoom();
});
$("room-pesan").addEventListener("scroll", function () {
  var el = $("room-pesan");
  if (sinkron.pesanBaru > 0 &&
      el.scrollHeight - el.scrollTop - el.clientHeight < 120) {
    sinkron.pesanBaru = 0; perbaruiIndikatorPesanBaru();
  }
});
/* Hapus semua history chat Muse Talk (revisi 5). Penghapusan fisik di
   server dicoba dulu lewat DELETE /api/messages. Bila server belum
   mendukungnya (mis. 404), penanda [[MG-BERSIH]] diposting sebagai
   epoch room: semua perangkat Muse Galaxy yang sinkron menyembunyikan
   pesan/brief/quest sebelum penanda itu. */
function selesaikanHapusHistory(epoch, pesanToast) {
  terapkanEpochBersih(epoch);
  sinkron.pesanBaru = 0; perbaruiIndikatorPesanBaru();
  sinkron.tandaTerakhir = L.tandaSinkron(state.quests, state.pesan);
  simpanSemua(); renderSemua(); gulirRoom();
  toast(pesanToast);
}
function hapusSemuaHistoryChat() {
  if (!serverSiap()) {
    selesaikanHapusHistory(Date.now(),
      "History chat dibersihkan di perangkat ini. Atur server dulu agar berlaku di semua perangkat.");
    return;
  }
  toast("Menghapus history chat…");
  api("DELETE", "/api/messages").then(function () {
    selesaikanHapusHistory(Date.now(), "History chat terhapus dari server.");
  }).catch(function () {
    /* Server belum mendukung hapus fisik: kirim penanda bersih. */
    var teksPenanda = L.AWAL_BERSIH + " History chat Muse Talk dibersihkan atas perintah " +
      state.pengaturan.namaSaya + ".";
    return api("POST", "/api/messages", { sender: state.pengaturan.namaSaya,
      role: "Mastermind", kind: "sistem", text: teksPenanda }).then(function (j) {
      var tersimpan = (j && j.message) || {};
      selesaikanHapusHistory(tersimpan.createdAt || Date.now(),
        "Penanda bersih terkirim: history lama tersembunyi di semua perangkat yang sinkron. " +
        "Server belum mendukung penghapusan fisik.");
    });
  }).catch(function (e) {
    toast("Gagal menghapus history chat: " + e.message);
  });
}
function dialogHapusHistoryChat() {
  bukaModal("<h3>Hapus semua history chat?</h3>" +
    '<p class="redup">Semua history chat Muse Talk sebelum penanda bersih akan disembunyikan ' +
    "di semua perangkat Muse Galaxy yang sinkron, termasuk brief dan quest yang berasal dari " +
    "history lama itu. Penghapusan fisik di server dicoba dulu; bila server belum mendukungnya, " +
    "penanda bersih dikirim ke room dan history lama tetap tersembunyi saat sinkron. " +
    "Tindakan ini tidak bisa dibatalkan dari aplikasi.</p>" +
    '<div class="baris-tombol"><button class="btn bahaya" id="f-history-hapus">Ya, hapus semua history</button>' +
    '<button class="btn" id="f-batal">Batal</button></div>');
  $("f-batal").onclick = tutupModal;
  $("f-history-hapus").onclick = function () { tutupModal(); hapusSemuaHistoryChat(); };
}
$("btn-talk-kembali").addEventListener("click", function () { pindahTab("akun"); });
$("btn-talk-menu").addEventListener("click", function () {
  var menu = $("room-menu");
  menu.classList.toggle("tersembunyi");
  menu.innerHTML =
    '<button id="rm-sync">⟳ Muat pesan &amp; quest dari server</button>' +
    '<button id="rm-polling">📊 Buat polling</button>' +
    '<button id="rm-nama">✎ Ganti nama saya (' + esc(state.pengaturan.namaSaya) + ")</button>" +
    '<button id="rm-hapus-history">🗑 Hapus semua history chat</button>';
  $("rm-sync").onclick = function () { menu.classList.add("tersembunyi"); muatDariServer(); };
  $("rm-nama").onclick = function () {
    var nama = prompt("Nama tampil kamu di room:", state.pengaturan.namaSaya);
    if (nama && nama.trim()) {
      state.pengaturan.namaSaya = nama.trim(); simpanSemua(); renderRoom(); renderTargetComposer();
    }
    menu.classList.add("tersembunyi");
  };
  $("rm-hapus-history").onclick = function () {
    menu.classList.add("tersembunyi");
    dialogHapusHistoryChat();
  };
  $("rm-polling").onclick = function () {
    menu.classList.add("tersembunyi");
    bukaModal("<h3>Buat polling</h3>" +
      '<label>Pertanyaan<input id="f-pol-tanya" placeholder="mis. Thumbnail mana yang dipakai?"></label>' +
      '<label>Opsi (pisah koma)<input id="f-pol-opsi" placeholder="Opsi A, Opsi B, Opsi C"></label>' +
      '<div class="baris-tombol"><button class="btn utama" id="f-pol-kirim">Kirim polling</button>' +
      '<button class="btn" id="f-batal">Batal</button></div>');
    $("f-batal").onclick = tutupModal;
    $("f-pol-kirim").onclick = function () {
      var tanya = $("f-pol-tanya").value.trim();
      var opsi = $("f-pol-opsi").value.split(",").map(function (x) { return x.trim(); }).filter(Boolean);
      if (!tanya || opsi.length < 2) { toast("Isi pertanyaan dan minimal 2 opsi."); return; }
      var teksPol = L.AWAL_POLLING + uid() + "|" + tanya + "|" + opsi.join("|");
      state.pesan.push({ id: uid(), sender: state.pengaturan.namaSaya, role: "", kind: "pesan",
        text: teksPol, createdAt: Date.now() });
      kirimPesanServer(state.pengaturan.namaSaya, "", "pesan", teksPol);
      simpanSemua(); tutupModal(); renderRoom(); gulirRoom();
    };
  };
});
$("btn-lampiran").addEventListener("click", function () {
  $("menu-lampiran").classList.toggle("tersembunyi");
});
document.querySelectorAll("#menu-lampiran button").forEach(function (b) {
  b.addEventListener("click", function () {
    var input = $("input-file");
    input.accept = b.dataset.jenis;
    $("menu-lampiran").classList.add("tersembunyi");
    input.click();
  });
});
$("input-file").addEventListener("change", function (e) {
  var file = e.target.files[0]; if (!file) return;
  var pesan = { id: uid(), sender: state.pengaturan.namaSaya, role: "", kind: "pesan",
    text: L.bungkusLampiran(file.name, Math.round(file.size / 1024) + " KB"), createdAt: Date.now() };
  state.lampiranLokal[pesan.id] = { nama: file.name, jenis: file.type || "application/octet-stream",
    ukuran: file.size, url: URL.createObjectURL(file) };
  state.pesan.push(pesan);
  kirimPesanServer(pesan.sender, "", "pesan", pesan.text);
  simpanSemua(); renderRoom(); gulirRoom();
  toast("Lampiran tampil di room. Berkasnya hanya di perangkat ini.");
  e.target.value = "";
});

/* ---------- Office ---------- */
function dataOffice() {
  var quest = {};
  state.quests.forEach(function (q) {
    if ((q.status === "Antre" || q.status === "Dikerjakan") && !quest[q.slotId]) quest[q.slotId] = q.judul;
  });
  window.MuseOffice.data(state.slots.map(function (s) {
    /* Kepala karakter Office memakai avatar yang sama persis dengan
       kartu Akun/Agent/Token: avatarSlot (manual > hasil pindai >
       Omega bawaan khusus Mastermind/Omega), null = huruf awal.
       dataOffice dipanggil dari renderSemua dan jalur avatar IPC,
       jadi perubahan avatar ikut tersinkron saat Office terbuka. */
    var foto = avatarSlot(s);
    return { id: s.id, nama: s.nama, peran: s.peran, warna: warnaSlot(s),
      statusMasuk: !!s.statusMasuk, bekerja: !!s.bekerja,
      avatarSrc: foto ? foto.src : null };
  }), quest);
}
function mulaiOffice() {
  dataOffice();
  window.MuseOffice.mulai($("office-canvas"), function (id) {
    var s = slotById(id); if (!s) return;
    var q = state.quests.find(function (x) {
      return x.slotId === id && (x.status === "Antre" || x.status === "Dikerjakan");
    });
    bukaModal("<h3>" + esc(s.nama) + (s.peran ? '<span class="badge-peran">' + esc(s.peran) + "</span>" : "") + "</h3>" +
      '<p class="redup">Status: ' + (s.bekerja ? "Bekerja…" : s.statusMasuk ? "Sudah masuk" : "Belum masuk") +
      (q ? "<br>Quest aktif: ⚔ " + esc(q.judul) + " (" + esc(q.status) + ")" : "<br>Tidak ada quest aktif.") + "</p>" +
      '<div class="baris-tombol"><button class="btn utama" id="o-buka">Buka Slot</button>' +
      '<button class="btn" id="o-brief">Kirim Brief</button><button class="btn" id="f-batal">Tutup</button></div>');
    $("f-batal").onclick = tutupModal;
    $("o-buka").onclick = function () { tutupModal(); bukaSlot(s); };
    $("o-brief").onclick = function () {
      tutupModal(); pindahTab("talk"); $("composer-target").value = s.nama; $("composer-teks").focus();
    };
  });
}
$("btn-office-reset").addEventListener("click", function () { window.MuseOffice.resetKamera(); });

/* ---------- Agent: chat pribadi, status, last seen (revisi 6) ---------- */
var agentAktifId = "";
function pesanDM(slotId) {
  return state.pesan.filter(function (m) {
    var dm = L.parseDM(m.text);
    return dm && dm.slotId === slotId;
  });
}
function dmBelumDibaca(s) {
  var terbaca = state.dmTerbaca[s.id] || 0;
  return pesanDM(s.id).filter(function (m) {
    return m.sender !== state.pengaturan.namaSaya && (m.createdAt || 0) > terbaca;
  }).length;
}
function tandaiDMDibaca(slotId) {
  var maks = state.dmTerbaca[slotId] || 0;
  pesanDM(slotId).forEach(function (m) {
    if ((m.createdAt || 0) > maks) maks = m.createdAt;
  });
  if (maks !== (state.dmTerbaca[slotId] || 0)) {
    state.dmTerbaca[slotId] = maks; simpan("dmTerbaca", state.dmTerbaca);
  }
}
function kelasStatusAgent(status) {
  return status === "Bekerja" ? "bekerja" : status === "Siap" ? "siap" :
    status === "Idle" ? "idle" : "belum";
}
function renderAgent() {
  var daftar = $("daftar-agent");
  if (!daftar) return;
  if (!slotById(agentAktifId)) agentAktifId = state.slots.length ? state.slots[0].id : "";
  /* Thread yang sedang dibuka dianggap dibaca. */
  if (tabAktif === "agent" && agentAktifId) tandaiDMDibaca(agentAktifId);
  daftar.innerHTML = state.slots.length ? state.slots.map(function (s) {
    var ls = L.lastSeenAgent(s, state.pesan, state.quests);
    var status = L.statusAgent(s, state.quests, ls);
    var belum = dmBelumDibaca(s);
    return '<button class="baris-agent' + (s.id === agentAktifId ? " aktif" : "") +
      '" data-agent="' + esc(s.id) + '">' + avatarHTML(s, true) +
      '<span class="agent-info"><b>' + esc(s.nama) +
      (s.peran ? '<span class="badge-peran">' + esc(s.peran) + "</span>" : "") + "</b>" +
      '<span class="status-agent ' + kelasStatusAgent(status) + '">● ' + esc(status) + "</span>" +
      '<span class="last-seen">Terakhir terlihat: ' +
      (ls ? esc(L.waktuRelatif(ls)) + " • " + jam(ls) : "belum tercatat") + "</span></span>" +
      (belum ? '<span class="badge-angka badge-dm">' + belum + "</span>" : "") + "</button>";
  }).join("") : '<div class="kartu"><p class="redup">Belum ada slot agent. Tambah slot di menu Akun.</p></div>';
  daftar.querySelectorAll("[data-agent]").forEach(function (el) {
    el.addEventListener("click", function () {
      agentAktifId = el.dataset.agent;
      tandaiDMDibaca(agentAktifId);
      renderAgent(); gulirThreadAgent();
      var kotak = $("agent-composer-teks"); if (kotak) kotak.focus();
    });
  });
  renderThreadAgent();
}
function gulirThreadAgent() {
  var el = $("agent-thread-pesan");
  if (el) el.scrollTop = el.scrollHeight;
}
function renderThreadAgent() {
  var kepala = $("agent-thread-kepala"), wadah = $("agent-thread-pesan");
  if (!kepala || !wadah) return;
  var s = slotById(agentAktifId);
  /* Jaga composer dan posisi scroll thread saat auto-refresh. */
  var dekatBawah = wadah.scrollHeight - wadah.scrollTop - wadah.clientHeight < 120;
  var scrollLama = wadah.scrollTop;
  if (!s) {
    kepala.innerHTML = '<p class="redup">Pilih agent untuk mulai chat pribadi.</p>';
    wadah.innerHTML = "";
    return;
  }
  var ls = L.lastSeenAgent(s, state.pesan, state.quests);
  var status = L.statusAgent(s, state.quests, ls);
  kepala.innerHTML = avatarHTML(s, true) +
    '<div><b>' + esc(s.nama) + (s.peran ? '<span class="badge-peran">' + esc(s.peran) + "</span>" : "") + "</b>" +
    '<div class="last-seen"><span class="status-agent ' + kelasStatusAgent(status) + '">● ' + esc(status) +
    "</span> • Terakhir terlihat: " +
    (ls ? esc(L.waktuRelatif(ls)) + " • " + jam(ls) : "belum tercatat") + "</div></div>";
  var daftar = pesanDM(s.id);
  wadah.innerHTML = daftar.length ? daftar.map(function (m) {
    var dm = L.parseDM(m.text);
    var saya = m.sender === state.pengaturan.namaSaya;
    var nama = saya ? state.pengaturan.namaSaya : (m.sender || s.nama);
    return '<div class="baris-pesan' + (saya ? " saya" : "") + '">' +
      (saya ? "" : avatarHTML(s, true)) +
      '<div><div class="meta-pesan"><b>' + esc(nama) + '</b><span class="jam">' +
      jam(m.createdAt) + '</span></div><div class="gelembung">' + esc(dm.isi) + "</div></div></div>";
  }).join("") : '<div class="kartu"><p class="redup">Belum ada chat pribadi dengan ' + esc(s.nama) +
    ". Tulis pesan pertamamu di bawah — pesan ini tidak tampil di room Muse Talk.</p></div>";
  var kotak = $("agent-composer-teks");
  if (kotak) kotak.placeholder = "Tulis pesan pribadi ke " + s.nama + "…";
  if (dekatBawah) gulirThreadAgent(); else wadah.scrollTop = scrollLama;
}
function kirimDM() {
  var s = slotById(agentAktifId);
  var kotak = $("agent-composer-teks");
  var isi = kotak.value.trim();
  if (!s || !isi) return;
  kotak.value = "";
  var pesan = { id: uid(), sender: state.pengaturan.namaSaya, role: "Mastermind",
    kind: "pesan", text: L.bungkusDM(s.id, isi), createdAt: Date.now() };
  state.pesan.push(pesan);
  simpanSemua(); renderAgent(); gulirThreadAgent();
  if (!serverSiap()) {
    toast("Pesan pribadi tersimpan lokal, belum terkirim ke server. Atur server di Pengaturan agar " +
      s.nama + " bisa membacanya.");
    return;
  }
  kirimPesanServer(pesan.sender, pesan.role, pesan.kind, pesan.text).then(function (hasil) {
    if (hasil) toast("Pesan pribadi terkirim ke " + s.nama + ".");
  });
}
$("btn-agent-kirim").addEventListener("click", kirimDM);
$("agent-composer-teks").addEventListener("keydown", function (e) {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); kirimDM(); }
});

/* ---------- Token: dashboard monitoring (revisi 6, otomatis v1.6.1) ----------
   Angka resmi dibaca otomatis proses utama Electron dari dialog
   Settings > General usage tiap slot yang sudah login (tanpa isian
   manual). Hasil terakhir disimpan per slot agar dashboard tetap
   terisi setelah restart. Estimasi aktivitas pesan+quest hanya info
   sekunder berlabel jelas. */
function formatAngka(n) {
  return String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}
/* Ringkas Indonesia untuk kotak ringkasan: 1,03 M / 75 jt / 250 rb.
   Angka penuh tetap ditampilkan di kartu per agent. */
function formatRingkasToken(n) {
  n = Math.round(n || 0);
  var satuan = [[1e9, " M"], [1e6, " jt"], [1e3, " rb"]];
  for (var i = 0; i < satuan.length; i++) {
    if (Math.abs(n) >= satuan[i][0]) {
      var v = Math.round(n / satuan[i][0] * 100) / 100;
      return String(v).replace(".", ",") + satuan[i][1];
    }
  }
  return formatAngka(n);
}
var membacaToken = {}; // slotId -> true selama pembacaan berjalan/antre
var bacaTokenSemuaBerjalan = false;
function alasanTokenTeks(alasan) {
  return {
    "belum-login": "Belum login di slot ini",
    "usage-tidak-ditemukan": "usage tidak ditemukan di tampilan muse.ai (mungkin tampilannya berubah)",
    "timeout": "pembacaan melewati batas waktu",
    "gagal-muat": "halaman muse.ai gagal dimuat",
    "dibatalkan": "pembacaan dibatalkan"
  }[alasan] || "pembacaan gagal";
}
function terapkanHasilToken(hasil) {
  if (!hasil || !hasil.slotId) return;
  var s = slotById(hasil.slotId);
  if (!s) return;
  delete membacaToken[s.id];
  if (!hasil.ok && hasil.alasan === "dibatalkan") { renderToken(); return; }
  if (hasil.ok && hasil.usage) {
    s.usageToken = {
      persenTerpakai: hasil.usage.persenTerpakai,
      jenisLimit: hasil.usage.jenisLimit || null,
      reset: hasil.usage.reset || null,
      tambahan: hasil.usage.tambahan || null,
      plan: hasil.usage.plan || null,
      sumber: hasil.sumber || "",
      status: "terbaca",
      dibacaPada: hasil.dibacaPada || Date.now()
    };
    s.statusMasuk = true;
    catatSesiMasuk(s, "terpantau");
  } else {
    /* Gagal: data terbaca terakhir (bila ada) tetap ditampilkan dengan
       jamnya, statusnya jujur gagal — tidak ada angka baru karangan. */
    var lama = s.usageToken || {};
    s.usageToken = Object.assign({}, lama, {
      status: "gagal",
      alasan: hasil.alasan || "gagal-muat",
      percobaanPada: hasil.dibacaPada || Date.now()
    });
  }
  simpanSemua(); renderToken(); renderSlot(); renderAgent();
}
function bacaTokenSlot(s) {
  if (!s) return Promise.resolve(false);
  if (!window.museGalaxy || !window.museGalaxy.bacaUsage) return Promise.resolve(false);
  if (membacaToken[s.id]) return Promise.resolve(false);
  membacaToken[s.id] = true;
  renderToken();
  return window.museGalaxy.bacaUsage(s.id).then(function (hasil) {
    terapkanHasilToken(hasil);
    return !!(hasil && hasil.ok);
  }).catch(function () {
    terapkanHasilToken({ ok: false, slotId: s.id, alasan: "gagal-muat", dibacaPada: Date.now() });
    return false;
  });
}
/* Pindai SEMUA slot tanpa membuka jendela slot: proses utama membaca
   usage lewat jendela tersembunyi memakai sesi login tersimpan di
   partisi tiap slot, termasuk slot yang statusMasuk-nya belum
   ditandai. Usage yang terbaca membuktikan slot sudah login. */
function bacaTokenSemua() {
  if (!window.museGalaxy || !window.museGalaxy.bacaUsage) {
    toast("Pembacaan token otomatis hanya tersedia di aplikasi desktop Muse Galaxy.");
    return Promise.resolve(false);
  }
  if (bacaTokenSemuaBerjalan) return Promise.resolve(false);
  var daftar = state.slots.slice();
  if (!daftar.length) {
    toast("Belum ada slot agent.");
    return Promise.resolve(false);
  }
  bacaTokenSemuaBerjalan = true;
  renderToken();
  var rantai = Promise.resolve();
  daftar.forEach(function (s) {
    rantai = rantai.then(function () { return bacaTokenSlot(s); });
  });
  return rantai.then(function () {
    bacaTokenSemuaBerjalan = false;
    renderToken();
    return true;
  });
}
function statusTokenTeks(s) {
  if (membacaToken[s.id]) return "Membaca…";
  var u = s.usageToken;
  if (u && u.status === "terbaca" && u.dibacaPada) return "Terbaca " + jam(u.dibacaPada);
  if (u && u.status === "gagal") {
    if (u.alasan === "belum-login") {
      return "Belum login di slot ini" +
        (u.dibacaPada ? " (data terakhir terbaca " + jam(u.dibacaPada) + ")" : "");
    }
    return "Gagal: " + alasanTokenTeks(u.alasan) +
      (u.dibacaPada ? " (data terakhir terbaca " + jam(u.dibacaPada) + ")" : "");
  }
  return "Belum terbaca — dipindai otomatis dari sesi login tersimpan, tanpa membuka slot";
}
function blokTokenResmi(s) {
  var u = s.usageToken;
  var status = '<p class="redup token-status">' + esc(statusTokenTeks(s)) + "</p>";
  if (!u || (u.persenTerpakai == null && !u.tambahan)) {
    return '<div class="token-resmi"><p class="redup">' +
      (window.museGalaxy && window.museGalaxy.bacaUsage
        ? "Usage resmi Muse agent ini belum terbaca. Token dipindai otomatis dari blok Penggunaan sesi login tersimpan slot ini, tanpa membuka slot."
        : "Pembacaan token otomatis hanya tersedia di aplikasi desktop Muse Galaxy; di web biasa sesi tiap slot tidak bisa dibaca terpisah.") +
      "</p>" + status + "</div>";
  }
  var html = '<div class="token-resmi">';
  /* Jumlah angka token (v1.6.4): limit utama perkiraan dari jatah
     mingguan paket (persen Muse dibulatkan), token tambahan dari
     sisa yang dilaporkan Muse. Plan tak dikenal -> persen saja. */
  var angka = L.angkaTokenUsage(u);
  if (u.persenTerpakai != null) {
    var persen = Math.max(0, Math.min(100, u.persenTerpakai));
    var sisa = Math.round((100 - persen) * 10) / 10;
    /* Tampilkan blok Penggunaan apa adanya, mis.: "Paket gratis •
       75% digunakan (sisa 25%)", lalu angka perkiraannya, lalu
       "Batas mingguan diatur ulang pada 18 Des". */
    var labelPlan = u.plan
      ? (/^paket\b/i.test(u.plan) ? esc(u.plan) : "plan " + esc(u.plan)) + " • "
      : "";
    var periode = u.jenisLimit
      ? u.jenisLimit.replace(/^gratis\s+/i, "") : "";
    html += '<div class="token-bar"><div class="token-isi' +
      (persen >= 90 ? " kritis" : persen >= 70 ? " waspada" : "") +
      '" style="width:' + persen + '%"></div></div>' +
      '<p class="token-angka">' + labelPlan + "<b>" + persen +
      "% digunakan</b> (sisa " + sisa + "%)" +
      (!periode && u.jenisLimit ? " • limit " + esc(u.jenisLimit) : "") + "</p>";
    if (angka && angka.utama) {
      html += '<p class="token-angka-jumlah">±' + formatAngka(angka.utama.terpakai) +
        " terpakai • sisa ±" + formatAngka(angka.utama.sisa) +
        " dari ±" + formatAngka(angka.utama.total) +
        ' token/minggu <span class="redup">(perkiraan dari jatah paket)</span></p>';
    }
    html += (u.reset
      ? '<p class="redup">' + (periode
          ? "Batas " + esc(periode) + " diatur ulang pada " + esc(u.reset)
          : "Reset: " + esc(u.reset)) + "</p>"
      : (periode ? '<p class="redup">Batas ' + esc(periode) + "</p>" : ""));
  }
  if (u.tambahan) {
    var t = u.tambahan;
    var rincian = [];
    if (t.sisaTeks) rincian.push("sisa " + esc(t.sisaTeks) + " token");
    if (t.kedaluwarsa) rincian.push(esc(t.kedaluwarsa));
    html += '<p class="redup">Token tambahan ' +
      (t.persenTerpakai != null ? t.persenTerpakai + "% digunakan" : "terbaca") +
      (rincian.length ? " (" + rincian.join(", ") + ")" : "") + "</p>";
    if (angka && angka.tambahan) {
      var at = angka.tambahan;
      html += '<p class="token-angka-jumlah">' +
        (at.total != null
          ? (at.perkiraan ? "±" : "") + formatAngka(at.terpakai) +
            " terpakai • sisa " + formatAngka(at.sisa) +
            " dari " + (at.perkiraan ? "±" : "") + formatAngka(at.total) + " token"
          : "sisa " + formatAngka(at.sisa) + " token") + "</p>";
    }
  }
  return html + status + "</div>";
}
function renderToken() {
  var ringkasan = $("ringkasan-token"), daftar = $("daftar-token");
  if (!ringkasan || !daftar) return;
  var statusEl = $("token-status-server");
  if (statusEl) {
    statusEl.textContent = (window.museGalaxy && window.museGalaxy.bacaUsage
      ? "Token dipindai otomatis dari sesi login tersimpan tiap slot, tanpa membuka slot (saat app mulai, tiap ±30 menit, atau tombol Baca ulang token)."
      : "Pembacaan token otomatis hanya tersedia di aplikasi desktop Muse Galaxy.") +
      (serverSiap()
        ? " Server sinkron: terhubung" + (sinkron.terakhirBerhasil
            ? " • sinkron terakhir " + jamDetik(sinkron.terakhirBerhasil) : " • belum sinkron sesi ini") + "."
        : " Server sinkron: belum diatur (mode lokal).");
  }
  var btnBaca = $("btn-token-baca-ulang");
  if (btnBaca) {
    btnBaca.disabled = bacaTokenSemuaBerjalan;
    btnBaca.textContent = bacaTokenSemuaBerjalan ? "Membaca token…" : "↻ Baca ulang token";
  }
  var perAgent = state.slots.map(function (s) {
    return { slot: s, aktivitas: L.aktivitasToken(s, state.pesan, state.quests) };
  });
  var total = { hariIni: 0, tujuhHari: 0, total: 0 };
  var terbaca = 0, jumlahPersen = 0, persenTerhitung = 0;
  /* Total sisa token semua agent yang angkanya diketahui (limit
     utama sisa perkiraan + token tambahan sisa); agent yang plan/
     angkanya tidak diketahui tidak ikut dijumlah, tidak dikarang. */
  var totalSisaToken = 0, sisaTerhitung = 0;
  perAgent.forEach(function (x) {
    total.hariIni += x.aktivitas.hariIni.token;
    total.tujuhHari += x.aktivitas.tujuhHari.token;
    total.total += x.aktivitas.total.token;
    var u = x.slot.usageToken;
    if (u && u.dibacaPada && (u.persenTerpakai != null || u.tambahan)) terbaca++;
    if (u && u.persenTerpakai != null) { jumlahPersen += u.persenTerpakai; persenTerhitung++; }
    var angka = u ? L.angkaTokenUsage(u) : null;
    if (angka && (angka.utama || angka.tambahan)) {
      if (angka.utama) totalSisaToken += angka.utama.sisa;
      if (angka.tambahan) totalSisaToken += angka.tambahan.sisa;
      sisaTerhitung++;
    }
  });
  ringkasan.innerHTML = [
    [state.slots.length, "Total agent"],
    [terbaca + "/" + state.slots.length, "Token terbaca otomatis"],
    [persenTerhitung ? Math.round(jumlahPersen / persenTerhitung) + "%" : "—", "Rata-rata limit terpakai"],
    [sisaTerhitung ? "±" + formatRingkasToken(totalSisaToken) : "—",
      "Perkiraan total sisa token semua agent terbaca" +
      (sisaTerhitung ? " (" + formatAngka(totalSisaToken) + " token)" : "")],
    ["±" + formatAngka(total.hariIni), "Estimasi aktivitas hari ini"],
    ["±" + formatAngka(total.tujuhHari), "Estimasi aktivitas 7 hari"],
    ["±" + formatAngka(total.total), "Estimasi aktivitas total"]
  ].map(function (x, i) {
    return '<div class="kotak" style="animation-delay:' + (i * 70) + 'ms"><b>' + x[0] +
      "</b><span>" + x[1] + "</span></div>";
  }).join("");
  var maks = Math.max.apply(null, perAgent.map(function (x) {
    return x.aktivitas.total.token;
  }).concat([1]));
  daftar.innerHTML = perAgent.length ? perAgent.map(function (x, i) {
    var s = x.slot, a = x.aktivitas;
    return '<div class="kartu token-baris" style="animation-delay:' + (i * 60) + 'ms">' +
      '<div class="token-kepala">' + avatarHTML(s, true) +
      "<div><b>" + esc(s.nama) + (s.peran ? '<span class="badge-peran">' + esc(s.peran) + "</span>" : "") + "</b>" +
      '<div class="last-seen">' + esc(L.statusAgent(s, state.quests,
        L.lastSeenAgent(s, state.pesan, state.quests))) + "</div></div></div>" +
      blokTokenResmi(s) +
      '<div class="token-grafik"><div class="token-batang" style="width:' +
      Math.max(2, Math.round(a.total.token / maks * 100)) + '%"></div></div>' +
      '<p class="redup">Estimasi aktivitas (info sekunder, bukan kuota resmi) — hari ini ±' +
      formatAngka(a.hariIni.token) +
      " token (" + a.hariIni.pesan + " pesan, " + a.hariIni.quest + " quest) • 7 hari ±" +
      formatAngka(a.tujuhHari.token) + " • total ±" + formatAngka(a.total.token) +
      " token (" + a.total.pesan + " pesan, " + a.total.quest + " quest)</p></div>";
  }).join("") : '<div class="kartu"><p class="redup">Belum ada slot agent.</p></div>';
}

/* ---------- Monitor ---------- */
function renderMonitor() {
  var masuk = state.slots.filter(function (s) { return s.statusMasuk; }).length;
  var bekerja = state.slots.filter(function (s) { return s.bekerja; }).length;
  var questAktif = state.quests.filter(function (q) { return q.status === "Antre" || q.status === "Dikerjakan"; }).length;
  $("ringkasan-monitor").innerHTML = [
    [state.slots.length + " Akun", "Profil slot"], [masuk + "/" + state.slots.length, "Sudah masuk"],
    [bekerja, "Sedang bekerja"], [questAktif, "Quest aktif"], [state.quests.length, "Total quest"]
  ].map(function (x, i) {
    return '<div class="kotak" style="animation-delay:' + (i * 70) + 'ms"><b>' + x[0] + "</b><span>" + x[1] + "</span></div>";
  }).join("");
  var hari = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
  var hitung = [0, 0, 0, 0, 0, 0, 0], kini = new Date();
  state.quests.forEach(function (q) {
    var selisih = Math.floor((kini - new Date(q.dibuat)) / 86400000);
    if (selisih >= 0 && selisih < 7) hitung[6 - selisih]++;
  });
  var maks = Math.max.apply(null, hitung.concat([1]));
  $("grafik-aktivitas").innerHTML = hitung.map(function (v, i) {
    var d = new Date(kini); d.setDate(kini.getDate() - (6 - i));
    return '<div class="batang"><span>' + v + '</span><div class="isi" style="height:' +
      Math.round(v / maks * 92) + 'px"></div><span>' + hari[d.getDay()] + "</span></div>";
  }).join("");
  $("daftar-monitor").innerHTML = state.slots.map(function (s, i) {
    var q = state.quests.filter(function (x) { return x.slotId === s.id; });
    var selesai = q.filter(function (x) { return x.status === "Selesai"; }).length;
    return '<div class="kartu" style="animation-delay:' + (i * 60) + 'ms"><div class="atas" style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px">' +
      "<b>" + esc(s.nama) + (s.peran ? '<span class="badge-peran">' + esc(s.peran) + "</span>" : "") + "</b>" +
      '<span class="status-slot">' + statusSlotTeks(s) + "</span></div>" +
      '<p class="redup">Quest: ' + q.length + " • Selesai: " + selesai +
      " • Pemakaian token dibaca otomatis dan ditampilkan di menu Token.</p>" +
      '<div class="baris-tombol"><button class="btn" data-buka="' + esc(s.id) + '">Buka Slot</button></div></div>';
  }).join("") || '<div class="kartu"><p class="redup">Belum ada slot.</p></div>';
  $("daftar-monitor").querySelectorAll("[data-buka]").forEach(function (b) {
    b.addEventListener("click", function () { var s = slotById(b.dataset.buka); if (s) bukaSlot(s); });
  });
}

/* ---------- Pengaturan ---------- */
function terapkanPengaturan() {
  document.body.classList.toggle("tema-obsidian", state.pengaturan.tema === "obsidian");
  document.documentElement.lang = state.pengaturan.bahasa;
  var latar = $("latar"), wp = state.pengaturan.wallpaper;
  if (wp && wp.indexOf("fantasi:") === 0) {
    latar.style.backgroundImage = 'url("assets/wallpapers/wp-fantasi-' + wp.slice(8) + '.webp")';
  } else if (wp && wp.indexOf("data:") === 0) {
    latar.style.backgroundImage = 'url("' + wp + '")';
  } else latar.style.backgroundImage = "";
  [["seg-bahasa", state.pengaturan.bahasa], ["seg-tampilan", state.pengaturan.tampilan],
   ["seg-tema", state.pengaturan.tema],
   ["seg-autorefresh", state.pengaturan.autoRefresh ? "aktif" : "mati"],
   ["seg-interval", String(state.pengaturan.intervalRefresh)]].forEach(function (pasangan) {
    $(pasangan[0]).querySelectorAll("button").forEach(function (b) {
      b.classList.toggle("aktif", b.dataset.nilai === pasangan[1]);
    });
  });
  renderWallpaper();
}
function renderWallpaper() {
  $("grid-wallpaper").innerHTML = WALLPAPER.map(function (wp, i) {
    var terpilih = state.pengaturan.wallpaper === "fantasi:" + wp[0];
    return '<div class="wp-item' + (terpilih ? " terpilih" : "") + '" data-wp="' + wp[0] +
      '" style="animation-delay:' + (i * 60) + 'ms"><img src="assets/wallpapers/wp-fantasi-' + wp[0] +
      '.webp" alt="' + esc(wp[1]) + '" loading="lazy"><span>' + esc(wp[1]) + "</span></div>";
  }).join("");
  $("grid-wallpaper").querySelectorAll("[data-wp]").forEach(function (el) {
    el.addEventListener("click", function () {
      state.pengaturan.wallpaper = "fantasi:" + el.dataset.wp;
      simpanSemua(); terapkanPengaturan(); toast("Wallpaper diganti.");
    });
  });
}
[["seg-bahasa", "bahasa"], ["seg-tampilan", "tampilan"], ["seg-tema", "tema"]].forEach(function (pasangan) {
  $(pasangan[0]).querySelectorAll("button").forEach(function (b) {
    b.addEventListener("click", function () {
      state.pengaturan[pasangan[1]] = b.dataset.nilai;
      simpanSemua(); terapkanPengaturan(); renderSemua();
    });
  });
});
$("seg-autorefresh").querySelectorAll("button").forEach(function (b) {
  b.addEventListener("click", function () {
    state.pengaturan.autoRefresh = b.dataset.nilai === "aktif";
    simpanSemua(); terapkanPengaturan();
    if (state.pengaturan.autoRefresh) {
      toast("Auto-refresh aktif tiap " + state.pengaturan.intervalRefresh + " detik.");
      sinkron.terakhirMulai = 0; sinkronSegera();
    } else {
      clearTimeout(sinkron.timer); sinkron.timer = null;
      if (serverSiap() && sinkron.terakhirBerhasil) statusTerhubungUI();
      toast("Auto-refresh dimatikan. Gunakan tombol Sinkron manual.");
    }
  });
});
$("seg-interval").querySelectorAll("button").forEach(function (b) {
  b.addEventListener("click", function () {
    state.pengaturan.intervalRefresh = parseInt(b.dataset.nilai, 10) || 10;
    simpanSemua(); terapkanPengaturan();
    if (serverSiap() && sinkron.terakhirBerhasil) statusTerhubungUI();
    jadwalkanAutoRefresh();
    toast("Interval auto-refresh: " + state.pengaturan.intervalRefresh + " detik.");
  });
});
$("btn-wallpaper-gradien").addEventListener("click", function () {
  state.pengaturan.wallpaper = "gradien"; simpanSemua(); terapkanPengaturan();
});
$("input-wallpaper").addEventListener("change", function (e) {
  var file = e.target.files[0]; if (!file) return;
  var pembaca = new FileReader();
  pembaca.onload = function () {
    state.pengaturan.wallpaper = pembaca.result;
    try { simpanSemua(); } catch (err) { toast("Gambar terlalu besar untuk disimpan lokal."); }
    terapkanPengaturan();
  };
  pembaca.readAsDataURL(file);
});
$("btn-server-simpan").addEventListener("click", function () {
  state.server.url = $("input-url-server").value.trim().replace(/\/+$/, "");
  state.server.token = $("input-token-server").value.trim();
  simpanSemua();
  if (!serverSiap()) { $("hasil-server").textContent = "Isi URL dan token dulu."; return; }
  $("hasil-server").textContent = "Menghubungi server…";
  api("GET", "/health").then(function () { return api("GET", "/api/accounts"); })
    .then(function () {
      $("hasil-server").textContent = "Terhubung ✓ token valid.";
      sinkron.gagalBerturut = 0;
      muatDariServer();
    }).catch(function (e) {
      $("hasil-server").textContent = "Gagal: " + e.message + " (server hidup tapi token ditolak bila HTTP 401).";
      statusServerUI(false, "Server gagal: " + e.message);
    });
});
$("btn-server-putus").addEventListener("click", function () {
  clearTimeout(sinkron.timer); sinkron.timer = null;
  sinkron.gagalBerturut = 0; sinkron.terakhirBerhasil = 0;
  state.server = { url: "", token: "" };
  $("input-url-server").value = ""; $("input-token-server").value = "";
  simpanSemua(); statusServerUI(false, "Server belum diatur");
  $("hasil-server").textContent = "Kembali ke mode lokal.";
});

/* ---------- Katalog Repositories + Skills (v1.7.0, auto-update v1.7.1, katalog besar v1.7.2) ----------
   Menu katalog bersama: repositories/tool dan skills yang sudah
   terinstall di Omega beserta source-nya, halaman per halaman,
   agar agent lain bisa diperintahkan membuka menu ini lalu
   menginstall yang dibutuhkan.
   Dua lapisan data (v1.7.1):
   1. Katalog Omega — dari server sinkron (GET /api/katalog, dikirim
      penjaga inventaris Omega tiap ada repo/skill baru) atau, bila
      server belum punya katalog, katalog bundel katalog.js
      (window.MuseKatalog). Lapisan ini diganti utuh tiap update.
   2. Entri manual Joe — tambah/edit/hapus dari UI, tersimpan lokal
      dan SELALU menang atas katalog Omega; penghapusan entri Omega
      dicatat sebagai tombstone agar tidak muncul lagi tiap update. */
var KATALOG_PILIHAN_PER_HALAMAN = [6, 12, 24];
var katalogPerHalaman = (function () {
  var v = parseInt(muat("katalog-per-halaman", 6), 10);
  return KATALOG_PILIHAN_PER_HALAMAN.indexOf(v) >= 0 ? v : 6;
})();
function katalogAngka(n) { return Number(n || 0).toLocaleString("id-ID"); }
var KATALOG_JENIS = {
  repositories: { label: "Repositories", tunggal: "repository" },
  skills: { label: "Skills", tunggal: "skill" }
};
var katalogState = {
  repositories: { cari: "", kategori: "", halaman: 1 },
  skills: { cari: "", kategori: "", halaman: 1 }
};
function katalogSalin(data) { return JSON.parse(JSON.stringify(data || [])); }
function katalogBersihkanEntri(e) {
  if (!e || typeof e !== "object") return null;
  function teks(k) { return typeof e[k] === "string" ? e[k].slice(0, 4000) : ""; }
  var nama = teks("nama").trim();
  var source = teks("source").trim();
  if (!nama || !source) return null;
  return {
    id: teks("id").trim() || uid(),
    nama: nama,
    judul: teks("judul").trim() || nama,
    kategori: teks("kategori").trim() || "Umum",
    deskripsi: teks("deskripsi").trim(),
    source: source,
    lokasi: teks("lokasi").trim(),
    status: teks("status").trim() || "Terinstall di Omega",
    versi: teks("versi").trim(),
    perintah: teks("perintah").trim()
  };
}
function katalogBersihkanDaftar(daftar) {
  if (!Array.isArray(daftar)) return null;
  var hasil = [], idDipakai = {};
  daftar.forEach(function (e) {
    var bersih = katalogBersihkanEntri(e);
    if (!bersih) return;
    if (idDipakai[bersih.id]) bersih.id = uid();
    idDipakai[bersih.id] = true;
    hasil.push(bersih);
  });
  return hasil;
}
function katalogBawaan(jenis) {
  var bawaan = (window.MuseKatalog && window.MuseKatalog[jenis]) || [];
  return katalogBersihkanDaftar(katalogSalin(bawaan)) || [];
}
/* Hash sederhana isi katalog untuk mendeteksi perubahan dari server. */
function katalogHash(teks) {
  var h = 5381;
  for (var i = 0; i < teks.length; i++) h = ((h << 5) + h + teks.charCodeAt(i)) >>> 0;
  return h.toString(36) + "-" + teks.length;
}
function katalogBersihkanPaket(k, sumber) {
  if (!k || typeof k !== "object") return null;
  var repositories = katalogBersihkanDaftar(k.repositories);
  var skills = katalogBersihkanDaftar(k.skills);
  if (!repositories || !skills) return null;
  return {
    dibuatPada: typeof k.dibuatPada === "string" ? k.dibuatPada.slice(0, 64) : "",
    catatan: typeof k.catatan === "string" ? k.catatan.slice(0, 1000) : "",
    repositories: repositories, skills: skills, sumber: sumber
  };
}
function katalogBundel() {
  return katalogBersihkanPaket(window.MuseKatalog, "bawaan") ||
    { dibuatPada: "", catatan: "", repositories: [], skills: [], sumber: "bawaan" };
}
/* Katalog Omega aktif: update server terakhir yang tersimpan lokal
   menang atas bundel, agar update tidak hilang saat app dibuka lagi
   sebelum sinkron berikutnya. */
var katalogOmega = katalogBersihkanPaket(muat("katalog-omega", null), "server") ||
  katalogBundel();
function katalogManualKosong() { return { tambah: [], ubah: {}, hapus: [] }; }
function katalogManualBersihkan(m) {
  var hasil = katalogManualKosong();
  if (!m || typeof m !== "object") return hasil;
  hasil.tambah = katalogBersihkanDaftar(m.tambah) || [];
  if (m.ubah && typeof m.ubah === "object") {
    Object.keys(m.ubah).forEach(function (id) {
      var e = katalogBersihkanEntri(m.ubah[id]);
      if (e) { e.id = id; hasil.ubah[id] = e; }
    });
  }
  if (Array.isArray(m.hapus)) {
    hasil.hapus = m.hapus.filter(function (id) { return typeof id === "string"; })
      .slice(0, 1000);
  }
  return hasil;
}
/* Migrasi v1.7.0: katalog lokal lama (satu daftar campuran) diurai
   jadi lapisan manual dengan membandingkannya ke katalog bundel —
   entri baru = tambah, entri berubah = ubah, entri bundel yang
   hilang = tombstone hapus. Sesudah migrasi kunci lama dibuang. */
function katalogManualMuat(jenis) {
  var manual = muat("katalog-manual-" + jenis, null);
  if (manual) return katalogManualBersihkan(manual);
  var lama = katalogBersihkanDaftar(muat("katalog-" + jenis, null));
  var hasil = katalogManualKosong();
  if (lama) {
    var bundel = {};
    katalogBawaan(jenis).forEach(function (e) { bundel[e.id] = e; });
    var idLama = {};
    lama.forEach(function (e) {
      idLama[e.id] = true;
      if (!bundel[e.id]) hasil.tambah.push(e);
      else if (JSON.stringify(bundel[e.id]) !== JSON.stringify(e)) hasil.ubah[e.id] = e;
    });
    Object.keys(bundel).forEach(function (id) {
      if (!idLama[id]) hasil.hapus.push(id);
    });
    simpan("katalog-manual-" + jenis, hasil);
    try { localStorage.removeItem("museGalaxy.katalog-" + jenis); } catch (e) {}
  }
  return hasil;
}
var katalogManual = {
  repositories: katalogManualMuat("repositories"),
  skills: katalogManualMuat("skills")
};
function simpanKatalogManual(jenis) {
  simpan("katalog-manual-" + jenis, katalogManual[jenis]);
}
/* Gabungan tampil: entri manual Joe di depan, lalu katalog Omega
   yang tidak ditombstone, dengan edit manual menggantikan aslinya. */
function katalogGabung(jenis) {
  var manual = katalogManual[jenis];
  var hapus = {};
  manual.hapus.forEach(function (id) { hapus[id] = true; });
  var dariOmega = (katalogOmega[jenis] || []).filter(function (e) {
    return !hapus[e.id];
  }).map(function (e) { return manual.ubah[e.id] || e; });
  return manual.tambah.concat(dariOmega);
}
var katalogData = {
  repositories: katalogGabung("repositories"),
  skills: katalogGabung("skills")
};
function katalogSegarkanData() {
  katalogData.repositories = katalogGabung("repositories");
  katalogData.skills = katalogGabung("skills");
}
var katalogSimpanGagal = false;
function katalogStatusTeks() {
  var nRepo = katalogOmega.repositories.length;
  var nSkill = katalogOmega.skills.length;
  var nReferensi = katalogOmega.skills.filter(function (e) {
    return /referensi/i.test(e.status || "");
  }).length;
  var rincian = nReferensi
    ? " (" + katalogAngka(nSkill - nReferensi) + " terinstall + " +
      katalogAngka(nReferensi) + " katalog referensi)"
    : "";
  var catatanSimpan = katalogSimpanGagal
    ? " Katalog terlalu besar untuk disimpan lokal di perangkat ini; " +
      "dipakai selama sesi ini dan diambil lagi dari server saat aplikasi dibuka."
    : "";
  if (katalogOmega.sumber === "server") {
    var t = Date.parse(katalogOmega.dibuatPada);
    var kapan = isNaN(t) ? katalogOmega.dibuatPada
      : new Date(t).toLocaleDateString("id-ID",
          { day: "numeric", month: "short", year: "numeric" }) +
        " " + jam(t);
    return "Katalog Omega diperbarui " + kapan + " • " + katalogAngka(nRepo) +
      " repositories • " + katalogAngka(nSkill) + " skills" + rincian +
      " (auto-update dari server; entri manualmu tetap aman)." + catatanSimpan;
  }
  return "Katalog bawaan (belum ada update dari server) • " + katalogAngka(nRepo) +
    " repositories • " + katalogAngka(nSkill) + " skills" + rincian + "." +
    catatanSimpan;
}
/* Ambil katalog terbaru dari server sinkron. Ikut siklus sinkron
   yang ada (dipanggil sesudah muatDariServer berhasil) dan saat menu
   katalog dibuka; paling sering tiap ±60 detik (menu dibuka: jeda
   minimum 15 detik). Server lama/gagal/404 = diam, katalog bundel
   atau update terakhir tetap dipakai. */
var katalogCek = { terakhir: 0, berjalan: false };
function cekKatalogServer(paksa) {
  if (!serverSiap() || katalogCek.berjalan) return Promise.resolve(false);
  var jedaMin = paksa ? 15000 : 60000;
  if (Date.now() - katalogCek.terakhir < jedaMin) return Promise.resolve(false);
  katalogCek.berjalan = true;
  katalogCek.terakhir = Date.now();
  return api("GET", "/api/katalog").then(function (j) {
    katalogCek.berjalan = false;
    var baru = katalogBersihkanPaket(j && j.katalog, "server");
    if (!baru) return false;
    var hashBaru = katalogHash(JSON.stringify(
      [baru.dibuatPada, baru.repositories, baru.skills]));
    var hashLama = katalogHash(JSON.stringify(
      [katalogOmega.dibuatPada, katalogOmega.repositories, katalogOmega.skills]));
    if (hashBaru === hashLama && katalogOmega.sumber === "server") return false;
    /* Jangan mundur ke katalog server yang lebih tua dari update
       server yang sudah terpasang. */
    var tBaru = Date.parse(baru.dibuatPada), tLama = Date.parse(katalogOmega.dibuatPada);
    if (katalogOmega.sumber === "server" && !isNaN(tBaru) && !isNaN(tLama) &&
        tBaru < tLama) return false;
    katalogOmega = baru;
    katalogSimpanGagal = !simpan("katalog-omega", katalogOmega);
    if (katalogSimpanGagal) {
      try { localStorage.removeItem("museGalaxy.katalog-omega"); } catch (e) {}
      katalogSimpanGagal = !simpan("katalog-omega", katalogOmega);
    }
    katalogSegarkanData();
    ["repositories", "skills"].forEach(function (jenis) {
      var wadah = $("katalog-" + jenis);
      if (!wadah || !wadah.querySelector(".katalog-hasil")) return;
      var fokusCari = document.activeElement &&
        wadah.contains(document.activeElement) &&
        document.activeElement.type === "search";
      if (fokusCari) {
        /* Jangan rebut fokus ketikan pencarian; hasil + status saja. */
        var st = wadah.querySelector(".katalog-status");
        if (st) st.textContent = katalogStatusTeks();
        renderKatalogHasil(jenis);
      } else renderKatalog(jenis);
    });
    return true;
  }).catch(function () {
    katalogCek.berjalan = false;
    return false;
  });
}
function katalogPerintah(jenis, e) {
  if (e.perintah) return e.perintah;
  return "Tolong install " + KATALOG_JENIS[jenis].tunggal + " " + e.nama +
    " dari source " + e.source + ". Laporkan bila sudah terinstall/terbaca.";
}
function katalogTersaring(jenis) {
  var st = katalogState[jenis];
  var cari = st.cari.trim().toLowerCase();
  return katalogData[jenis].filter(function (e) {
    if (st.kategori && e.kategori !== st.kategori) return false;
    if (!cari) return true;
    /* Pencarian nama/judul/source/lokasi saja; kategori punya filter
       sendiri, dan deskripsi tidak ikut agar cari "shopping" menemukan
       skill shopping-nya, bukan semua yang menyebut shopping. */
    return (e.nama + " " + e.judul + " " + e.source + " " + e.lokasi)
      .toLowerCase().indexOf(cari) >= 0;
  });
}
function salinTeks(teks, pesanSukses) {
  function selesai() { toast(pesanSukses); }
  function cadangan() {
    var ta = document.createElement("textarea");
    ta.value = teks;
    ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus(); ta.select();
    var ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    if (ok) selesai();
    else toast("Gagal menyalin otomatis — salin manual dari kartu katalog.");
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(teks).then(selesai, cadangan);
  } else cadangan();
}
function katalogSourceHTML(e) {
  if (/^https?:\/\//i.test(e.source)) {
    return '<a class="katalog-source" href="' + esc(e.source) +
      '" target="_blank" rel="noopener noreferrer">' + esc(e.source) + "</a>";
  }
  return '<code class="katalog-source">' + esc(e.source) + "</code>";
}
function katalogKartuHTML(jenis, e, i) {
  var meta = [];
  if (e.status) {
    var referensi = /referensi/i.test(e.status);
    meta.push("<b>Status:</b> " + (referensi
      ? '<span class="katalog-status-referensi">' + esc(e.status) + "</span>"
      : esc(e.status)));
  }
  if (e.versi) meta.push("<b>Versi:</b> " + esc(e.versi));
  if (e.lokasi) meta.push("<b>Lokasi:</b> " + esc(e.lokasi));
  return '<article class="kartu katalog-kartu" style="animation-delay:' + (i * 60) + 'ms">' +
    '<div class="katalog-atas"><h3>' + esc(e.judul) + '</h3>' +
    '<span class="chip katalog-chip">' + esc(e.kategori) + "</span></div>" +
    (e.judul !== e.nama ? '<p class="katalog-nama"><code>' + esc(e.nama) + "</code></p>" : "") +
    (e.deskripsi ? '<p class="redup katalog-deskripsi">' + esc(e.deskripsi) + "</p>" : "") +
    '<p class="katalog-baris"><b>Source:</b> ' + katalogSourceHTML(e) + "</p>" +
    (meta.length ? '<p class="katalog-baris redup">' + meta.join("<br>") + "</p>" : "") +
    '<div class="baris-tombol katalog-aksi">' +
    '<button class="btn utama" data-katalog-aksi="perintah" data-id="' + esc(e.id) + '">Salin perintah untuk agent</button>' +
    '<button class="btn" data-katalog-aksi="source" data-id="' + esc(e.id) + '">Salin source</button>' +
    '<button class="btn" data-katalog-aksi="edit" data-id="' + esc(e.id) + '">Edit</button>' +
    '<button class="btn bahaya" data-katalog-aksi="hapus" data-id="' + esc(e.id) + '">Hapus</button>' +
    "</div></article>";
}
function renderKatalogHasil(jenis) {
  var wadah = $("katalog-" + jenis);
  if (!wadah) return;
  var hasilEl = wadah.querySelector(".katalog-hasil");
  if (!hasilEl) return;
  var st = katalogState[jenis];
  var tersaring = katalogTersaring(jenis);
  var perHalaman = katalogPerHalaman;
  var totalHalaman = Math.max(1, Math.ceil(tersaring.length / perHalaman));
  if (st.halaman > totalHalaman) st.halaman = totalHalaman;
  if (st.halaman < 1) st.halaman = 1;
  var awal = (st.halaman - 1) * perHalaman;
  var halamanIni = tersaring.slice(awal, awal + perHalaman);
  /* Nomor halaman berjendela (awal, sekitar halaman aktif, akhir) agar
     katalog ribuan entri tidak membuat ratusan tombol. */
  var nomor = "";
  var tampil = {};
  [1, 2, st.halaman - 2, st.halaman - 1, st.halaman, st.halaman + 1,
   st.halaman + 2, totalHalaman - 1, totalHalaman].forEach(function (h) {
    if (h >= 1 && h <= totalHalaman) tampil[h] = true;
  });
  var sebelumnya = 0;
  Object.keys(tampil).map(Number).sort(function (a, b) { return a - b; })
    .forEach(function (h) {
      if (sebelumnya && h > sebelumnya + 1) {
        nomor += '<span class="redup katalog-ellipsis">…</span>';
      }
      nomor += '<button class="btn katalog-nomor' + (h === st.halaman ? " utama" : "") +
        '" data-katalog-halaman="' + h + '">' + katalogAngka(h) + "</button>";
      sebelumnya = h;
    });
  hasilEl.innerHTML =
    (halamanIni.length
      ? '<div class="katalog-grid">' + halamanIni.map(function (e, i) {
          return katalogKartuHTML(jenis, e, i);
        }).join("") + "</div>"
      : '<div class="kartu catatan"><p>Tidak ada ' + KATALOG_JENIS[jenis].label.toLowerCase() +
        " yang cocok dengan pencarian/filter ini.</p></div>") +
    '<nav class="katalog-paginasi" aria-label="Paginasi ' + KATALOG_JENIS[jenis].label + '">' +
    '<button class="btn" data-katalog-halaman="sebelumnya"' +
    (st.halaman <= 1 ? " disabled" : "") + ">‹ Sebelumnya</button>" +
    '<span class="katalog-nomor-baris">' + nomor + "</span>" +
    '<button class="btn" data-katalog-halaman="berikutnya"' +
    (st.halaman >= totalHalaman ? " disabled" : "") + ">Berikutnya ›</button>" +
    '<span class="redup katalog-keterangan">Halaman ' + katalogAngka(st.halaman) +
    " dari " + katalogAngka(totalHalaman) +
    " • " + katalogAngka(tersaring.length) + " item" +
    (tersaring.length !== katalogData[jenis].length
      ? " (dari " + katalogAngka(katalogData[jenis].length) + " total)" : "") +
    "</span></nav>";
  hasilEl.querySelectorAll("[data-katalog-halaman]").forEach(function (b) {
    b.addEventListener("click", function () {
      var tujuan = b.dataset.katalogHalaman;
      if (tujuan === "sebelumnya") st.halaman--;
      else if (tujuan === "berikutnya") st.halaman++;
      else st.halaman = parseInt(tujuan, 10) || 1;
      renderKatalogHasil(jenis);
    });
  });
  hasilEl.querySelectorAll("[data-katalog-aksi]").forEach(function (b) {
    b.addEventListener("click", function () {
      var e = katalogData[jenis].find(function (x) { return x.id === b.dataset.id; });
      if (!e) return;
      var aksi = b.dataset.katalogAksi;
      if (aksi === "source") salinTeks(e.source, "Source " + e.nama + " tersalin.");
      else if (aksi === "perintah") {
        salinTeks(katalogPerintah(jenis, e),
          "Perintah install " + e.nama + " tersalin — tempel ke DM/quest agent lain.");
      } else if (aksi === "edit") dialogKatalog(jenis, e);
      else if (aksi === "hapus") dialogHapusKatalog(jenis, e);
    });
  });
}
function renderKatalog(jenis) {
  var wadah = $("katalog-" + jenis);
  if (!wadah) return;
  var st = katalogState[jenis];
  var kategori = [];
  katalogData[jenis].forEach(function (e) {
    if (kategori.indexOf(e.kategori) < 0) kategori.push(e.kategori);
  });
  kategori.sort();
  if (st.kategori && kategori.indexOf(st.kategori) < 0) st.kategori = "";
  wadah.innerHTML =
    '<div class="katalog-kontrol kartu">' +
    '<label class="katalog-cari">Cari<input type="search" placeholder="Nama atau source…" value="' +
    esc(st.cari) + '"></label>' +
    '<label>Kategori<select class="katalog-filter"><option value="">Semua kategori</option>' +
    kategori.map(function (k) {
      return '<option value="' + esc(k) + '"' + (k === st.kategori ? " selected" : "") +
        ">" + esc(k) + "</option>";
    }).join("") + "</select></label>" +
    '<label>Kartu per halaman<select class="katalog-per-halaman">' +
    KATALOG_PILIHAN_PER_HALAMAN.map(function (n) {
      return '<option value="' + n + '"' + (n === katalogPerHalaman ? " selected" : "") +
        ">" + n + "</option>";
    }).join("") + "</select></label>" +
    '<div class="baris-tombol katalog-tombol">' +
    '<button class="btn utama katalog-tambah">+ Tambah ' + KATALOG_JENIS[jenis].tunggal + "</button>" +
    '<button class="btn katalog-ekspor">Ekspor JSON</button>' +
    '<label class="btn file-label">Impor JSON<input type="file" accept=".json,application/json" class="tersembunyi katalog-impor"></label>' +
    '<button class="btn katalog-reset">Reset ke katalog Omega</button>' +
    "</div>" +
    '<p class="redup katalog-status">' + esc(katalogStatusTeks()) + "</p></div>" +
    '<div class="katalog-hasil"></div>';
  var inputCari = wadah.querySelector(".katalog-cari input");
  inputCari.addEventListener("input", function () {
    st.cari = inputCari.value; st.halaman = 1; renderKatalogHasil(jenis);
  });
  var filter = wadah.querySelector(".katalog-filter");
  filter.addEventListener("change", function () {
    st.kategori = filter.value; st.halaman = 1; renderKatalogHasil(jenis);
  });
  var pilihPerHalaman = wadah.querySelector(".katalog-per-halaman");
  pilihPerHalaman.addEventListener("change", function () {
    var n = parseInt(pilihPerHalaman.value, 10);
    if (KATALOG_PILIHAN_PER_HALAMAN.indexOf(n) < 0) return;
    katalogPerHalaman = n;
    simpan("katalog-per-halaman", n);
    katalogState.repositories.halaman = 1;
    katalogState.skills.halaman = 1;
    renderKatalogHasil(jenis);
  });
  wadah.querySelector(".katalog-tambah").addEventListener("click", function () {
    dialogKatalog(jenis, null);
  });
  wadah.querySelector(".katalog-reset").addEventListener("click", function () {
    dialogResetKatalog(jenis);
  });
  wadah.querySelector(".katalog-ekspor").addEventListener("click", function () {
    eksporKatalog(jenis);
  });
  wadah.querySelector(".katalog-impor").addEventListener("change", function (ev) {
    imporKatalog(jenis, ev.target.files[0]);
    ev.target.value = "";
  });
  renderKatalogHasil(jenis);
}
function dialogKatalog(jenis, entri) {
  var e = entri || { nama: "", judul: "", kategori: "", deskripsi: "", source: "",
    lokasi: "", status: "Terinstall di Omega", versi: "", perintah: "" };
  function kolom(id, label, nilai, area) {
    return "<label>" + label + (area
      ? '<textarea id="' + id + '" rows="3">' + esc(nilai) + "</textarea>"
      : '<input id="' + id + '" value="' + esc(nilai) + '">') + "</label>";
  }
  bukaModal("<h3>" + (entri ? "Edit" : "Tambah") + " " + KATALOG_JENIS[jenis].tunggal + "</h3>" +
    kolom("kat-nama", "Nama (wajib)", e.nama) +
    kolom("kat-judul", "Judul tampil", e.judul) +
    kolom("kat-kategori", "Kategori", e.kategori) +
    kolom("kat-deskripsi", "Deskripsi singkat", e.deskripsi, true) +
    kolom("kat-source", "Source — URL http/https atau path (wajib)", e.source) +
    kolom("kat-lokasi", "Lokasi terinstall", e.lokasi) +
    kolom("kat-status", "Status", e.status) +
    kolom("kat-versi", "Versi/commit", e.versi) +
    kolom("kat-perintah", "Perintah install untuk agent lain", e.perintah, true) +
    '<p class="redup">Jangan pernah menulis token/kata sandi di katalog ini.</p>' +
    '<div class="baris-tombol"><button class="btn utama" id="kat-simpan">Simpan</button>' +
    '<button class="btn" id="kat-batal">Batal</button></div>');
  $("kat-batal").addEventListener("click", tutupModal);
  $("kat-simpan").addEventListener("click", function () {
    var bersih = katalogBersihkanEntri({
      id: entri ? entri.id : uid(),
      nama: $("kat-nama").value, judul: $("kat-judul").value,
      kategori: $("kat-kategori").value, deskripsi: $("kat-deskripsi").value,
      source: $("kat-source").value, lokasi: $("kat-lokasi").value,
      status: $("kat-status").value, versi: $("kat-versi").value,
      perintah: $("kat-perintah").value
    });
    if (!bersih) { toast("Nama dan source wajib diisi."); return; }
    var manual = katalogManual[jenis];
    if (!entri) manual.tambah.unshift(bersih);
    else if (manual.tambah.some(function (x) { return x.id === entri.id; })) {
      manual.tambah = manual.tambah.map(function (x) {
        return x.id === entri.id ? bersih : x;
      });
    } else {
      /* Edit entri katalog Omega = lapisan ubah manual; auto-update
         berikutnya tidak menimpa edit Joe ini. */
      manual.ubah[entri.id] = bersih;
      manual.hapus = manual.hapus.filter(function (id) { return id !== entri.id; });
    }
    simpanKatalogManual(jenis);
    katalogSegarkanData();
    tutupModal();
    renderKatalog(jenis);
    toast(KATALOG_JENIS[jenis].label + ": " + bersih.nama + " tersimpan lokal.");
  });
}
function dialogHapusKatalog(jenis, e) {
  bukaModal("<h3>Hapus dari katalog?</h3><p class=\"redup\">Entri <b>" + esc(e.nama) +
    "</b> dihapus dari katalog perangkat ini dan tidak akan muncul lagi saat katalog Omega ter-update otomatis. Bisa dikembalikan lewat tombol reset.</p>" +
    '<div class="baris-tombol"><button class="btn bahaya" id="kat-hapus-ya">Hapus</button>' +
    '<button class="btn" id="kat-hapus-batal">Batal</button></div>');
  $("kat-hapus-batal").addEventListener("click", tutupModal);
  $("kat-hapus-ya").addEventListener("click", function () {
    var manual = katalogManual[jenis];
    manual.tambah = manual.tambah.filter(function (x) { return x.id !== e.id; });
    delete manual.ubah[e.id];
    /* Tombstone: entri katalog Omega yang dihapus Joe tetap hilang
       walau katalog server ter-update. */
    if ((katalogOmega[jenis] || []).some(function (x) { return x.id === e.id; }) &&
        manual.hapus.indexOf(e.id) < 0) manual.hapus.push(e.id);
    simpanKatalogManual(jenis);
    katalogSegarkanData();
    tutupModal();
    renderKatalog(jenis);
    toast(e.nama + " dihapus dari katalog lokal.");
  });
}
function dialogResetKatalog(jenis) {
  bukaModal("<h3>Reset katalog " + KATALOG_JENIS[jenis].label + "?</h3>" +
    '<p class="redup">Entri manualmu di menu ini (tambahan/edit/hapus) dibersihkan, ' +
    "katalog kembali persis katalog Omega terkini (" +
    (katalogOmega[jenis] || []).length + " item).</p>" +
    '<div class="baris-tombol"><button class="btn utama" id="kat-reset-ya">Reset</button>' +
    '<button class="btn" id="kat-reset-batal">Batal</button></div>');
  $("kat-reset-batal").addEventListener("click", tutupModal);
  $("kat-reset-ya").addEventListener("click", function () {
    katalogManual[jenis] = katalogManualKosong();
    katalogState[jenis] = { cari: "", kategori: "", halaman: 1 };
    simpanKatalogManual(jenis);
    katalogSegarkanData();
    tutupModal();
    renderKatalog(jenis);
    toast("Katalog " + KATALOG_JENIS[jenis].label + " kembali ke katalog Omega.");
  });
}
function eksporKatalog(jenis) {
  var blob = new Blob([JSON.stringify(katalogData[jenis], null, 2)],
    { type: "application/json" });
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "muse-galaxy-katalog-" + jenis + ".json";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  toast("Katalog " + KATALOG_JENIS[jenis].label + " diekspor sebagai JSON.");
}
function imporKatalog(jenis, file) {
  if (!file) return;
  var pembaca = new FileReader();
  pembaca.onload = function () {
    var daftar = null;
    try { daftar = katalogBersihkanDaftar(JSON.parse(String(pembaca.result))); }
    catch (e) { daftar = null; }
    if (!daftar || !daftar.length) {
      toast("File impor tidak valid — harus JSON array entri katalog berisi nama + source.");
      return;
    }
    /* Hasil impor jadi lapisan manual penuh: semua entri Omega
       ditombstone agar tampilan persis file impor dan tidak berubah
       oleh auto-update berikutnya (reset untuk kembali). */
    katalogManual[jenis] = {
      tambah: daftar, ubah: {},
      hapus: (katalogOmega[jenis] || []).map(function (x) { return x.id; })
    };
    katalogState[jenis] = { cari: "", kategori: "", halaman: 1 };
    simpanKatalogManual(jenis);
    katalogSegarkanData();
    renderKatalog(jenis);
    toast("Katalog " + KATALOG_JENIS[jenis].label + " diimpor: " + daftar.length + " item.");
  };
  pembaca.readAsText(file);
}

/* ---------- Modal ---------- */
function bukaModal(html) {
  $("modal-isi").innerHTML = html;
  $("modal").classList.remove("tersembunyi");
}
function tutupModal() { $("modal").classList.add("tersembunyi"); }
$("modal").addEventListener("click", function (e) { if (e.target === $("modal")) tutupModal(); });

/* ---------- Tombol utama + mulai ---------- */
$("btn-slot-baru").addEventListener("click", function () { dialogSlot(null); });
$("btn-broadcast").addEventListener("click", dialogBroadcast);
$("btn-talk").addEventListener("click", function () { pindahTab("talk"); });
$("btn-quest-baru").addEventListener("click", function () { dialogQuest(null); });
$("btn-quest-sync").addEventListener("click", function () { muatDariServer(); });
$("btn-quest-hapus-semua").addEventListener("click", dialogHapusSemuaQuest);
$("btn-monitor-sync").addEventListener("click", function () { muatDariServer(); });
$("btn-agent-sync").addEventListener("click", function () { muatDariServer(); });
$("btn-token-sync").addEventListener("click", function () { muatDariServer(); });
$("btn-token-baca-ulang").addEventListener("click", function () { bacaTokenSemua(); });
/* Durasi sesi login berdetak tiap menit: hanya teks sesi yang
   diperbarui, composer dan scroll tidak disentuh. */
setInterval(function () {
  document.querySelectorAll("[data-sesi-slot]").forEach(function (el) {
    var s = slotById(el.dataset.sesiSlot);
    if (s) el.textContent = L.teksSesi(s);
  });
  if (tabAktif === "agent") renderAgent();
}, 60000);
$("filter-agent").addEventListener("change", renderQuest);
$("filter-status").addEventListener("change", renderQuest);

function renderSemua() {
  renderSlot(); renderQuest(); renderRoom(); renderMonitor(); renderAgent(); renderToken();
  renderKatalog("repositories"); renderKatalog("skills"); dataOffice();
}
/* Avatar slot dari proses utama Electron: gambar avatar akun Muse yang
   sedang login di jendela slot itu, sudah diperkecil jadi data URL. */
if (window.museGalaxy && window.museGalaxy.onAvatarSlot) {
  window.museGalaxy.onAvatarSlot(function (data) {
    if (!data || !data.slotId) return;
    var s = slotById(data.slotId);
    if (!s || !avatarValid({ avatar: data.avatar })) return;
    var baru = s.avatar !== data.avatar;
    s.avatar = data.avatar;
    s.avatarDiperbarui = data.diambilPada || Date.now();
    s.statusMasuk = true;
    var sesiBaru = catatSesiMasuk(s, "terpantau");
    if (baru || sesiBaru) {
      simpanSemua(); renderSlot(); renderRoom(); renderMonitor(); renderAgent(); renderToken(); dataOffice();
    }
  });
  if (window.museGalaxy.onAvatarStatus) {
    window.museGalaxy.onAvatarStatus(function (data) {
      if (!data || !data.slotId) return;
      var s = slotById(data.slotId);
      if (!s) return;
      if (data.status === "ditemukan") {
        if (data.berubah && !avatarDataValid(s.avatarManual)) {
          toast("Avatar slot " + s.nama + " ditemukan dan terpasang.");
        }
      } else if (data.status === "belum-ditemukan" &&
          !avatarDataValid(s.avatarManual) && !avatarValid(s)) {
        toast("Avatar slot " + s.nama + " belum terdeteksi dari akunnya. " +
          "Bisa unggah manual lewat Edit slot.");
      }
    });
  }
  if (window.museGalaxy.mintaAvatar) {
    state.slots.forEach(function (s) { window.museGalaxy.mintaAvatar(s.id); });
  }
  /* Hasil baca token yang dipicu proses utama (slot dibuka). */
  if (window.museGalaxy.onUsageSlot) {
    window.museGalaxy.onUsageSlot(function (hasil) { terapkanHasilToken(hasil); });
  }
}
if (!state.slots.length) {
  state.slots = [
    { id: uid(), nama: "Mastermind", peran: "Mastermind", email: "", statusMasuk: false, bekerja: false, badge: 0, terakhir: 0 },
    { id: uid(), nama: "Alpha", peran: "Anggota", email: "", statusMasuk: false, bekerja: false, badge: 0, terakhir: 0 },
    { id: uid(), nama: "Beta", peran: "Anggota", email: "", statusMasuk: false, bekerja: false, badge: 0, terakhir: 0 }
  ];
  simpanSemua();
}
$("input-url-server").value = state.server.url || "";
$("input-token-server").value = state.server.token || "";
if (window.museGalaxy) {
  $("catatan-slot").textContent = "Kamu memakai aplikasi Windows Muse Galaxy: tiap slot dibuka di jendela terpisah dengan partisi sesi sendiri, jadi login tiap akun terisolasi seperti di Android. Login tetap hanya olehmu di halaman resmi muse.ai.";
}
terapkanPengaturan();
renderSemua();
/* Token dibaca otomatis TANPA membuka slot: saat app mulai semua
   slot dipindai dari sesi login tersimpan di partisinya (termasuk
   yang belum ditandai masuk), lalu berkala ±30 menit. Tombol Baca
   ulang token memindai semua slot dengan cara yang sama. */
if (window.museGalaxy && window.museGalaxy.bacaUsage) {
  setTimeout(function () { bacaTokenSemua(); }, 2500);
  setInterval(function () { bacaTokenSemua(); }, 30 * 60000);
}
if (serverSiap()) {
  statusServerUI(false, "Menghubungi server…");
  /* Muat awal senyap; sesudahnya auto-refresh berkala mengambil alih. */
  muatDariServer({ senyap: true, auto: true });
} else statusServerUI(false, "Server belum diatur — mode lokal");
