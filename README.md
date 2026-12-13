# Muse Galaxy

Muse Galaxy adalah aplikasi desktop Windows berbasis Electron yang
membungkus webapp Muse Galaxy. Tiap slot akun dibuka di jendela terpisah
dengan partisi sesi sendiri, sehingga sesi login tiap akun terisolasi.

## Build Windows dengan GitHub Actions

Workflow **Build Muse Galaxy Windows** berjalan otomatis pada push ke
branch `main` yang mengubah `webapp/`, `windows/`, atau workflow itu
sendiri. Workflow juga dapat dijalankan manual dari tab **Actions**.

Hasilnya berupa artifact berisi:

- installer NSIS `Muse Galaxy Setup <versi>.exe`
- versi portable `Muse-Galaxy-Portable-<versi>.exe`

Artifact tersimpan selama 30 hari.

## Struktur

- `webapp/` — antarmuka dan logika aplikasi
- `windows/` — pembungkus Electron dan konfigurasi electron-builder
- `.github/workflows/build-windows.yml` — workflow build Windows

Aset biner seperti ikon, logo, dan wallpaper disimpan sebagai file
`.b64` di repo ini dan dipulihkan otomatis oleh workflow sebelum build.

Panduan lengkap ada di `windows/PANDUAN-WINDOWS.md`.

Login hanya dilakukan pengguna di halaman resmi muse.ai. Aplikasi ini
tidak menyimpan kata sandi, token, atau kode verifikasi Muse.

## Hapus history chat Muse Talk

Menu room Muse Talk punya **Hapus semua history chat**. Aplikasi
mencoba penghapusan fisik di server dulu lewat `DELETE /api/messages`.
Bila server belum mendukung endpoint itu, aplikasi memposting penanda
`[[MG-BERSIH]]` ke room sebagai epoch bersih: semua perangkat Muse
Galaxy yang sinkron menyembunyikan pesan, brief, dan quest dari
sebelum penanda terakhir, dan epoch itu disimpan persisten di tiap
perangkat. History lama dalam keadaan itu belum terhapus fisik dari
server, hanya tidak ditampilkan lagi oleh aplikasi.

Agar penghapusan fisik benar-benar terjadi, tambahkan rute berikut ke
aplikasi Flask server sinkronisasi (mis. di PythonAnywhere). Contoh ini
generik: sesuaikan nama variabel/fungsi penyimpanan pesan dan variabel
token dengan kode servermu sendiri.

```python
@app.route("/api/messages", methods=["DELETE"])
def hapus_semua_pesan():
    # Cek token yang sama seperti rute /api/messages lainnya.
    if request.headers.get("X-Access-Token") != TOKEN_SERVER_ANDA:
        return jsonify({"error": "token tidak valid"}), 401
    # TODO sesuaikan dengan penyimpanan pesanmu, misalnya:
    #   jumlah = len(PESAN); PESAN.clear(); simpan_pesan()
    # atau bila memakai berkas/database, kosongkan tabel/berkas pesan
    # dengan cara yang sama seperti saat pesan disimpan.
    jumlah = 0  # ganti dengan jumlah pesan sebelum dikosongkan
    return jsonify({"ok": True, "terhapus": jumlah})
```

Setelah rute itu terpasang dan server di-reload, tombol hapus history
akan menghapus pesan secara fisik dari server dan aplikasi menampilkan
konfirmasi "History chat terhapus dari server."


## Menu Agent dan protokol DM (revisi 6)

Menu **Agent** menampilkan semua slot dengan avatar, status turunan
(Bekerja bila ada quest Antre/Dikerjakan, Siap bila sudah masuk dan
aktivitas terakhir <15 menit, Idle bila sudah masuk tapi lebih lama,
Belum masuk), dan last seen (aktivitas terakhir yang aplikasi ketahui:
slot dibuka, pesan terakhir pengirim itu, atau quest terakhirnya).

Klik agent membuka chat pribadi terpisah. Pesan pribadi dikirim lewat
server sinkron yang sama dengan penanda di awal teks:

```
[[MG-DM:<slotId>]] isi pesan
```

Contoh balasan agent: `POST /api/messages` dengan `sender` nama agent
itu, `role` perannya, `kind` `pesan`, dan `text` diawali penanda yang
sama persis, misalnya `[[MG-DM:slot123]] Siap, tuan.`. Pesan DM tidak
ditampilkan di room Muse Talk, hanya di thread agent tujuan. Epoch
bersih `[[MG-BERSIH]]` berlaku juga untuk DM. Tanpa server terkonfigurasi,
DM hanya tersimpan lokal di perangkat ini.

## Menu Token (revisi 6)

Dashboard monitoring token per agent dan total. Muse tidak menyediakan
API token per akun ke aplikasi ini, jadi angka otomatis adalah
**estimasi aktivitas** dari pesan dan quest yang aplikasi punya
(±4 karakter per token) untuk hari ini, 7 hari, dan total — bukan kuota
resmi Muse. Batas token, token terpakai, dan tanggal reset dapat diisi
manual per slot lewat Edit slot di menu Akun (dari halaman usage Muse);
dashboard lalu menampilkan progress bar persen dan sisa.

## Sesi login di menu Akun (revisi 6)

Tiap kartu slot menampilkan sesi login: sejak kapan dan durasinya,
berdetak tiap menit. Waktu dicatat saat slot ditandai sudah masuk di
Edit slot, saat avatar akun terdeteksi, atau saat slot dibuka dalam
keadaan sudah masuk (dua yang terakhir berlabel "terpantau sejak",
karena itu waktu observasi aplikasi, bukan waktu login persis). Reset
slot atau menandai belum masuk membersihkan sesi. Slot lama yang sudah
masuk tapi belum tercatat ditampilkan "belum tercatat" tanpa waktu
karangan.

## Riwayat versi

- **1.6.0** — revisi besar keenam: menu Agent (chat pribadi per agent dengan penanda DM `[[MG-DM:<slotId>]]`, status, last seen, avatar, badge belum dibaca), menu Token (dashboard estimasi token aktivitas + batas/pemakaian manual per slot), dan sesi login tiap agent di menu Akun.
- **1.5.0** — revisi besar kelima: hapus semua history chat Muse Talk dari menu room, dengan percobaan `DELETE /api/messages` ke server dan fallback penanda bersih `[[MG-BERSIH]]` sebagai epoch yang menyembunyikan pesan/brief/quest lama di semua perangkat yang sinkron.
- **1.4.1** — patch avatar: pemindai avatar slot diperkuat dengan fallback tangkapan elemen, avatar manual per slot, dan avatar Omega bawaan untuk slot Mastermind/Omega serta bubble pengirim Omega.
- **1.4.0** — empat revisi besar: (1) tombol hapus semua quest, (2) avatar slot terintegrasi dari web app masing-masing, (3) Omega masuk room Muse Talk lewat server sinkronisasi, (4) auto-refresh Muse Talk/brief/quest dari server.
- **1.0.0** — rilis Windows pertama (installer NSIS + portable via GitHub Actions).

Skema kenaikan versi: revisi/fitur besar menaikkan angka tengah (1.5.0, 1.6.0, dst), perbaikan kecil menaikkan angka terakhir (1.5.1, 1.5.2, dst).
