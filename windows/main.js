/* Muse Galaxy Windows (Electron).
   Jendela utama memuat webapp yang sama dengan versi browser.
   Tiap slot akun dibuka di jendela terpisah dengan session partition
   persist:slot-<id>, sehingga cookie/sesi login tiap akun terisolasi
   seperti aplikasi Android. Login hanya oleh pengguna di muse.ai. */
"use strict";
const { app, BrowserWindow, ipcMain, session, shell } = require("electron");
const path = require("path");
const fs = require("fs");

function jalurWebapp() {
  // Hasil build: webapp/ di samping main.js. Mode dev dari repo: ../webapp.
  const kandidat = [
    path.join(__dirname, "webapp", "index.html"),
    path.join(__dirname, "..", "webapp", "index.html")
  ];
  return kandidat.find((p) => fs.existsSync(p)) || kandidat[0];
}

let jendelaUtama = null;
const jendelaSlot = new Map(); // slotId -> BrowserWindow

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
  if (ada && !ada.isDestroyed()) { ada.focus(); return { ok: true, sudahTerbuka: true }; }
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
  win.on("closed", () => jendelaSlot.delete(id));
  jendelaSlot.set(id, win);
  return { ok: true, sudahTerbuka: false };
}

async function resetSlot(slotId) {
  const id = String(slotId || "slot").replace(/[^a-zA-Z0-9_-]/g, "");
  const win = jendelaSlot.get(id);
  if (win && !win.isDestroyed()) win.close();
  const ses = session.fromPartition("persist:slot-" + id);
  await ses.clearStorageData();
  await ses.clearCache();
  return { ok: true };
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

app.whenReady().then(() => {
  buatJendelaUtama();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) buatJendelaUtama();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
