/* Jembatan aman webapp <-> Electron. Kemampuan slot, avatar slot, dan baca token otomatis. */
"use strict";
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("museGalaxy", {
  bukaSlot: (slotId, nama) => ipcRenderer.invoke("slot:buka", slotId, nama),
  resetSlot: (slotId) => ipcRenderer.invoke("slot:reset", slotId),
  broadcast: (teks, slotIds) => ipcRenderer.invoke("slot:broadcast", teks, slotIds),
  mintaAvatar: (slotId) => ipcRenderer.invoke("slot:minta-avatar", slotId),
  bacaUsage: (slotId) => ipcRenderer.invoke("slot:baca-usage", slotId),
  onUsageSlot: (callback) => {
    const pendengar = (_event, data) => callback(data);
    ipcRenderer.on("slot:usage", pendengar);
    return () => ipcRenderer.removeListener("slot:usage", pendengar);
  },
  onAvatarSlot: (callback) => {
    const pendengar = (_event, data) => callback(data);
    ipcRenderer.on("slot:avatar", pendengar);
    return () => ipcRenderer.removeListener("slot:avatar", pendengar);
  },
  onAvatarStatus: (callback) => {
    const pendengar = (_event, data) => callback(data);
    ipcRenderer.on("slot:avatar-status", pendengar);
    return () => ipcRenderer.removeListener("slot:avatar-status", pendengar);
  }
});
