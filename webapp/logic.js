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


  /* Chat pribadi per agent (revisi 6): pesan DM memakai penanda
     [[MG-DM:<slotId>]] di awal teks, dikirim lewat server sinkron yang
     sama. DM tidak tampil di room Muse Talk, hanya di thread agent
     tujuan; balasan agent memakai penanda yang sama dengan sender nama
     agent itu. Epoch bersih [[MG-BERSIH]] berlaku juga untuk DM. */
  var AWAL_DM = "[[MG-DM:";
  function bungkusDM(slotId, isi) {
    return AWAL_DM + String(slotId || "").trim() + "]] " + String(isi || "");
  }
  function parseDM(teks) {
    var s = teks == null ? "" : String(teks);
    if (s.indexOf(AWAL_DM) !== 0) return null;
    var tutup = s.indexOf("]]", AWAL_DM.length);
    if (tutup < 0) return null;
    var slotId = s.slice(AWAL_DM.length, tutup).trim();
    if (!slotId) return null;
    var isi = s.slice(tutup + 2);
    if (isi.charAt(0) === " ") isi = isi.slice(1);
    return { slotId: slotId, isi: isi };
  }
  function adalahDM(teks) { return !!parseDM(teks); }
  function cocokPengirim(slot, pesan) {
    if (!slot || !pesan) return false;
    var pengirim = String(pesan.sender || "").trim().toLowerCase();
    if (!pengirim) return false;
    return pengirim === String(slot.nama || "").trim().toLowerCase() ||
      (!!slot.peran && pengirim === String(slot.peran).trim().toLowerCase());
  }
  /* Last seen agent: aktivitas terakhir yang app ketahui — slot dibuka
     (slot.terakhir), pesan server terakhir dari pengirim yang cocok
     nama/peran slot (termasuk DM balasannya), dan quest terakhir slot
     itu. 0 bila belum ada aktivitas tercatat. */
  function lastSeenAgent(slot, pesan, quests) {
    var maks = (slot && slot.terakhir) || 0;
    (pesan || []).forEach(function (m) {
      if (cocokPengirim(slot, m) && (m.createdAt || 0) > maks) maks = m.createdAt;
    });
    (quests || []).forEach(function (q) {
      if (slot && q.slotId === slot.id) {
        var t = Math.max(q.diubah || 0, q.dibuat || 0);
        if (t > maks) maks = t;
      }
    });
    return maks;
  }
  /* Status turunan jujur dari data yang app punya, bukan klaim online
     real-time: Bekerja bila ada quest Antre/Dikerjakan atau flag
     bekerja; Siap bila sudah masuk dan aktivitas <15 menit; Idle bila
     sudah masuk tapi lebih lama; Belum masuk bila tidak statusMasuk. */
  function statusAgent(slot, quests, lastSeen, sekarang) {
    var aktif = (quests || []).some(function (q) {
      return slot && q.slotId === slot.id &&
        (q.status === "Antre" || q.status === "Dikerjakan");
    });
    if (aktif || (slot && slot.bekerja)) return "Bekerja";
    if (!slot || !slot.statusMasuk) return "Belum masuk";
    var kini = sekarang || Date.now();
    return lastSeen && kini - lastSeen < 15 * 60000 ? "Siap" : "Idle";
  }
  function waktuRelatif(ts, sekarang) {
    if (!ts) return "belum tercatat";
    var selisih = Math.max(0, (sekarang || Date.now()) - ts);
    if (selisih < 60000) return "baru saja";
    var menit = Math.floor(selisih / 60000);
    if (menit < 60) return menit + " mnt lalu";
    var jamN = Math.floor(menit / 60);
    if (jamN < 24) return jamN + " jam lalu";
    return Math.floor(jamN / 24) + " hari lalu";
  }
  /* Estimasi token aktivitas: Muse tidak menyediakan API token per akun
     ke app ini, jadi ini perkiraan kasar dari teks yang app punya
     (pesan agent + DM + quest slot itu), ±4 karakter per token. Bukan
     kuota resmi Muse. */
  function estimasiToken(teks) {
    var s = teks == null ? "" : String(teks);
    return s ? Math.ceil(s.length / 4) : 0;
  }
  function aktivitasToken(slot, pesan, quests, sekarang) {
    var kini = sekarang || Date.now();
    var awalHari = new Date(kini); awalHari.setHours(0, 0, 0, 0);
    var batas = { hariIni: awalHari.getTime(), tujuhHari: kini - 7 * 86400000, total: 0 };
    var hasil = {};
    Object.keys(batas).forEach(function (k) { hasil[k] = { token: 0, pesan: 0, quest: 0 }; });
    function tambah(waktu, token, jenis) {
      Object.keys(batas).forEach(function (k) {
        if ((waktu || 0) >= batas[k]) { hasil[k].token += token; hasil[k][jenis]++; }
      });
    }
    (pesan || []).forEach(function (m) {
      var dm = parseDM(m.text);
      var milik = cocokPengirim(slot, m) || (dm && slot && dm.slotId === slot.id);
      if (!milik || adalahQuest(m.text) || adalahPenandaBersih(m.text)) return;
      tambah(m.createdAt || 0, estimasiToken(dm ? dm.isi : parsePesan(m.text).isi), "pesan");
    });
    (quests || []).forEach(function (q) {
      if (!slot || q.slotId !== slot.id) return;
      tambah(q.diubah || q.dibuat || 0,
        estimasiToken(q.judul) + estimasiToken(q.deskripsi), "quest");
    });
    return hasil;
  }
  function formatDurasi(ms) {
    var menit = Math.max(0, Math.floor((ms || 0) / 60000));
    var hari = Math.floor(menit / 1440), jamN = Math.floor((menit % 1440) / 60), m = menit % 60;
    if (hari) return hari + "h " + jamN + "j " + m + "m";
    if (jamN) return jamN + "j " + m + "m";
    return m + "m";
  }
  function jamDuaDigit(ts) {
    var d = new Date(ts);
    return String(d.getHours()).padStart(2, "0") + "." + String(d.getMinutes()).padStart(2, "0");
  }
  /* Teks sesi login kartu Akun. masukSejak hanya dicatat saat app
     benar-benar mengamati transisi masuk; slot lama yang sudah masuk
     tapi belum tercatat tidak dikarang waktunya. */
  function teksSesi(slot, sekarang) {
    if (!slot || !slot.statusMasuk) return "Sesi login: belum masuk";
    if (!slot.masukSejak) {
      return "Sesi login: belum tercatat — tercatat mulai slot dibuka/ditandai berikutnya";
    }
    var label = slot.masukSumber === "terpantau" ? "terpantau sejak " : "sejak ";
    return "Sesi login: " + label + jamDuaDigit(slot.masukSejak) +
      " • durasi " + formatDurasi((sekarang || Date.now()) - slot.masukSejak);
  }

  /* Parser usage/token resmi Muse (v1.6.4): teks yang dikumpulkan
     proses utama dari dialog Settings > General slot yang sudah login
     (atau halaman subscriptions), plus elemen progressbar/meter.
     Muse melaporkan usage terhadap allowance: persen terpakai dari
     limit utama, waktu reset, dan token tambahan. Fungsi murni dan
     defensif: tanpa pola usage yang jelas hasilnya null — tidak pernah
     mengarang angka. */
  function angkaPersen(s) {
    var v = parseFloat(String(s).replace(",", "."));
    if (!isFinite(v)) return null;
    return Math.round(Math.max(0, Math.min(100, v)) * 10) / 10;
  }
  /* Satuan jumlah token: Bahasa Indonesia rb=ribu, jt=juta, M=miliar
     (blok Penggunaan muse.ai menampilkan mis. "sisa 1 M token" =
     1 miliar); Inggris K/M/B = ribu/juta/miliar. Huruf "M" ambigu,
     jadi dibedakan dari bahasa segmennya (petunjukIndonesia). */
  function jumlahToken(s, petunjukIndonesia) {
    var cocok = /^([\d][\d.,]*)\s*(rb|jt|K|M|B)?$/i.exec(String(s || "").trim());
    if (!cocok) return null;
    var mentah = cocok[1], akhiran = (cocok[2] || "").toLowerCase();
    var nilai;
    if (akhiran) {
      /* "1,5 M" (ID) dan "1.5B" (EN) sama-sama desimal. */
      nilai = parseFloat(mentah.replace(",", "."));
    } else if (/^\d{1,3}([.,]\d{3})+$/.test(mentah)) {
      nilai = parseFloat(mentah.replace(/[.,]/g, ""));
    } else {
      nilai = parseFloat(mentah.replace(",", "."));
    }
    if (!isFinite(nilai)) return null;
    var pengali = 1;
    if (akhiran === "rb" || akhiran === "k") pengali = 1e3;
    else if (akhiran === "jt") pengali = 1e6;
    else if (akhiran === "m") pengali = petunjukIndonesia ? 1e9 : 1e6;
    else if (akhiran === "b") pengali = 1e9;
    return Math.round(nilai * pengali);
  }
  function jenisLimitDari(teks) {
    var t = String(teks || "").toLowerCase();
    var gratis = /\bfree\b|gratis/.test(t);
    var periode = null;
    if (/weekly|mingguan|per minggu|seminggu/.test(t)) periode = "mingguan";
    else if (/monthly|bulanan|per bulan|sebulan/.test(t)) periode = "bulanan";
    else if (/daily|harian|per hari|sehari/.test(t)) periode = "harian";
    if (!periode) return null;
    return (gratis ? "gratis " : "") + periode;
  }
  function parseUsageMuse(teks, meter) {
    var asli = teks == null ? "" : String(teks);
    if (!asli.trim() && !(meter && meter.length)) return null;
    var hasil = { persenTerpakai: null, jenisLimit: null, reset: null,
      tambahan: null, plan: null };

    /* Token tambahan diproses dan dikeluarkan dulu dari teks, agar
       persennya tidak tertukar dengan persen limit utama. */
    var sisaTeks = asli;
    /* Segmen token tambahan mencakup baris berikutnya juga, karena
       keterangan "Tidak pernah kedaluwarsa" ada di baris bawahnya. */
    var mTambahan = /(additional tokens?|extra tokens?|token tambahan|tambahan token)/i.exec(asli);
    if (mTambahan) {
      /* Label dan nilai bisa terpisah beberapa baris di DOM (mis.
         "Token tambahan" lalu "0% digunakan (sisa 1 M token)" lalu
         "Tidak pernah kedaluwarsa"), jadi segmen diambil sampai
         ±700 karakter berikutnya atau judul blok lain. Versi lama
         hanya mengambil satu baris sesudah label sehingga persen/
         kedaluwarsa di baris berikutnya hilang. */
      var awalSegmen = mTambahan.index;
      var akhirSegmen = Math.min(asli.length, awalSegmen + 700);
      var sisaSetelahLabel = asli.slice(awalSegmen + mTambahan[0].length, akhirSegmen);
      var mJudulLain = /\n\s*(penggunaan|usage|paket\s+(?:gratis|power|maximum|plus|pro|premium|ultimate)|upgrade)\b/i
        .exec(sisaSetelahLabel);
      if (mJudulLain) akhirSegmen = awalSegmen + mTambahan[0].length + mJudulLain.index;
      var segmen = asli.slice(awalSegmen, akhirSegmen);
      var tambahan = { persenTerpakai: null, sisaTeks: null, sisaToken: null,
        kedaluwarsa: null };
      var pT = /(\d+(?:[.,]\d+)?)\s*%\s*(?:used|terpakai|digunakan)/i.exec(segmen) ||
        /(?:used|terpakai|digunakan)[^\d%]{0,20}(\d+(?:[.,]\d+)?)\s*%/i.exec(segmen);
      if (pT) tambahan.persenTerpakai = angkaPersen(pT[1]);
      var sisa = /([\d][\d.,]*\s*(?:rb|jt|[KMB])?)\s*(?:tokens?|token)\s*(?:left|remaining)/i.exec(segmen) ||
        /(?:sisa|tersisa)\s*([\d][\d.,]*\s*(?:rb|jt|[KMB])?)\s*(?:tokens?|token)/i.exec(segmen) ||
        /([\d][\d.,]*\s*(?:rb|jt|[KMB])?)\s*(?:tokens?|token)\s*(?:tersisa|sisa)/i.exec(segmen);
      if (sisa) {
        /* Pertahankan satuan aslinya untuk dashboard, mis. "1 M". */
        tambahan.sisaTeks = sisa[1].replace(/\s+/g, " ").trim()
          .replace(/\b(rb|jt)$/i, function (x) { return x.toLowerCase(); })
          .replace(/\b([kmb])$/i, function (x) { return x.toUpperCase(); });
        tambahan.sisaToken = jumlahToken(sisa[1],
          /tambahan|digunakan|sisa|tersisa|kedaluwarsa/i.test(segmen));
      }
      if (/tidak pernah kedaluwarsa|never expires?/i.test(segmen)) {
        tambahan.kedaluwarsa = "tidak pernah kedaluwarsa";
      } else {
        var mKedaluwarsa = /(?:kedaluwarsa|expires?)\s*(?:pada\s+|on\s+)?([^\n;]{3,40})/i.exec(segmen);
        if (mKedaluwarsa && /\d/.test(mKedaluwarsa[1])) {
          tambahan.kedaluwarsa = "kedaluwarsa " + mKedaluwarsa[1].trim();
        }
      }
      if (tambahan.persenTerpakai != null || tambahan.sisaToken != null) hasil.tambahan = tambahan;
      sisaTeks = asli.slice(0, awalSegmen) + "\n" + asli.slice(akhirSegmen);
    }

    /* Persen limit utama: pola EN + ID, hanya dalam konteks
       limit/usage/token agar persen lain di halaman tidak terbaca. */
    var polaUtama = [
      /* Blok Penggunaan ID: "Paket gratis  75% digunakan". */
      /paket\s+(?:gratis|power|maximum|plus|pro|premium|ultimate)\b[^%]{0,60}?(\d+(?:[.,]\d+)?)\s*%\s*(?:digunakan|terpakai)/i,
      /(\d+(?:[.,]\d+)?)\s*%\s*(?:of\s+)?(?:the\s+|your\s+)?((?:free\s+)?(?:weekly|monthly|daily)\s+)?(?:limit|allowance)/i,
      /(\d+(?:[.,]\d+)?)\s*%\s*(?:dari\s+)?(?:batas|kuota)\s+((?:mingguan|bulanan|harian)(?:\s+gratis)?)?/i,
      /(?:limit|allowance|usage|batas|kuota|penggunaan)[^\n%]{0,60}?(\d+(?:[.,]\d+)?)\s*%\s*(?:used|terpakai|digunakan)?/i,
      /(\d+(?:[.,]\d+)?)\s*%\s*(?:used|terpakai|digunakan)\b/i
    ];
    for (var i = 0; i < polaUtama.length && hasil.persenTerpakai == null; i++) {
      var m = polaUtama[i].exec(sisaTeks);
      if (m) {
        hasil.persenTerpakai = angkaPersen(m[1]);
        if (m[2]) hasil.jenisLimit = jenisLimitDari(m[2]);
      }
    }
    /* Varian "sisa persen": 27% left of weekly limit -> terpakai 73%. */
    if (hasil.persenTerpakai == null) {
      var mSisa = /(\d+(?:[.,]\d+)?)\s*%\s*(?:left|remaining|tersisa|sisa)\b[^\n]{0,40}?(limit|allowance|batas|kuota)/i.exec(sisaTeks) ||
        /(?:limit|allowance|batas|kuota)[^\n%]{0,40}?(\d+(?:[.,]\d+)?)\s*%\s*(?:left|remaining|tersisa|sisa)\b/i.exec(sisaTeks);
      if (mSisa) hasil.persenTerpakai = angkaPersen(100 - parseFloat(mSisa[1].replace(",", ".")));
    }
    /* Cadangan elemen progressbar/meter yang konteksnya usage/limit
       (bukan token tambahan). */
    if (hasil.persenTerpakai == null && meter && meter.length) {
      for (var j = 0; j < meter.length; j++) {
        var mt = meter[j] || {};
        var konteks = String(mt.teksSekitar || "");
        if (/additional|tambahan/i.test(konteks)) continue;
        if (!/limit|usage|allowance|batas|kuota|penggunaan|token/i.test(konteks)) continue;
        var now = parseFloat(mt.now), min = parseFloat(mt.min), max = parseFloat(mt.max);
        if (!isFinite(now)) continue;
        if (!isFinite(min)) min = 0;
        if (!isFinite(max) || max <= min) max = 100;
        hasil.persenTerpakai = angkaPersen((now - min) / (max - min) * 100);
        if (!hasil.jenisLimit) hasil.jenisLimit = jenisLimitDari(konteks);
        break;
      }
    }
    if (!hasil.jenisLimit) {
      var mJenis = /(free\s+)?(weekly|monthly|daily)\s+(?:limit|allowance|usage)/i.exec(sisaTeks) ||
        /(?:batas|penggunaan)\s+(mingguan|bulanan|harian)(\s+gratis)?/i.exec(sisaTeks);
      if (mJenis) hasil.jenisLimit = jenisLimitDari(mJenis[0]);
    }

    /* Waktu reset: wajib mengandung angka agar label kosong tidak
       terbaca sebagai tanggal. */
    var polaReset = [
      /(?:weekly|monthly|daily)?\s*limit\s+resets?\s+(?:on\s+)?([^\n;]{3,60})/i,
      /resets?\s+(?:on\s+)?((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2}[^\n.;]{0,40})/i,
      /(?:batas\s+(?:mingguan|bulanan|harian)(?:\s+gratis)?\s+)?(?:reset|diatur ulang|berakhir)\s*(?:pada\s+|tanggal\s+|:\s*)?([^\n;]{3,60})/i
    ];
    for (var k = 0; k < polaReset.length && !hasil.reset; k++) {
      var mR = polaReset[k].exec(sisaTeks);
      if (mR && /\d/.test(mR[1])) {
        hasil.reset = mR[1].replace(/\s+/g, " ").trim()
          .replace(/\s+(and|dan)\s+.*$/i, "").slice(0, 60);
      }
    }

    /* Plan hanya bila teksnya eksplisit, tidak ditebak dari limit.
       Tampilan ID "Paket gratis" dipertahankan apa adanya. */
    var mPaket = /paket\s+(gratis|power|maximum|plus|pro|premium|ultimate)\b/i.exec(asli);
    if (mPaket) {
      var namaPaket = mPaket[1].toLowerCase();
      hasil.plan = "Paket " + (namaPaket === "gratis" ? "gratis" :
        namaPaket.charAt(0).toUpperCase() + namaPaket.slice(1));
    } else {
      var mPlan = /(?:current plan|your plan|plan|berlangganan)\s*[:\-]?\s*(free|power|maximum|plus|pro|premium|ultimate)\b/i.exec(asli) ||
        /\b(free|power|maximum|plus|pro|premium|ultimate)\s+plan\b/i.exec(asli);
      if (mPlan) {
        var namaPlan = mPlan[1].toLowerCase();
        hasil.plan = namaPlan.charAt(0).toUpperCase() + namaPlan.slice(1);
      }
    }

    if (hasil.persenTerpakai == null && !hasil.tambahan) return null;
    return hasil;
  }

  /* Jumlah angka token dari usage terbaca (v1.6.4). Muse hanya
     melaporkan persen untuk limit utama, jadi angka limit utama
     diturunkan dari jatah mingguan paket dan SELALU perkiraan
     (persen Muse dibulatkan; jatah Gratis ±100 juta/minggu tidak
     dicetak resmi Meta, Power 500 juta dan Maximum 3 miliar resmi
     di Help Center Meta). Plan tak dikenal/tak terbaca -> utama
     null, dashboard menampilkan persen saja, tidak mengarang total.
     Token tambahan: total diturunkan dari sisa yang dilaporkan
     Muse dan persennya; bila tidak bisa diturunkan, hanya sisa
     yang diketahui yang dikembalikan. */
  var JATAH_MINGGUAN = { gratis: 100000000, power: 500000000,
    maximum: 3000000000 };
  function angkaTokenUsage(usage) {
    if (!usage) return null;
    var utama = null, tambahan = null;
    var plan = String(usage.plan || "").toLowerCase();
    var kunci = /\b(gratis|free)\b/.test(plan) ? "gratis"
      : /\bpower\b/.test(plan) ? "power"
      : /\bmaximum\b/.test(plan) ? "maximum" : null;
    if (kunci && usage.persenTerpakai != null && isFinite(usage.persenTerpakai)) {
      var total = JATAH_MINGGUAN[kunci];
      var persen = Math.max(0, Math.min(100, usage.persenTerpakai));
      var terpakai = Math.round(persen / 100 * total);
      utama = { paket: kunci, total: total, terpakai: terpakai,
        sisa: total - terpakai, perkiraan: true };
    }
    var t = usage.tambahan;
    if (t && t.sisaToken != null && isFinite(t.sisaToken)) {
      var sisaTambahan = Math.max(0, Math.round(t.sisaToken));
      tambahan = { total: null, terpakai: null, sisa: sisaTambahan,
        perkiraan: false };
      if (t.persenTerpakai != null && isFinite(t.persenTerpakai) &&
          t.persenTerpakai < 100) {
        var persenT = Math.max(0, t.persenTerpakai);
        tambahan.total = Math.round(sisaTambahan / (1 - persenT / 100));
        tambahan.terpakai = tambahan.total - sisaTambahan;
        tambahan.perkiraan = persenT > 0;
      }
    }
    if (!utama && !tambahan) return null;
    return { utama: utama, tambahan: tambahan };
  }

  var api = { AWAL_POLLING: AWAL_POLLING, AWAL_SUARA: AWAL_SUARA, AWAL_BERSIH: AWAL_BERSIH,
    STATUS: STATUS, PRIORITAS: PRIORITAS,
    parsePesan: parsePesan, bungkusSaya: bungkusSaya, bungkusLampiran: bungkusLampiran,
    judulDariBrief: judulDariBrief, statusBerikut: statusBerikut, encodeQuest: encodeQuest,
    adalahQuest: adalahQuest, decodeQuest: decodeQuest, hitungSuara: hitungSuara, potong: potong,
    adalahPenandaBersih: adalahPenandaBersih, epochBersih: epochBersih,
    saringEpochBersih: saringEpochBersih, saringQuestEpoch: saringQuestEpoch,
    gabungPesan: gabungPesan, tandaSinkron: tandaSinkron, jedaGagal: jedaGagal,
    AWAL_DM: AWAL_DM, bungkusDM: bungkusDM, parseDM: parseDM, adalahDM: adalahDM,
    cocokPengirim: cocokPengirim, lastSeenAgent: lastSeenAgent, statusAgent: statusAgent,
    waktuRelatif: waktuRelatif, estimasiToken: estimasiToken, aktivitasToken: aktivitasToken,
    formatDurasi: formatDurasi, teksSesi: teksSesi, parseUsageMuse: parseUsageMuse,
    angkaTokenUsage: angkaTokenUsage };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.MuseLogic = api;
})(typeof window !== "undefined" ? window : globalThis);
