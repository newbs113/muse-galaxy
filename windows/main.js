/* Muse Galaxy Windows (Electron).
   Jendela utama memuat webapp yang sama dengan versi browser.
   Tiap slot akun dibuka di jendela terpisah dengan session partition
   persist:slot-<id>, sehingga cookie/sesi login tiap akun terisolasi
   seperti aplikasi Android. Login hanya oleh pengguna di muse.ai. */
"use strict";
const { app, BrowserWindow, ipcMain, nativeImage, session, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

function jalurWebapp() {
  // Hasil build: webapp/ di samping main.js. Mode dev dari repo: ../webapp.
  const kandidat = [
    path.join(__dirname, "webapp", "index.html"),
    path.join(__dirname, "..", "webapp", "index.html")
  ];
  return kandidat.find((p) => fs.existsSync(p)) || kandidat[0];
}

/* Parser usage bersama webapp (fungsi murni di logic.js) agar proses
   utama dan renderer memakai aturan baca yang sama persis. */
const MuseLogic = (() => {
  const kandidat = [
    path.join(__dirname, "webapp", "logic.js"),
    path.join(__dirname, "..", "webapp", "logic.js")
  ];
  for (const p of kandidat) {
    try { if (fs.existsSync(p)) return require(p); } catch (e) { /* coba berikutnya */ }
  }
  return null;
})();

let jendelaUtama = null;
const jendelaSlot = new Map(); // slotId -> BrowserWindow
const avatarTerakhir = new Map(); // slotId -> hash avatar terakhir yang dikirim
const pemindaianAvatar = new Set(); // slotId yang sedang dipindai
const timerAvatar = new Map(); // slotId -> {interval, timeouts:Set}
const diagnostikAvatar = new Map(); // slotId -> {dibukaPada, statusTerkirim}

function buatJendelaUtama() {
  jendelaUtama = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 980,
    minHeight: 640,
    title: "Muse Galaxy",
    icon: path.join(__dirname, "build", "icon.ico"),
    backgroundColor: "#0b1026",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  jendelaUtama.loadFile(jalurWebapp());
  jendelaUtama.on("closed", () => { jendelaUtama = null; });
}

function bukaSlot(slotId, nama) {
  const id = String(slotId || "slot").replace(/[^a-zA-Z0-9_-]/g, "");
  const ada = jendelaSlot.get(id);
  if (ada && !ada.isDestroyed()) {
    diagnostikAvatar.set(id, { dibukaPada: Date.now(), statusTerkirim: "" });
    ada.focus();
    jadwalkanPindaiAvatar(id, 800);
    jadwalkanBacaUsage(id, 9000);
    return { ok: true, sudahTerbuka: true };
  }
  const win = new BrowserWindow({
    width: 1100,
    height: 820,
    title: "Muse Galaxy — " + (nama || "Slot"),
    icon: path.join(__dirname, "build", "icon.ico"),
    backgroundColor: "#0b1026",
    autoHideMenuBar: true,
    webPreferences: {
      partition: "persist:slot-" + id, // sesi login terisolasi per slot
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.loadURL("https://muse.ai");
  // Tautan keluar dari muse.ai dibuka di browser bawaan Windows.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\/(www\.)?muse\.ai\//.test(url)) return { action: "allow" };
    shell.openExternal(url);
    return { action: "deny" };
  });
  win.on("closed", () => { jendelaSlot.delete(id); diagnostikAvatar.delete(id); });
  jendelaSlot.set(id, win);
  diagnostikAvatar.set(id, { dibukaPada: Date.now(), statusTerkirim: "" });
  pantauAvatarSlot(id, win);
  /* Token dibaca otomatis setelah pemindaian avatar awal. */
  jadwalkanBacaUsage(id, 9000);
  return { ok: true, sudahTerbuka: false };
}

async function resetSlot(slotId) {
  const id = String(slotId || "slot").replace(/[^a-zA-Z0-9_-]/g, "");
  avatarTerakhir.delete(id);
  usageDibatalkan.add(id);
  const win = jendelaSlot.get(id);
  if (win && !win.isDestroyed()) win.close();
  const ses = session.fromPartition("persist:slot-" + id);
  await ses.clearStorageData();
  await ses.clearCache();
  return { ok: true };
}

/* ---------- Avatar slot terintegrasi ----------
   Membaca kandidat gambar avatar dari halaman muse.ai milik slot yang
   sudah login (hanya metadata gambar: src/ukuran/atribut penanda), lalu
   mengunduh gambarnya lewat session partisi slot itu sendiri supaya URL
   yang butuh cookie sesi tetap bisa diambil. Tidak membaca kata sandi,
   token, cookie, atau isi chat. Hasilnya diperkecil jadi data URL dan
   dikirim ke jendela utama untuk disimpan per slot. */
const SKRIP_PEMINDAI_AVATAR = `(async function () {
  function meta(el, url) {
    var bagian = [url || ""];
    var kini = el;
    for (var tingkat = 0; kini && tingkat < 6; tingkat++) {
      ["alt", "title", "aria-label", "id", "data-testid", "role", "href"].forEach(function (a) {
        var v = kini.getAttribute && kini.getAttribute(a);
        if (v) bagian.push(v);
      });
      if (typeof kini.className === "string" && kini.className) bagian.push(kini.className);
      if (kini.tagName) bagian.push(kini.tagName);
      kini = kini.parentElement;
    }
    return bagian.join(" ").toLowerCase();
  }
  function diChrome(el) {
    return !!(el.closest && el.closest("header,nav,aside,[role='banner'],[role='navigation'],[class*='sidebar' i],[class*='header' i]"));
  }
  function skorKandidat(el, r, teksMeta) {
    var skor = 10;
    var kataKunci = /avatar|profile|profil|foto[- ]profil|profile[-_ ]picture|user[-_ ]picture|account[-_ ]picture|profile[-_ ]photo|user[-_ ]photo/.test(teksMeta);
    if (kataKunci) skor += 60;
    else if (/account|akun|user|agent|pengguna|member|persona|character/.test(teksMeta)) skor += 30;
    if (/logo|favicon|wallpaper|banner|hero|emoji|sticker|badge|thumbnail|preview|attachment|lampiran|upload|screenshot|artifact|og-image|cover/.test(teksMeta)) skor -= 90;
    var rasio = r.width / Math.max(1, r.height);
    var persegi = rasio > 0.75 && rasio < 1.33;
    if (persegi) skor += 15;
    var radiusTeks = String(getComputedStyle(el).borderTopLeftRadius || "0");
    var radius = parseFloat(radiusTeks) || 0;
    var membulat = radiusTeks.indexOf("%") >= 0 ? radius >= 40
      : radius >= Math.min(r.width, r.height) * 0.4;
    if (membulat) skor += 25;
    if (r.width >= 20 && r.width <= 200 && r.height >= 20 && r.height <= 200) skor += 15;
    else if (r.width > 280 || r.height > 280) skor -= 30;
    if (diChrome(el)) skor += 15;
    else if (r.top < 220 || r.left < 340) skor += 8;
    var interaktif = !!(el.closest && el.closest("button,a,[role='button']"));
    if (interaktif) skor += 10;
    /* Kandidat generik (tanpa kata kunci) hanya layak bila bentuknya
       meyakinkan: persegi + membulat + di chrome/interaktif. Ini menahan
       logo dan gambar chat besar yang kebetulan persegi. */
    var layak = kataKunci || (persegi && membulat && (diChrome(el) || interaktif));
    return { skor: skor, layak: layak };
  }
  function terlihat(el, r) {
    if (r.width < 16 || r.height < 16 || r.width > 420 || r.height > 420) return false;
    if (r.bottom < 0 || r.right < 0 || r.top > innerHeight + 80 || r.left > innerWidth + 80) return false;
    var gaya = getComputedStyle(el);
    return gaya.display !== "none" && gaya.visibility !== "hidden" && parseFloat(gaya.opacity) > 0.05;
  }
  function urlDariSrcset(srcset) {
    var terbaik = "", lebarTerbaik = -1;
    String(srcset || "").split(",").forEach(function (bagian) {
      var potong = bagian.trim().split(/\s+/);
      if (!potong[0]) return;
      var lebar = parseInt((potong[1] || "").replace(/[^0-9]/g, ""), 10) || 0;
      var nilai = lebar && lebar <= 512 ? lebar : (lebar ? 512 - Math.min(400, lebar - 512) : 1);
      if (nilai > lebarTerbaik) { lebarTerbaik = nilai; terbaik = potong[0]; }
    });
    return terbaik;
  }
  var kandidat = [];
  function tambah(el, url, dataUrl) {
    var r = el.getBoundingClientRect();
    if (!terlihat(el, r)) return;
    var hasil = skorKandidat(el, r, meta(el, url));
    if (!hasil.layak || hasil.skor < 48) return;
    kandidat.push({ url: url || undefined, dataUrl: dataUrl || undefined, skor: hasil.skor,
      lebar: Math.round(r.width), tinggi: Math.round(r.height),
      rect: { x: Math.round(r.left), y: Math.round(r.top),
        width: Math.round(r.width), height: Math.round(r.height) } });
  }
  document.querySelectorAll("img").forEach(function (img) {
    var url = urlDariSrcset(img.getAttribute("srcset")) || img.currentSrc || img.src || "";
    if (img.naturalWidth && img.naturalHeight) {
      var rasioAsli = img.naturalWidth / img.naturalHeight;
      if (rasioAsli < 0.5 || rasioAsli > 2) return;
    }
    /* URL kosong/SVG tetap jadi kandidat tangkapan layar elemen. */
    tambah(img, url);
  });
  document.querySelectorAll("video[poster]").forEach(function (video) {
    tambah(video, video.getAttribute("poster") || "");
  });
  document.querySelectorAll("svg image").forEach(function (gambar) {
    var url = gambar.getAttribute("href") || gambar.getAttribute("xlink:href") || "";
    tambah(gambar, url);
  });
  document.querySelectorAll("div,span,button,a,li,figure,header,nav,aside").forEach(function (el) {
    var latar = getComputedStyle(el).backgroundImage || "";
    var cocok = latar.match(/url\(["']?([^"')]+)["']?\)/);
    if (cocok) tambah(el, cocok[1]);
  });
  document.querySelectorAll("canvas").forEach(function (kanvas) {
    var r = kanvas.getBoundingClientRect();
    if (!terlihat(kanvas, r)) return;
    var hasil = skorKandidat(kanvas, r, meta(kanvas, ""));
    if (!hasil.layak || hasil.skor < 48) return;
    var dataUrl;
    try { dataUrl = kanvas.toDataURL("image/png"); } catch (e) { dataUrl = undefined; }
    kandidat.push({ dataUrl: dataUrl, skor: hasil.skor,
      lebar: Math.round(r.width), tinggi: Math.round(r.height),
      rect: { x: Math.round(r.left), y: Math.round(r.top),
        width: Math.round(r.width), height: Math.round(r.height) } });
  });
  kandidat.sort(function (a, b) { return b.skor - a.skor; });
  var hasilAkhir = [];
  var terlihatKunci = {};
  for (var i = 0; i < kandidat.length && hasilAkhir.length < 8; i++) {
    var k = kandidat[i];
    var kunci = k.url || (k.dataUrl ? "data:" + k.dataUrl.length
      : "rect:" + k.rect.x + "," + k.rect.y + "," + k.rect.width + "x" + k.rect.height);
    if (terlihatKunci[kunci]) continue;
    terlihatKunci[kunci] = true;
    if (k.url && k.url.indexOf("blob:") === 0) {
      try {
        var respon = await fetch(k.url);
        var blob = await respon.blob();
        if (blob.size <= 614400 && /^image\/(png|jpeg|webp|gif)$/.test(blob.type)) {
          k.dataUrl = await new Promise(function (selesai, gagal) {
            var pembaca = new FileReader();
            pembaca.onload = function () { selesai(pembaca.result); };
            pembaca.onerror = gagal;
            pembaca.readAsDataURL(blob);
          });
          delete k.url;
        }
        /* Blob gagal dibaca: kandidat dipertahankan untuk capturePage. */
      } catch (e) { /* lanjut ke capturePage di proses utama */ }
    }
    hasilAkhir.push(k);
  }
  return hasilAkhir;
})()`;

function perkecilAvatar(buffer, tipe) {
  const gambar = nativeImage.createFromBuffer(buffer);
  if (gambar.isEmpty()) {
    // Format yang tidak bisa didekode nativeImage (mis. webp/gif tertentu):
    // pakai aslinya bila kecil dan tipenya aman ditampilkan sebagai <img>.
    if (buffer.length <= 307200 && /image\/(png|jpeg|webp|gif)/.test(tipe || "")) {
      return "data:" + tipe + ";base64," + buffer.toString("base64");
    }
    return null;
  }
  const ukuran = gambar.getSize();
  const skala = Math.min(1, 256 / Math.max(ukuran.width, ukuran.height, 1));
  const kecil = skala < 1
    ? gambar.resize({ width: Math.max(1, Math.round(ukuran.width * skala)),
        height: Math.max(1, Math.round(ukuran.height * skala)), quality: "best" })
    : gambar;
  let dataUrl = kecil.toDataURL();
  if (dataUrl.length > 450000) {
    dataUrl = "data:image/jpeg;base64," + kecil.toJPEG(85).toString("base64");
  }
  return dataUrl.length < 900000 ? dataUrl : null;
}

async function unduhKandidatAvatar(win, kandidat) {
  if (kandidat.dataUrl) {
    const cocok = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(kandidat.dataUrl);
    if (!cocok || kandidat.dataUrl.length > 900000) return null;
    return perkecilAvatar(Buffer.from(cocok[2], "base64"), cocok[1]);
  }
  let url;
  try { url = new URL(kandidat.url); } catch (e) { return null; }
  if (url.protocol !== "https:") return null;
  const respon = await win.webContents.session.fetch(url.toString(), {
    headers: { Accept: "image/png,image/jpeg,image/webp,image/gif,image/avif" }
  });
  if (!respon.ok) return null;
  const tipe = (respon.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!/^image\/(png|jpeg|webp|gif|avif)$/.test(tipe)) return null;
  const panjang = parseInt(respon.headers.get("content-length") || "0", 10);
  if (panjang > 1572864) return null;
  const buffer = Buffer.from(await respon.arrayBuffer());
  if (!buffer.length || buffer.length > 1572864) return null;
  return perkecilAvatar(buffer, tipe);
}

/* Fallback: potret elemen kandidat apa adanya dari halaman slot. Jalan
   keluar bila unduhan gagal (blob/CORS/tipe ditolak, mis. SVG), karena
   yang ditangkap adalah piksel yang memang tampil di halaman. */
async function tangkapKandidatAvatar(win, kandidat) {
  const r = kandidat && kandidat.rect;
  if (!r || r.width < 16 || r.height < 16 || r.width > 420 || r.height > 420) return null;
  const isi = win.getContentSize();
  const x = Math.max(0, Math.min(r.x, isi[0] - 1));
  const y = Math.max(0, Math.min(r.y, isi[1] - 1));
  const rect = { x, y,
    width: Math.max(1, Math.min(r.width, isi[0] - x)),
    height: Math.max(1, Math.min(r.height, isi[1] - y)) };
  const gambar = await win.webContents.capturePage(rect);
  if (!gambar || gambar.isEmpty()) return null;
  return perkecilAvatar(gambar.toPNG(), "image/png");
}

function kirimDiagnostikAvatar(id, status, berubah) {
  let catatan = diagnostikAvatar.get(id);
  if (!catatan) {
    catatan = { dibukaPada: Date.now(), statusTerkirim: "" };
    diagnostikAvatar.set(id, catatan);
  }
  if (catatan.statusTerkirim === status) return;
  /* "Belum ditemukan" baru dilaporkan setelah halaman sempat termuat,
     supaya pemindaian awal yang terlalu dini tidak memicu toast palsu. */
  if (status === "belum-ditemukan" && Date.now() - catatan.dibukaPada < 6000) return;
  if (!jendelaUtama || jendelaUtama.isDestroyed()) return;
  catatan.statusTerkirim = status;
  jendelaUtama.webContents.send("slot:avatar-status",
    { slotId: id, status, berubah: !!berubah, pada: Date.now() });
}

async function pindaiAvatarSlot(id, paksa) {
  const win = jendelaSlot.get(id);
  if (!win || win.isDestroyed() || pemindaianAvatar.has(id)) return { ok: false };
  let host = "";
  try { host = new URL(win.webContents.getURL()).hostname; } catch (e) { /* belum navigasi */ }
  if (host !== "muse.ai" && host !== "www.muse.ai") return { ok: false, alasan: "bukan-muse-ai" };
  pemindaianAvatar.add(id);
  try {
    const kandidat = await win.webContents.executeJavaScript(SKRIP_PEMINDAI_AVATAR, true);
    for (const k of kandidat || []) {
      let dataUrl = null;
      try { dataUrl = await unduhKandidatAvatar(win, k); } catch (e) { dataUrl = null; }
      if (!dataUrl) {
        try { dataUrl = await tangkapKandidatAvatar(win, k); } catch (e) { dataUrl = null; }
      }
      if (!dataUrl) continue;
      const hash = crypto.createHash("sha256").update(dataUrl).digest("hex");
      const berubah = avatarTerakhir.get(id) !== hash;
      if (!paksa && !berubah) {
        kirimDiagnostikAvatar(id, "ditemukan", false);
        return { ok: true, berubah: false };
      }
      if (jendelaUtama && !jendelaUtama.isDestroyed()) {
        jendelaUtama.webContents.send("slot:avatar",
          { slotId: id, avatar: dataUrl, diambilPada: Date.now() });
        avatarTerakhir.set(id, hash);
        kirimDiagnostikAvatar(id, "ditemukan", berubah);
        return { ok: true, berubah };
      }
      return { ok: false, alasan: "jendela-utama-tidak-ada" };
    }
    kirimDiagnostikAvatar(id, "belum-ditemukan", false);
    return { ok: false, alasan: "avatar-tidak-ditemukan" };
  } catch (e) {
    return { ok: false, alasan: "gagal-pindai" };
  } finally {
    pemindaianAvatar.delete(id);
  }
}

function jadwalkanPindaiAvatar(id, jedaMs) {
  let catatan = timerAvatar.get(id);
  if (!catatan) { catatan = { interval: null, timeouts: new Set() }; timerAvatar.set(id, catatan); }
  const timer = setTimeout(() => {
    catatan.timeouts.delete(timer);
    pindaiAvatarSlot(id, false);
  }, jedaMs);
  catatan.timeouts.add(timer);
}

function pantauAvatarSlot(id, win) {
  jadwalkanPindaiAvatar(id, 1500);
  jadwalkanPindaiAvatar(id, 5000);
  win.webContents.on("did-finish-load", () => {
    jadwalkanPindaiAvatar(id, 1200);
    jadwalkanPindaiAvatar(id, 4500);
  });
  win.webContents.on("did-navigate-in-page", () => jadwalkanPindaiAvatar(id, 1500));
  win.on("focus", () => jadwalkanPindaiAvatar(id, 600));
  let catatan = timerAvatar.get(id);
  if (!catatan) { catatan = { interval: null, timeouts: new Set() }; timerAvatar.set(id, catatan); }
  if (!catatan.interval) {
    catatan.interval = setInterval(() => pindaiAvatarSlot(id, false), 30000);
  }
  win.on("closed", () => {
    const c = timerAvatar.get(id);
    if (c) {
      if (c.interval) clearInterval(c.interval);
      c.timeouts.forEach((t) => clearTimeout(t));
      timerAvatar.delete(id);
    }
  });
}

/* ---------- Baca token/usage otomatis per slot (v1.6.4) ----------
   Jendela tersembunyi dengan partisi sesi slot itu sendiri membuka
   muse.ai, membuka dialog Settings > General, dan hanya mengambil
   baris teks yang relevan dengan usage/limit/token/reset/plan plus
   elemen progressbar/meter. Tidak membaca kata sandi, cookie, token
   auth, atau isi chat, dan tidak pernah mengklik Upgrade/Manage/
   purchase/top-up/log out. Bila tampilan muse.ai berubah dan usage
   tidak ditemukan, hasilnya gagal jujur — bukan angka karangan.
   Pembacaan antre satu slot bergiliran, timeout ±40 detik per slot. */
const antreUsage = [];
const janjiUsage = new Map(); // slotId -> Promise hasil (dedupe)
const usageDibatalkan = new Set();
let sedangBacaUsage = false;

function tidur(ms) { return new Promise((selesai) => setTimeout(selesai, ms)); }
function denganTimeout(janji, ms, label) {
  return Promise.race([janji, tidur(ms).then(() => {
    const e = new Error(label || "timeout"); e.kodeUsage = "timeout"; throw e;
  })]);
}
const SKRIP_KLIK_SETTINGS = `(function () {
  var terlarang = /upgrade|manage|purchase|buy|top[- ]?up|log ?out|sign ?out|delete|hapus|keluar/i;
  var kandidat = [];
  document.querySelectorAll("button,a,[role='button'],[role='menuitem']").forEach(function (el) {
    var r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8 || r.bottom < 0 || r.right < 0) return;
    var gaya = getComputedStyle(el);
    if (gaya.display === "none" || gaya.visibility === "hidden") return;
    var label = [el.getAttribute("aria-label"), el.getAttribute("title"),
      el.getAttribute("data-testid"), el.innerText || el.textContent || ""]
      .filter(Boolean).join(" ").replace(/\\s+/g, " ").trim();
    if (terlarang.test(label)) return;
    var skor = 0;
    if (/settings|pengaturan/i.test(label)) skor += 100;
    else if (/\\bmenu\\b/i.test(label)) skor += 60;
    else if (/account|akun|profile|profil/i.test(label)) skor += 35;
    if (!skor) return;
    if (r.left < 100) skor += 20;                 /* rail kiri */
    if (r.top > innerHeight * 0.55) skor += 20;   /* bagian bawah rail */
    if (r.width <= 72 && r.height <= 72) skor += 10;
    kandidat.push({ el: el, skor: skor, label: label.slice(0, 60) });
  });
  kandidat.sort(function (a, b) { return b.skor - a.skor; });
  if (!kandidat.length || kandidat[0].skor < 55) return { diklik: false };
  kandidat[0].el.click();
  return { diklik: true, label: kandidat[0].label };
})()`;
/* Langkah kedua navigasi: setelah ikon menu rail kiri diklik, menu
   yang muncul berisi item "Pengaturan"/"Settings" yang harus diklik
   untuk membuka dialog. Cari item berteks persis itu (terkecil). */
const SKRIP_KLIK_ITEM_PENGATURAN = `(function () {
  var terlarang = /upgrade|manage|purchase|buy|top[- ]?up|log ?out|sign ?out|delete|hapus|keluar/i;
  var cocok = null, luasTerkecil = Infinity;
  document.querySelectorAll("button,a,[role='menuitem'],[role='button'],li").forEach(function (el) {
    var teks = (el.innerText || el.textContent || "").replace(/\\s+/g, " ").trim();
    var label = (el.getAttribute("aria-label") || "").trim();
    if (!/^(pengaturan|settings)$/i.test(teks) && !/^(pengaturan|settings)$/i.test(label)) return;
    if (terlarang.test(teks)) return;
    var r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return;
    var gaya = getComputedStyle(el);
    if (gaya.display === "none" || gaya.visibility === "hidden") return;
    var luas = r.width * r.height;
    if (luas < luasTerkecil) { luasTerkecil = luas; cocok = el; }
  });
  if (cocok) { cocok.click(); return true; }
  return false;
})()`;
/* Gulir blok Penggunaan/Usage ke pandangan: bloknya bisa di bawah
   lipatan dialog Settings > General/Umum. */
const SKRIP_GULIR_PENGGUNAAN = `(function () {
  var cocok = null, luasTerkecil = Infinity;
  document.querySelectorAll("h1,h2,h3,h4,div,span,p").forEach(function (el) {
    var teks = (el.innerText || el.textContent || "").replace(/\\s+/g, " ").trim();
    if (!/^(penggunaan|usage)$/i.test(teks)) return;
    var r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return;
    var luas = r.width * r.height;
    if (luas < luasTerkecil) { luasTerkecil = luas; cocok = el; }
  });
  if (!cocok) return false;
  try { cocok.scrollIntoView({ block: "center" }); } catch (e) { cocok.scrollIntoView(); }
  var kini = cocok.parentElement;
  for (var i = 0; kini && i < 6; i++) {
    if (kini.scrollHeight > kini.clientHeight + 40) {
      kini.scrollTop = Math.max(0, cocok.offsetTop - 80);
    }
    kini = kini.parentElement;
  }
  return true;
})()`;
const SKRIP_PANE_GENERAL = `(function () {
  var terlarang = /upgrade|manage|purchase|buy|top[- ]?up|log ?out|sign ?out|delete|hapus|keluar/i;
  var cocok = null;
  document.querySelectorAll("button,a,[role='tab'],[role='menuitem'],li,div,span").forEach(function (el) {
    if (cocok) return;
    var teks = (el.innerText || el.textContent || "").replace(/\\s+/g, " ").trim();
    if (!/^(general|umum)$/i.test(teks) || terlarang.test(teks)) return;
    var r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8 || r.width > 420 || r.height > 90) return;
    cocok = el;
  });
  if (cocok) { cocok.click(); return true; }
  return false;
})()`;
/* Hanya blok Penggunaan/Usage dan baris relevan usage yang diambil
   dari dialog settings, bukan seluruh isi halaman (chat tidak ikut
   terbaca). v1.6.3: kontainer blok diambil secara struktural —
   versi lama hanya mengambil judul + 12 baris sesudahnya dari
   innerText dialog, sehingga baris reset/token tambahan yang
   urutan DOM-nya lebih jauh (label dan nilai terpisah, baris lain
   menyela) tidak ikut terkumpul dan dashboard hanya menampilkan
   limit utama. */
const SKRIP_KUMPUL_USAGE = `(function () {
  var dialog = document.querySelector("[role='dialog'],[aria-modal='true']");
  var sumber = dialog || document.body;
  function teksEl(el) {
    return ((el && (el.innerText || el.textContent)) || "")
      .replace(/[ \\t]+/g, " ").replace(/\\n{3,}/g, "\\n\\n").trim();
  }
  function barisDari(teks) {
    return teks.split(/\\n+/).map(function (b) { return b.replace(/\\s+/g, " ").trim(); })
      .filter(Boolean);
  }
  /* Kontainer struktural: elemen berteks persis Penggunaan/Usage,
     naik ke ancestor terkecil yang memuat Paket/Token tambahan. */
  var kontainerTeks = "";
  var judul = [];
  sumber.querySelectorAll("h1,h2,h3,h4,div,span,p").forEach(function (el) {
    var t = teksEl(el).replace(/\\s+/g, " ");
    if (/^(penggunaan|usage)$/i.test(t)) judul.push(el);
  });
  judul.sort(function (a, b) {
    var ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    return (ra.width * ra.height) - (rb.width * rb.height);
  });
  for (var ji = 0; ji < judul.length && !kontainerTeks; ji++) {
    var kini = judul[ji], terbaik = "";
    for (var tingkat = 0; kini && tingkat < 9; tingkat++) {
      var t = teksEl(kini);
      if (t.length > 4000) break;
      if (/paket\\s+(gratis|power|maximum|plus|pro|premium|ultimate)|(?:free|power|maximum)\\s+plan|token tambahan|additional tokens?/i.test(t)) {
        terbaik = t;
        if (/diatur ulang|resets?/i.test(t) &&
            /token tambahan|additional tokens?/i.test(t)) break;
      }
      kini = kini.parentElement;
    }
    if (terbaik) kontainerTeks = terbaik;
  }
  /* Cadangan struktural: ancestor label Token tambahan. */
  if (!/token tambahan|additional tokens?/i.test(kontainerTeks)) {
    var labelTambahan = null, luasTerkecil = Infinity;
    sumber.querySelectorAll("div,span,p").forEach(function (el) {
      var t = teksEl(el).replace(/\\s+/g, " ");
      if (!/^(token tambahan|additional tokens?)$/i.test(t)) return;
      var r = el.getBoundingClientRect();
      var luas = Math.max(1, r.width * r.height);
      if (luas < luasTerkecil) { luasTerkecil = luas; labelTambahan = el; }
    });
    if (labelTambahan) {
      var naik = labelTambahan, blokTambahan = "";
      for (var tk = 0; naik && tk < 7; tk++) {
        var tt = teksEl(naik);
        if (tt.length > 2000) break;
        if (/digunakan|used|sisa|left|kedaluwarsa|expires/i.test(tt)) blokTambahan = tt;
        naik = naik.parentElement;
      }
      if (blokTambahan) kontainerTeks = (kontainerTeks + "\\n" + blokTambahan).trim();
    }
  }
  /* Semua baris kata kunci di dialog (tanpa batas 12 baris yang
     memotong bagian bawah blok), kontainer ditaruh paling depan agar
     tidak terpotong batas karakter. */
  var kataKunci = /usage|limit|allowance|token|reset|plan|subscription|penggunaan|batas|kuota|paket|berlangganan|terpakai|digunakan|tambahan|diatur ulang|kedaluwarsa|sisa|power|maximum/i;
  var barisDialog = barisDari(teksEl(sumber));
  var relevanBaris = [], sudahAda = {};
  function tambahBaris(b) {
    var kunci = b.toLowerCase();
    if (!b || sudahAda[kunci]) return;
    sudahAda[kunci] = true;
    relevanBaris.push(b);
  }
  barisDari(kontainerTeks).forEach(tambahBaris);
  barisDialog.forEach(function (b, i) {
    if (!kataKunci.test(b)) return;
    tambahBaris(b);
    if (barisDialog[i + 1]) tambahBaris(barisDialog[i + 1]);
  });
  var relevan = relevanBaris.join("\\n").slice(0, 12000);
  var meter = [];
  sumber.querySelectorAll("[role='progressbar'],[role='meter'],progress,meter").forEach(function (el) {
    if (meter.length >= 12) return;
    var konteks = [el.getAttribute("aria-label") || ""];
    var kini2 = el;
    for (var tingkat2 = 0; kini2 && tingkat2 < 4; tingkat2++) {
      var t2 = (kini2.innerText || "").replace(/\\s+/g, " ").trim();
      if (t2 && t2.length <= 240) konteks.push(t2);
      kini2 = kini2.parentElement;
    }
    meter.push({
      now: el.getAttribute("aria-valuenow") != null ? el.getAttribute("aria-valuenow") : el.value,
      min: el.getAttribute("aria-valuemin") != null ? el.getAttribute("aria-valuemin") : el.min,
      max: el.getAttribute("aria-valuemax") != null ? el.getAttribute("aria-valuemax") : el.max,
      teksSekitar: konteks.join(" ").slice(0, 300)
    });
  });
  var tombolMasuk = false;
  document.querySelectorAll("button,a").forEach(function (el) {
    var t = (el.innerText || el.textContent || "").replace(/\\s+/g, " ").trim();
    if (/^(sign in|log in|masuk|login)$/i.test(t) || /^(sign in|log in|masuk) (to|ke) muse/i.test(t)) tombolMasuk = true;
  });
  return { teks: relevan, meter: meter, adaDialog: !!dialog, tombolMasuk: tombolMasuk,
    adaTeksTambahan: /token tambahan|additional tokens?/i.test(relevan),
    adaTeksReset: /diatur ulang|resets?/i.test(relevan),
    url: location.href };
})()`;
/* Gulir dialog settings lebih jauh ke bawah agar bagian token
   tambahan yang mungkin baru dirender setelah gulir ikut terbaca. */
const SKRIP_GULIR_BAWAH_USAGE = `(function () {
  var dialog = document.querySelector("[role='dialog'],[aria-modal='true']") || document.body;
  var bergerak = false;
  dialog.querySelectorAll("div,section").forEach(function (el) {
    if (el.scrollHeight > el.clientHeight + 40 && el.clientHeight > 120) {
      var sebelum = el.scrollTop;
      el.scrollTop = Math.min(el.scrollHeight, el.scrollTop + Math.max(300, el.clientHeight * 0.8));
      if (el.scrollTop !== sebelum) bergerak = true;
    }
  });
  var label = null;
  dialog.querySelectorAll("div,span,p").forEach(function (el) {
    var t = ((el.innerText || el.textContent) || "").replace(/\\s+/g, " ").trim();
    if (/^(token tambahan|additional tokens?)$/i.test(t)) label = el;
  });
  if (label) {
    try { label.scrollIntoView({ block: "center" }); bergerak = true; } catch (e) { /* abaikan */ }
  }
  return bergerak;
})()`;

async function muatHalamanUsage(win, url, batasWaktu) {
  const sisa = batasWaktu - Date.now();
  if (sisa <= 0) { const e = new Error("timeout"); e.kodeUsage = "timeout"; throw e; }
  try {
    await denganTimeout(win.loadURL(url), Math.min(12000, sisa), "timeout-muat");
  } catch (e) {
    /* Redirect/abort saat navigasi bukan selalu kegagalan: beri halaman
       kesempatan selesai, lalu lanjut ke pengumpulan teks. */
    if (e && e.kodeUsage === "timeout") throw e;
    await tidur(1200);
  }
}
async function jalankanSkripUsage(win, skrip, batasWaktu) {
  const sisa = batasWaktu - Date.now();
  if (sisa <= 0) { const e = new Error("timeout"); e.kodeUsage = "timeout"; throw e; }
  return denganTimeout(win.webContents.executeJavaScript(skrip, true),
    Math.min(6000, sisa), "timeout-skrip");
}
function parseHasilKumpul(kumpul) {
  if (!MuseLogic || !kumpul) return null;
  return MuseLogic.parseUsageMuse(kumpul.teks || "", kumpul.meter || []);
}
/* Hasil dianggap lengkap bila limit utama terbaca dan bagian yang
   memang disebut di teks (reset/token tambahan) ikut terparse.
   Hasil sebagian tetap disimpan, tapi pembacaan mencoba lagi
   (gulir + jeda + kumpul ulang) sebelum menyerah. */
function usageLengkap(usage, kumpul) {
  if (!usage || usage.persenTerpakai == null) return false;
  if (kumpul && kumpul.adaTeksTambahan && !usage.tambahan) return false;
  if (kumpul && kumpul.adaTeksReset && !usage.reset) return false;
  return true;
}
function gabungUsage(lama, baru) {
  if (!lama) return baru;
  if (!baru) return lama;
  const skor = (u) => (u.persenTerpakai != null ? 1 : 0) + (u.reset ? 1 : 0) +
    (u.tambahan ? 1 : 0) + (u.plan ? 1 : 0) + (u.jenisLimit ? 1 : 0);
  const utama = skor(baru) >= skor(lama) ? baru : lama;
  const lain = utama === baru ? lama : baru;
  return {
    persenTerpakai: utama.persenTerpakai != null ? utama.persenTerpakai : lain.persenTerpakai,
    jenisLimit: utama.jenisLimit || lain.jenisLimit,
    reset: utama.reset || lain.reset,
    tambahan: utama.tambahan || lain.tambahan,
    plan: utama.plan || lain.plan
  };
}
async function bacaUsageSatuSlot(id) {
  const batasWaktu = Date.now() + 40000;
  let win = null;
  try {
    if (usageDibatalkan.has(id)) return { ok: false, slotId: id, alasan: "dibatalkan" };
    win = new BrowserWindow({
      width: 1100, height: 820, show: false,
      title: "Muse Galaxy — baca token",
      backgroundColor: "#0b1026", autoHideMenuBar: true,
      webPreferences: {
        partition: "persist:slot-" + id,
        contextIsolation: true, nodeIntegration: false, sandbox: true,
        backgroundThrottling: false
      }
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (event, url) => {
      if (!/^https:\/\/(www\.)?muse\.ai(\/|$)/.test(url)) event.preventDefault();
    });
    await muatHalamanUsage(win, "https://muse.ai", batasWaktu);
    await tidur(2500);
    let kumpul = null, usage = null, sumber = "";
    /* Navigasi dua langkah: ikon menu rail kiri -> item
       Pengaturan/Settings -> dialog -> pane Umum/General -> gulir ke
       blok Penggunaan/Usage. Setiap langkah dicoba lalu teks
       dikumpulkan; berhenti begitu usage terbaca. Dialog yang sudah
       terbuka langsung terparse pada percobaan pertama. */
    const cobaKumpul = async () => {
      try { await jalankanSkripUsage(win, SKRIP_GULIR_PENGGUNAAN, batasWaktu); } catch (e) { /* belum ada bloknya */ }
      await tidur(700);
      kumpul = await jalankanSkripUsage(win, SKRIP_KUMPUL_USAGE, batasWaktu);
      usage = gabungUsage(usage, parseHasilKumpul(kumpul));
      if (usage) sumber = kumpul.adaDialog ? "settings" : "halaman";
      /* Hasil sebagian (mis. limit utama terbaca tapi token tambahan
         belum): gulir lebih jauh, beri jeda render, kumpul ulang
         sekali sebelum menyerah. */
      if (usage && !usageLengkap(usage, kumpul) && Date.now() < batasWaktu - 4000) {
        try { await jalankanSkripUsage(win, SKRIP_GULIR_BAWAH_USAGE, batasWaktu); } catch (e) { /* abaikan */ }
        await tidur(1400);
        try {
          const kumpul2 = await jalankanSkripUsage(win, SKRIP_KUMPUL_USAGE, batasWaktu);
          const usage2 = gabungUsage(usage, parseHasilKumpul(kumpul2));
          if (usage2) { usage = usage2; kumpul = kumpul2; }
        } catch (e) { if (e && e.kodeUsage === "timeout" && !usage) throw e; }
      }
      return usageLengkap(usage, kumpul);
    };
    try {
      for (let langkah = 0; langkah < 4 && !usageLengkap(usage, kumpul); langkah++) {
        if (await cobaKumpul()) break;
        if (Date.now() > batasWaktu - 6000) break;
        let bergerak = false;
        if (kumpul && kumpul.adaDialog) {
          try { await jalankanSkripUsage(win, SKRIP_GULIR_BAWAH_USAGE, batasWaktu); } catch (e) { /* abaikan */ }
          await tidur(1400);
          continue;
        }
        try {
          if (await jalankanSkripUsage(win, SKRIP_KLIK_ITEM_PENGATURAN, batasWaktu)) {
            bergerak = true;
            await tidur(1800);
            try { await jalankanSkripUsage(win, SKRIP_PANE_GENERAL, batasWaktu); } catch (e) { /* pane mungkin sudah Umum/General */ }
            await tidur(1400);
          }
        } catch (e) { if (e && e.kodeUsage === "timeout") throw e; }
        if (!bergerak) {
          try {
            const klik = await jalankanSkripUsage(win, SKRIP_KLIK_SETTINGS, batasWaktu);
            if (klik && klik.diklik) { bergerak = true; await tidur(1800); }
          } catch (e) { if (e && e.kodeUsage === "timeout") throw e; }
        }
        if (!bergerak) {
          /* Tidak ada yang bisa diklik: beri halaman waktu render
             (usage mungkin baru muncul), lalu coba kumpul lagi. */
          await tidur(2000);
        }
      }
    } catch (e) {
      if (e && e.kodeUsage === "timeout" && !usage) throw e;
    }
    if (!usageLengkap(usage, kumpul) && Date.now() < batasWaktu - 6000) {
      /* Cadangan: halaman subscription settings. */
      try {
        await muatHalamanUsage(win, "https://muse.ai/subscriptions", batasWaktu);
        await tidur(2500);
        try { await jalankanSkripUsage(win, SKRIP_PANE_GENERAL, batasWaktu); } catch (e) { /* abaikan */ }
        await tidur(800);
        if (await cobaKumpul()) sumber = "subscriptions";
      } catch (e) {
        if (e && e.kodeUsage === "timeout" && !usage) throw e;
      }
    }
    if (usageDibatalkan.has(id)) return { ok: false, slotId: id, alasan: "dibatalkan" };
    if (usage) {
      return { ok: true, slotId: id, usage, sumber, dibacaPada: Date.now() };
    }
    return { ok: false, slotId: id,
      alasan: kumpul && (kumpul.tombolMasuk || /login|sign-?in|auth/i.test(kumpul.url || "")) ? "belum-login" : "usage-tidak-ditemukan",
      dibacaPada: Date.now() };
  } catch (e) {
    return { ok: false, slotId: id,
      alasan: e && e.kodeUsage === "timeout" ? "timeout" : "gagal-muat",
      dibacaPada: Date.now() };
  } finally {
    if (win && !win.isDestroyed()) win.destroy();
  }
}
function prosesAntreUsage() {
  if (sedangBacaUsage) return;
  const berikut = antreUsage.shift();
  if (!berikut) return;
  sedangBacaUsage = true;
  bacaUsageSatuSlot(berikut.id).then((hasil) => {
    janjiUsage.delete(berikut.id);
    berikut.selesai(hasil);
  }).catch(() => {
    janjiUsage.delete(berikut.id);
    berikut.selesai({ ok: false, slotId: berikut.id, alasan: "gagal-muat", dibacaPada: Date.now() });
  }).then(() => {
    sedangBacaUsage = false;
    prosesAntreUsage();
  });
}
function bacaUsageSlot(slotId) {
  const id = String(slotId || "slot").replace(/[^a-zA-Z0-9_-]/g, "");
  usageDibatalkan.delete(id);
  if (janjiUsage.has(id)) return janjiUsage.get(id);
  const janji = new Promise((selesai) => {
    antreUsage.push({ id, selesai });
    prosesAntreUsage();
  });
  janjiUsage.set(id, janji);
  return janji;
}
function jadwalkanBacaUsage(id, jedaMs) {
  setTimeout(() => {
    bacaUsageSlot(id).then((hasil) => {
      if (jendelaUtama && !jendelaUtama.isDestroyed()) {
        jendelaUtama.webContents.send("slot:usage", hasil);
      }
    });
  }, jedaMs);
}

/* Isi brief ke kolom chat jendela slot yang terbuka (tidak menekan kirim;
   pengguna yang menekan kirim di slotnya). */
async function broadcastKeSlot(teks, slotIds) {
  let terisi = 0, gagal = 0;
  const skrip = `(function(){
    var teks = ${JSON.stringify(String(teks || ""))};
    var sels = ['textarea[data-testid*="composer" i]','textarea[placeholder*="pesan" i]',
      'textarea[placeholder*="message" i]','textarea[placeholder*="tulis" i]',
      '[contenteditable="true"][role="textbox"]','textarea'];
    var el = null;
    for (var i = 0; i < sels.length && !el; i++) {
      var daftar = document.querySelectorAll(sels[i]);
      for (var j = 0; j < daftar.length; j++) {
        var r = daftar[j].getBoundingClientRect();
        if (r.width > 40 && r.height > 10) { el = daftar[j]; break; }
      }
    }
    if (!el) return false;
    el.focus();
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      var proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      var desc = Object.getOwnPropertyDescriptor(proto, 'value');
      if (desc && desc.set) desc.set.call(el, teks); else el.value = teks;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      document.execCommand('selectAll', false, null);
      if (!document.execCommand('insertText', false, teks)) {
        el.textContent = teks;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
    return true;
  })()`;
  for (const slotId of slotIds || []) {
    const id = String(slotId).replace(/[^a-zA-Z0-9_-]/g, "");
    const win = jendelaSlot.get(id);
    if (!win || win.isDestroyed()) { gagal++; continue; }
    try {
      const ok = await win.webContents.executeJavaScript(skrip, true);
      if (ok) terisi++; else gagal++;
    } catch (e) { gagal++; }
  }
  return { terisi, gagal };
}

ipcMain.handle("slot:buka", (_e, slotId, nama) => bukaSlot(slotId, nama));
ipcMain.handle("slot:reset", (_e, slotId) => resetSlot(slotId));
ipcMain.handle("slot:broadcast", (_e, teks, slotIds) => broadcastKeSlot(teks, slotIds));
ipcMain.handle("slot:baca-usage", (_e, slotId) => bacaUsageSlot(slotId));
ipcMain.handle("slot:minta-avatar", (_e, slotId) => {
  const id = String(slotId || "slot").replace(/[^a-zA-Z0-9_-]/g, "");
  return pindaiAvatarSlot(id, true);
});

app.whenReady().then(() => {
  buatJendelaUtama();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) buatJendelaUtama();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
