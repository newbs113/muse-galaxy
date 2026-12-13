/* Logika murni Muse Galaxy web — format sama persis dengan Android
   (RoomLogic.java / QuestLogic.java) agar pesan & quest saling terbaca. */
(function (global) {
  "use strict";
  var AWAL_SAYA = "[SAYA] ", AWAL_LAMPIRAN = "[LAMPIRAN] ";
  var AWAL_POLLING = "[POLLING] ", AWAL_SUARA = "[SUARA] ", AWAL_QUEST = "[QUEST] ";
  /* Penanda bersih history Muse Talk (revisi 5): pesan yang teksnya
     diawali penanda ini menjadi epoch room. Semua pesan/brief/quest
     dari sebelum atau tepat pada waktu penanda terakhir dianggap
     history lama dan disembunyikan di semua perangkat yang sinkron,
     walau server belum bisa menghapusnya secara fisik. */
  var AWAL_BERSIH = "[[MG-BERSIH]]";
  var STATUS = ["Antre", "Dikerjakan", "Review", "Selesai"];
  var PRIORITAS = ["Rendah", "Sedang", "Tinggi"];

  function parsePesan(teks) {
    var p = { saya: false, lampiran: false, slotId: "", target: "", isi: "" };
    var s = teks == null ? "" : String(teks), lanjut = true;
    while (lanjut) {
      lanjut = false;
      if (s.indexOf(AWAL_SAYA) === 0) { p.saya = true; s = s.slice(AWAL_SAYA.length); lanjut = true; }
      else if (s.indexOf("[SLOT:") === 0 && s.indexOf("] ") > 6) {
        var t1 = s.indexOf("] "); p.slotId = s.slice(6, t1).trim(); s = s.slice(t1 + 2); lanjut = true;
      } else if (s.indexOf("[KE:") === 0 && s.indexOf("] ") > 4) {
        var t2 = s.indexOf("] "); p.target = s.slice(4, t2).trim(); s = s.slice(t2 + 2); lanjut = true;
      } else if (s.indexOf(AWAL_LAMPIRAN) === 0) { p.lampiran = true; s = s.slice(AWAL_LAMPIRAN.length); lanjut = true; }
    }
    p.isi = s; return p;
  }
  function bungkusSaya(target, isi) {
    var t = (target || "").trim();
    return AWAL_SAYA + (t ? "[KE:" + t + "] " : "") + isi;
  }
  function bungkusLampiran(namaFile, catatan) {
    return AWAL_SAYA + AWAL_LAMPIRAN + namaFile + (catatan ? " — " + catatan : "");
  }
  function judulDariBrief(brief) {
    var s = (brief || "").trim();
    if (!s) return "Quest";
    var nl = s.indexOf("\n"); if (nl >= 0) s = s.slice(0, nl).trim();
    s = s.replace(/^#+\s*/, "").replace(/\s+/g, " ").trim();
    if (!s) return "Quest";
    return s.length > 70 ? s.slice(0, 69).trim() + "…" : s;
  }
  function statusBerikut(s) {
    for (var i = 0; i < STATUS.length - 1; i++) if (STATUS[i] === s) return STATUS[i + 1];
    return "Selesai";
  }
  function b64(s) {
    var bytes = new TextEncoder().encode(s == null ? "" : String(s)), bin = "";
    bytes.forEach(function (b) { bin += String.fromCharCode(b); });
    return btoa(bin);
  }
  function unb64(s) {
    try {
      var bin = atob(s), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder().decode(bytes);
    } catch (e) { return ""; }
  }
  function potong(teks, maks) {
    var s = (teks || "").trim();
    return s.length <= maks ? s : s.slice(0, maks - 1).trim() + "…";
  }
  function encodeQuest(d) {
    return AWAL_QUEST + [b64(d.id), b64(d.slotId), b64(d.judul), b64(potong(d.deskripsi, 1500)),
      b64(d.pemberi), b64(d.prioritas), b64(d.status), String(d.dibuat || 0), String(d.diubah || 0)].join("|");
  }
  function adalahQuest(teks) { return !!teks && String(teks).indexOf(AWAL_QUEST) === 0; }
  function decodeQuest(teks) {
    if (!adalahQuest(teks)) return null;
    var f = String(teks).slice(AWAL_QUEST.length).split("|");
    if (f.length < 9) return null;
    var d = { id: unb64(f[0]), slotId: unb64(f[1]), judul: unb64(f[2]), deskripsi: unb64(f[3]),
      pemberi: unb64(f[4]), prioritas: unb64(f[5]), status: unb64(f[6]),
      dibuat: parseInt(f[7], 10) || 0, diubah: parseInt(f[8], 10) || 0 };
    if (!d.id || STATUS.indexOf(d.status) < 0) return null;
    return d;
  }
  function hitungSuara(daftarTeks, pollingId) {
    var hasil = {};
    (daftarTeks || []).forEach(function (teks) {
      if (!teks || teks.indexOf(AWAL_SUARA) !== 0) return;
      var bagian = teks.slice(AWAL_SUARA.length).split("|");
      if (bagian.length < 2 || bagian[0].trim() !== pollingId) return;
      var opsi = bagian.slice(1).join("|").trim();
      if (opsi) hasil[opsi] = (hasil[opsi] || 0) + 1;
    });
    return hasil;
  }

  function adalahPenandaBersih(teks) {
    return !!teks && String(teks).replace(/^\s+/, "").indexOf(AWAL_BERSIH) === 0;
  }
  /* Epoch bersih terakhir: waktu penanda [[MG-BERSIH]] paling baru di
     daftar pesan, tidak pernah mundur dari epoch yang sudah tersimpan
     lokal (agar room tetap bersih walau penandanya tidak lagi ikut
     terkirim server, mis. setelah penghapusan fisik). */
  function epochBersih(daftarPesan, epochTersimpan) {
    var epoch = epochTersimpan || 0;
    (daftarPesan || []).forEach(function (m) {
      if (m && adalahPenandaBersih(m.text) && (m.createdAt || 0) > epoch) epoch = m.createdAt;
    });
    return epoch;
  }
  /* Saring pesan room terhadap epoch: penanda itu sendiri tidak pernah
     ditampilkan sebagai bubble, pesan dengan createdAt <= epoch
     dibuang, pesan sesudah epoch dipertahankan. Pesan tanpa createdAt
     (lokal belum terkonfirmasi) dipertahankan karena waktunya tidak
     diketahui; pesan lokal yang waktunya sebelum epoch ikut terbuang. */
  function saringEpochBersih(daftarPesan, epoch) {
    return (daftarPesan || []).filter(function (m) {
      if (!m || adalahPenandaBersih(m.text)) return false;
      if (!epoch || !m.createdAt) return true;
      return m.createdAt > epoch;
    });
  }
  /* Quest yang berasal dari brief sebelum/saat epoch ikut dibuang agar
     brief lama tidak menghidupkannya lagi saat sinkron; id-nya
     dikembalikan untuk ditombstone seperti hapus quest. Quest yang
     dibuat sesudah epoch (termasuk quest lokal baru) dipertahankan,
     begitu juga quest tanpa waktu dibuat yang jelas. Waktu cadangan
     (mis. createdAt pesan [QUEST] di server) dipakai bila dibuat=0. */
  function saringQuestEpoch(daftarQuest, epoch, waktuCadangan) {
    var dipertahankan = [], idTerbuang = [];
    (daftarQuest || []).forEach(function (q) {
      var dibuat = q && q.dibuat ? q.dibuat :
        (waktuCadangan && q ? waktuCadangan[q.id] || 0 : 0);
      if (epoch && dibuat && dibuat <= epoch) { if (q.id) idTerbuang.push(q.id); }
      else if (q) dipertahankan.push(q);
    });
    return { dipertahankan: dipertahankan, idTerbuang: idTerbuang };
  }

  /* Gabungkan pesan room dari server dengan pesan lokal yang belum
     terkonfirmasi server (baru dikirim, POST-nya mungkin belum sampai).
     Salinan server dari pesan lokal dikenali dari pengirim + isi yang sama
     dan waktu berdekatan, dicocokkan satu-satu agar brief kembar yang
     memang dikirim dua kali tidak ikut terhapus. Pesan lokal yang tidak
     ada di server dipertahankan bila masih baru (<24 jam), berupa lampiran
     lokal, atau server sedang kosong; yang lebih tua dianggap sudah
     terhapus di server agar tidak hidup lagi selamanya. */
  function gabungPesan(pesanLokal, pesanServer, idLampiranLokal, sekarang) {
    var server = (pesanServer || []).slice();
    var terpakai = {};
    var lokalSaja = [];
    (pesanLokal || []).forEach(function (m) {
      var cocok = -1;
      for (var i = 0; i < server.length; i++) {
        if (terpakai[i]) continue;
        var s = server[i];
        if (s.sender === m.sender && s.text === m.text &&
            (!s.createdAt || !m.createdAt || Math.abs(s.createdAt - m.createdAt) <= 600000)) {
          cocok = i; break;
        }
      }
      if (cocok >= 0) {
        terpakai[cocok] = true;
        // Pertahankan objek lokal untuk lampiran agar pratinjau berkas
        // di perangkat ini tidak hilang tertimpa salinan server.
        if (idLampiranLokal && idLampiranLokal[m.id]) server[cocok] = m;
      } else if (!server.length || (idLampiranLokal && idLampiranLokal[m.id]) ||
                 !m.createdAt || (sekarang || Date.now()) - m.createdAt < 86400000) {
        lokalSaja.push(m);
      }
    });
    return server.concat(lokalSaja)
      .sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); })
      .slice(-300);
  }
  /* Tanda tangan data hasil sinkron: berubah hanya bila pesan/quest
     benar-benar berubah, agar auto-refresh tidak me-render ulang
     (dan me-restart animasi/scroll) saat tidak ada yang baru. */
  function tandaSinkron(quests, pesan) {
    var q = (quests || []).map(function (x) {
      return [x.id, x.slotId, x.judul, x.deskripsi, x.pemberi, x.prioritas, x.status, x.dibuat, x.diubah].join("~");
    }).sort().join("|");
    var p = (pesan || []).map(function (m) {
      return [m.id, m.sender, m.role, m.kind, m.text, m.createdAt].join("~");
    }).join("|");
    return q + "#" + p;
  }
  /* Jeda percobaan ulang auto-refresh setelah gagal berurutan (detik):
     naik ke 30 lalu mentok 60, tidak pernah lebih cepat dari interval. */
  function jedaGagal(gagalBerturut, intervalDetik) {
    var dasar = 15 * Math.pow(2, Math.max(1, gagalBerturut || 1));
    return Math.min(60, Math.max(intervalDetik || 10, dasar));
  }

  var api = { AWAL_POLLING: AWAL_POLLING, AWAL_SUARA: AWAL_SUARA, AWAL_BERSIH: AWAL_BERSIH,
    STATUS: STATUS, PRIORITAS: PRIORITAS,
    parsePesan: parsePesan, bungkusSaya: bungkusSaya, bungkusLampiran: bungkusLampiran,
    judulDariBrief: judulDariBrief, statusBerikut: statusBerikut, encodeQuest: encodeQuest,
    adalahQuest: adalahQuest, decodeQuest: decodeQuest, hitungSuara: hitungSuara, potong: potong,
    adalahPenandaBersih: adalahPenandaBersih, epochBersih: epochBersih,
    saringEpochBersih: saringEpochBersih, saringQuestEpoch: saringQuestEpoch,
    gabungPesan: gabungPesan, tandaSinkron: tandaSinkron, jedaGagal: jedaGagal };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.MuseLogic = api;
})(typeof window !== "undefined" ? window : globalThis);
