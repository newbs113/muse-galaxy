/* Jembatan aman webapp <-> Electron. Hanya tiga kemampuan slot. */
"use strict";
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("museGalaxy", {
  bukaSlot: (slotId, nama) => ipcRenderer.invoke("slot:buka", slotId, nama),
  resetSlot: (slotId) => ipcRenderer.invoke("slot:reset", slotId),
  broadcast: (teks, slotIds) => ipcRenderer.invoke("slot:broadcast", teks, slotIds)
});
