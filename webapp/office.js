/* Office Muse Galaxy web — kantor galaksi isometrik Canvas ringan.
   Kamera: roda mouse zoom, pinch zoom, drag pan, ketuk karakter detail. */
(function (global) {
  "use strict";
  var canvas = null, ctx = null, jalan = false, raf = 0;
  var kamera = { x: 0, y: 0, zoom: 1 };
  var slotData = [], questAktif = {}, bintang = [];
  var seret = null, cubit = null, karakterLayar = [];
  var onPilih = null;
  /* Cache gambar avatar per src: satu Image untuk tiap avatar yang
     sedang dipakai, tidak dibuat ulang tiap frame. Entri yang sudah
     tidak dipakai slot mana pun dibuang saat data diperbarui. */
  var cacheAvatar = {};

  function ambilAvatar(src) {
    if (!src || typeof src !== "string") return null;
    var entri = cacheAvatar[src];
    if (!entri) {
      entri = { img: new Image(), siap: false, gagal: false };
      cacheAvatar[src] = entri;
      entri.img.onload = function () { entri.siap = true; };
      entri.img.onerror = function () { entri.gagal = true; entri.siap = false; };
      try { entri.img.src = src; } catch (e) { entri.gagal = true; }
      if (entri.img.complete && entri.img.naturalWidth > 0) entri.siap = true;
    }
    return entri.siap && !entri.gagal ? entri.img : null;
  }
  function siapkanAvatar(slots) {
    var dipakai = {};
    (slots || []).forEach(function (s) {
      if (s && s.avatarSrc) { dipakai[s.avatarSrc] = true; ambilAvatar(s.avatarSrc); }
    });
    Object.keys(cacheAvatar).forEach(function (src) {
      if (!dipakai[src]) delete cacheAvatar[src];
    });
  }

  for (var i = 0; i < 130; i++) bintang.push({ x: Math.random(), y: Math.random() * 0.7, r: Math.random() * 1.6 + 0.4, f: Math.random() * 6.28 });

  function iso(x, y, z) { return { x: (x - y) * 0.866, y: (x + y) * 0.5 - (z || 0) }; }
  function keLayar(p, w, h) {
    return { x: w / 2 + (p.x + kamera.x) * kamera.zoom, y: h * 0.34 + (p.y + kamera.y) * kamera.zoom };
  }
  function poligon(titik, isi, garis) {
    ctx.beginPath();
    titik.forEach(function (p, idx) { idx ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); });
    ctx.closePath();
    if (isi) { ctx.fillStyle = isi; ctx.fill(); }
    if (garis) { ctx.strokeStyle = garis; ctx.lineWidth = 1.2; ctx.stroke(); }
  }
  function kotakIso(x, y, z, dx, dy, dz, warnaAtas, warnaKiri, warnaKanan, w, h) {
    var a = keLayar(iso(x, y, z + dz), w, h), b = keLayar(iso(x + dx, y, z + dz), w, h),
        c = keLayar(iso(x + dx, y + dy, z + dz), w, h), d = keLayar(iso(x, y + dy, z + dz), w, h);
    var b2 = keLayar(iso(x + dx, y, z), w, h), c2 = keLayar(iso(x + dx, y + dy, z), w, h),
        d2 = keLayar(iso(x, y + dy, z), w, h);
    poligon([d, c, c2, d2], warnaKiri, "rgba(255,255,255,.14)");
    poligon([b, c, c2, b2], warnaKanan, "rgba(255,255,255,.14)");
    poligon([a, b, c, d], warnaAtas, "rgba(167,139,250,.55)");
  }
  function gelap(hex, f) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.round(((n >> 16) & 255) * f), g = Math.round(((n >> 8) & 255) * f), b = Math.round((n & 255) * f);
    return "rgb(" + r + "," + g + "," + b + ")";
  }

  function gambar(t) {
    if (!jalan) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== w * dpr) { canvas.width = w * dpr; canvas.height = h * dpr; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    /* bintang + planet bercincin */
    bintang.forEach(function (b) {
      ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(t / 900 + b.f));
      ctx.fillStyle = "#e0e7ff"; ctx.beginPath(); ctx.arc(b.x * w, b.y * h, b.r, 0, 6.29); ctx.fill();
    });
    ctx.globalAlpha = 1;
    var px = w * 0.84, py = h * 0.16, pr = 34 * kamera.zoom;
    var grad = ctx.createRadialGradient(px - pr * .4, py - pr * .4, pr * .2, px, py, pr);
    grad.addColorStop(0, "#f0abfc"); grad.addColorStop(.6, "#7c3aed"); grad.addColorStop(1, "#1e1b4b");
    ctx.fillStyle = grad; ctx.beginPath(); ctx.arc(px, py, pr, 0, 6.29); ctx.fill();
    ctx.strokeStyle = "rgba(34,211,238,.75)"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(px, py, pr * 1.7, pr * .42, -0.35, 0, 6.29); ctx.stroke();

    /* platform lantai */
    var n = Math.max(slotData.length, 1);
    var kolom = Math.ceil(Math.sqrt(n)), baris = Math.ceil(n / kolom);
    var L = kolom * 150 + 90, P = baris * 150 + 90;
    kotakIso(-L / 2, -P / 2, -26, L, P, 26, "rgba(49,38,110,.92)", "rgba(24,18,64,.95)", "rgba(35,26,86,.95)", w, h);
    ctx.strokeStyle = "rgba(34,211,238,.22)"; ctx.lineWidth = 1;
    for (var gx = -L / 2; gx <= L / 2; gx += 75) {
      var p1 = keLayar(iso(gx, -P / 2, 0), w, h), p2 = keLayar(iso(gx, P / 2, 0), w, h);
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
    }
    for (var gy = -P / 2; gy <= P / 2; gy += 75) {
      var q1 = keLayar(iso(-L / 2, gy, 0), w, h), q2 = keLayar(iso(L / 2, gy, 0), w, h);
      ctx.beginPath(); ctx.moveTo(q1.x, q1.y); ctx.lineTo(q2.x, q2.y); ctx.stroke();
    }

    /* meja + karakter, urut belakang ke depan */
    karakterLayar = [];
    var urut = slotData.map(function (s, idx) { return { s: s, idx: idx }; }).sort(function (a, b) { return a.idx - b.idx; });
    urut.forEach(function (item) {
      var idx = item.idx, s = item.s;
      var cx = -L / 2 + 105 + (idx % kolom) * 150, cy = -P / 2 + 105 + Math.floor(idx / kolom) * 150;
      var masuk = s.statusMasuk, bekerja = s.bekerja;
      var goyang = masuk ? Math.sin(t / 420 + idx * 1.7) * (bekerja ? 2.2 : 4.5) : 0;
      var jalanKecil = masuk && !bekerja ? Math.sin(t / 1600 + idx * 2.3) * 14 : 0;

      /* alas berpendar saat bekerja */
      if (bekerja) {
        var alas = keLayar(iso(cx, cy, 1), w, h);
        ctx.fillStyle = "rgba(34,211,238," + (0.22 + 0.14 * Math.sin(t / 300)) + ")";
        ctx.beginPath(); ctx.ellipse(alas.x, alas.y, 62 * kamera.zoom, 30 * kamera.zoom, 0, 0, 6.29); ctx.fill();
      }
      /* meja + monitor hologram */
      kotakIso(cx - 46, cy + 16, 0, 92, 40, 34, masuk ? "#3b2d7a" : "#241d4d", "#1c1547", "#2a2060", w, h);
      var mon = keLayar(iso(cx, cy + 30, 86), w, h);
      ctx.fillStyle = masuk ? "rgba(34,211,238,.20)" : "rgba(100,116,139,.16)";
      ctx.strokeStyle = masuk ? "rgba(34,211,238,.85)" : "rgba(148,163,184,.4)";
      var mw = 64 * kamera.zoom, mh = 42 * kamera.zoom;
      ctx.beginPath(); ctx.roundRect(mon.x - mw / 2, mon.y - mh, mw, mh, 7); ctx.fill(); ctx.stroke();
      if (masuk) {
        ctx.strokeStyle = "rgba(165,243,252,.8)"; ctx.lineWidth = 2;
        for (var ln = 0; ln < 3; ln++) {
          var ly = mon.y - mh + 11 * kamera.zoom + ln * 11 * kamera.zoom;
          var lebar = mw * (0.35 + 0.5 * Math.abs(Math.sin(t / 700 + idx + ln * 2)));
          ctx.beginPath(); ctx.moveTo(mon.x - mw / 2 + 8 * kamera.zoom, ly);
          ctx.lineTo(mon.x - mw / 2 + 8 * kamera.zoom + lebar, ly); ctx.stroke();
        }
      }

      /* karakter */
      var pos = keLayar(iso(cx + jalanKecil, cy - 8, 0), w, h);
      var skala = kamera.zoom;
      if (!masuk) {
        ctx.globalAlpha = 0.4;
        kotakIso(cx - 20, cy - 26, 0, 40, 34, 44, "#334155", "#1e293b", "#273449", w, h);
        ctx.globalAlpha = 1;
      } else {
        /* badan */
        kotakIso(cx + jalanKecil - 19, cy - 24, 8 + goyang * .3, 38, 30, 52,
          s.warna, gelap(s.warna, .55), gelap(s.warna, .75), w, h);
        /* kepala bola 3D: avatar slot yang sama dengan menu lain
           (manual > hasil pindai > Omega bawaan untuk Mastermind),
           dipotong lingkaran; huruf awal hanya fallback bila slot
           tidak punya avatar atau gambarnya belum termuat/gagal. */
        var kepala = keLayar(iso(cx + jalanKecil, cy - 9, 96 + goyang), w, h);
        var kr = 27 * skala;
        var kg = ctx.createRadialGradient(kepala.x - kr * .4, kepala.y - kr * .45, kr * .15, kepala.x, kepala.y, kr);
        kg.addColorStop(0, "#ffffff"); kg.addColorStop(.35, s.warna); kg.addColorStop(1, gelap(s.warna, .45));
        ctx.fillStyle = kg; ctx.beginPath(); ctx.arc(kepala.x, kepala.y, kr, 0, 6.29); ctx.fill();
        var fotoKepala = ambilAvatar(s.avatarSrc);
        if (fotoKepala) {
          try {
            ctx.save();
            ctx.beginPath(); ctx.arc(kepala.x, kepala.y, kr, 0, 6.29); ctx.clip();
            var skalaFoto = Math.max((kr * 2) / fotoKepala.naturalWidth,
              (kr * 2) / fotoKepala.naturalHeight);
            var lebarFoto = fotoKepala.naturalWidth * skalaFoto;
            var tinggiFoto = fotoKepala.naturalHeight * skalaFoto;
            ctx.drawImage(fotoKepala, kepala.x - lebarFoto / 2,
              kepala.y - tinggiFoto / 2, lebarFoto, tinggiFoto);
            /* highlight + bayangan bawah ringan agar tetap terasa bola */
            var hg = ctx.createRadialGradient(kepala.x - kr * .42, kepala.y - kr * .48, kr * .08,
              kepala.x, kepala.y, kr * 1.05);
            hg.addColorStop(0, "rgba(255,255,255,.34)");
            hg.addColorStop(.45, "rgba(255,255,255,0)");
            hg.addColorStop(1, "rgba(0,0,0,.20)");
            ctx.fillStyle = hg; ctx.fillRect(kepala.x - kr, kepala.y - kr, kr * 2, kr * 2);
            ctx.restore();
          } catch (e) {
            try { ctx.restore(); } catch (e2) { /* abaikan */ }
            fotoKepala = null;
          }
        }
        ctx.strokeStyle = "rgba(255,255,255,.65)"; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(kepala.x, kepala.y, kr, 0, 6.29); ctx.stroke();
        if (!fotoKepala) {
          ctx.fillStyle = "#fff"; ctx.font = "800 " + Math.round(24 * skala) + "px 'Segoe UI',sans-serif";
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText((s.nama || "?").charAt(0).toUpperCase(), kepala.x, kepala.y + 1);
        }
        /* antena status */
        var ax = kepala.x, ay = kepala.y - kr - 12 * skala;
        ctx.strokeStyle = "rgba(255,255,255,.7)"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(kepala.x, kepala.y - kr + 3); ctx.lineTo(ax, ay); ctx.stroke();
        ctx.fillStyle = bekerja ? (Math.sin(t / 240) > 0 ? "#fbbf24" : "#f59e0b") : "#34d399";
        ctx.beginPath(); ctx.arc(ax, ay, 5.5 * skala, 0, 6.29); ctx.fill();
        /* tangan mengetik / melambai */
        ctx.strokeStyle = gelap(s.warna, .8); ctx.lineWidth = 7 * skala; ctx.lineCap = "round";
        var bahuY = pos.y - 52 * skala + goyang;
        if (bekerja) {
          ctx.beginPath(); ctx.moveTo(pos.x - 20 * skala, bahuY);
          ctx.lineTo(pos.x - 12 * skala, bahuY + 22 * skala + Math.sin(t / 130 + idx) * 4 * skala); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(pos.x + 20 * skala, bahuY);
          ctx.lineTo(pos.x + 12 * skala, bahuY + 22 * skala + Math.cos(t / 130 + idx) * 4 * skala); ctx.stroke();
        } else {
          var lambaian = Math.sin(t / 380 + idx * 2) * 12 * skala;
          ctx.beginPath(); ctx.moveTo(pos.x + 20 * skala, bahuY);
          ctx.lineTo(pos.x + 34 * skala + lambaian, bahuY - 26 * skala); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(pos.x - 20 * skala, bahuY);
          ctx.lineTo(pos.x - 28 * skala, bahuY + 24 * skala); ctx.stroke();
        }
        karakterLayar.push({ id: s.id, x: kepala.x, y: kepala.y, r: Math.max(kr + 14, 34) });
      }

      /* nama + badge peran + gelembung quest */
      var label = keLayar(iso(cx + jalanKecil, cy - 9, 150 + goyang), w, h);
      ctx.font = "700 " + Math.round(15 * skala) + "px 'Segoe UI',sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillStyle = masuk ? "#fff" : "rgba(203,213,225,.65)";
      ctx.shadowColor = "rgba(0,0,0,.7)"; ctx.shadowBlur = 6;
      ctx.fillText(s.nama + (s.peran ? "  •  " + s.peran : ""), label.x, label.y);
      ctx.shadowBlur = 0;
      var q = questAktif[s.id];
      var teksGelembung = !masuk ? "Belum masuk" : (q ? "⚔ " + q : (bekerja ? "Bekerja…" : "Siap menerima brief"));
      ctx.font = Math.round(12 * skala) + "px 'Segoe UI',sans-serif";
      var tw = ctx.measureText(teksGelembung).width + 22 * skala;
      var bx = label.x - tw / 2, by = label.y - 34 * skala;
      ctx.fillStyle = "rgba(16,12,44,.82)"; ctx.strokeStyle = "rgba(167,139,250,.6)"; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.roundRect(bx, by, tw, 24 * skala, 12 * skala); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#e0e7ff"; ctx.fillText(teksGelembung, label.x, by + 12 * skala);
    });

    if (!slotData.length) {
      ctx.fillStyle = "rgba(226,232,255,.85)"; ctx.font = "600 17px 'Segoe UI',sans-serif"; ctx.textAlign = "center";
      ctx.fillText("Belum ada slot. Tambah slot di menu Akun, kantornya langsung terisi.", w / 2, h / 2);
    }
    raf = requestAnimationFrame(gambar);
  }

  function pasangInteraksi() {
    canvas.addEventListener("wheel", function (e) {
      e.preventDefault();
      var faktor = e.deltaY < 0 ? 1.12 : 0.89;
      kamera.zoom = Math.max(0.35, Math.min(3.2, kamera.zoom * faktor));
    }, { passive: false });
    canvas.addEventListener("pointerdown", function (e) {
      canvas.setPointerCapture(e.pointerId);
      if (cubit) return;
      seret = { x: e.clientX, y: e.clientY, kx: kamera.x, ky: kamera.y, gerak: 0 };
    });
    canvas.addEventListener("pointermove", function (e) {
      if (!seret || cubit) return;
      var dx = e.clientX - seret.x, dy = e.clientY - seret.y;
      seret.gerak = Math.max(seret.gerak, Math.abs(dx) + Math.abs(dy));
      kamera.x = seret.kx + dx / kamera.zoom; kamera.y = seret.ky + dy / kamera.zoom;
    });
    canvas.addEventListener("pointerup", function (e) {
      if (seret && seret.gerak < 6 && onPilih) {
        var r = canvas.getBoundingClientRect();
        var mx = e.clientX - r.left, my = e.clientY - r.top;
        for (var i = karakterLayar.length - 1; i >= 0; i--) {
          var k = karakterLayar[i];
          if ((mx - k.x) * (mx - k.x) + (my - k.y) * (my - k.y) <= k.r * k.r) { onPilih(k.id); break; }
        }
      }
      seret = null;
    });
    var sentuh = {};
    canvas.addEventListener("touchstart", function (e) {
      for (var i = 0; i < e.changedTouches.length; i++) {
        var t = e.changedTouches[i]; sentuh[t.identifier] = { x: t.clientX, y: t.clientY };
      }
      var ids = Object.keys(sentuh);
      if (ids.length === 2) {
        var a = sentuh[ids[0]], b = sentuh[ids[1]];
        cubit = { jarak: Math.hypot(a.x - b.x, a.y - b.y), zoom: kamera.zoom };
        seret = null;
      }
    }, { passive: true });
    canvas.addEventListener("touchmove", function (e) {
      for (var i = 0; i < e.changedTouches.length; i++) {
        var t = e.changedTouches[i]; sentuh[t.identifier] = { x: t.clientX, y: t.clientY };
      }
      var ids = Object.keys(sentuh);
      if (cubit && ids.length === 2) {
        e.preventDefault();
        var a = sentuh[ids[0]], b = sentuh[ids[1]];
        var jarak = Math.hypot(a.x - b.x, a.y - b.y);
        kamera.zoom = Math.max(0.35, Math.min(3.2, cubit.zoom * jarak / Math.max(cubit.jarak, 1)));
      }
    }, { passive: false });
    function lepas(e) {
      for (var i = 0; i < e.changedTouches.length; i++) delete sentuh[e.changedTouches[i].identifier];
      if (Object.keys(sentuh).length < 2) cubit = null;
    }
    canvas.addEventListener("touchend", lepas); canvas.addEventListener("touchcancel", lepas);
  }

  global.MuseOffice = {
    mulai: function (el, pilih) {
      canvas = el; ctx = canvas.getContext("2d"); onPilih = pilih;
      if (!canvas.dataset.terpasang) { pasangInteraksi(); canvas.dataset.terpasang = "1"; }
      if (!jalan) { jalan = true; raf = requestAnimationFrame(gambar); }
    },
    berhenti: function () { jalan = false; cancelAnimationFrame(raf); },
    data: function (slots, quest) {
      slotData = slots || []; questAktif = quest || {};
      /* Muat avatar lebih awal + buang cache yang tak terpakai, agar
         perubahan avatar (pindai/manual/hapus/reset) langsung
         tercermin di kepala karakter tanpa restart. */
      siapkanAvatar(slotData);
    },
    resetKamera: function () { kamera = { x: 0, y: 0, zoom: 1 }; }
  };
})(window);
