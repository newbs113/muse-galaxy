# Panduan Muse Galaxy untuk Windows

Muse Galaxy Windows adalah aplikasi desktop Electron yang membungkus webapp
yang sama dengan versi browser (`../webapp/`). Keunggulannya dibanding
browser biasa: **tiap slot akun dibuka di jendela terpisah dengan partisi
sesi sendiri** (`persist:slot-<id>`), jadi login tiap akun Muse terisolasi
seperti di aplikasi Android. Login tetap hanya olehmu di halaman resmi
muse.ai; aplikasi tidak menyimpan kata sandi/token/kode verifikasi Muse.

> Status: proyek ini **siap build**. File `.exe` dapat dibuat otomatis
> dengan GitHub Actions, atau manual di Windows mengikuti langkah di bawah.

## Build otomatis dengan GitHub Actions

Workflow `.github/workflows/build-windows.yml` berjalan di runner
`windows-latest` setiap kali ada push ke branch `main` yang mengubah
`webapp/`, `windows/`, atau workflow itu sendiri. Workflow juga dapat
dijalankan manual dari tab **Actions** di GitHub:
**Build Muse Galaxy Windows → Run workflow**.

Hasil build berupa artifact bernama `Muse-Galaxy-Windows-<nomor-run>`
yang berisi installer NSIS dan versi portable `.exe`. Artifact tersimpan
selama 30 hari. Struktur repo harus mempertahankan folder `webapp/` dan
`windows/` berdampingan di root repo.

## Cara tercepat: jalankan tanpa build

1. Install Node.js LTS dari https://nodejs.org (pilih versi LTS, install
   seperti biasa).
2. Salin folder proyek ini ke Windows (minimal folder `windows/` dan
   `webapp/` berdampingan, persis seperti struktur repo).
3. Buka folder `windows/`, klik kanan → **Open in Terminal** (atau buka
   PowerShell lalu `cd` ke folder itu).
4. Jalankan:

   ```powershell
   npm install
   npm start
   ```

   Jendela Muse Galaxy langsung terbuka. Ini cara memakai aplikasinya
   tanpa membuat `.exe`.

## Membuat installer + portable .exe

Di terminal yang sama (folder `windows/`):

```powershell
npm install
npm run build
```

Hasilnya ada di folder `windows/dist/`:

- `Muse Galaxy Setup 1.7.2.exe` — installer NSIS (bisa pilih folder
  install, membuat shortcut Desktop dan Start Menu).
- `Muse-Galaxy-Portable-1.7.2.exe` — versi portable, langsung jalan
  tanpa install.

Pilihan lain:

```powershell
npm run build:installer   # hanya installer
npm run build:portable    # hanya portable
```

Catatan:

- Build pertama mengunduh Electron dan alat electron-builder, butuh
  internet dan beberapa menit.
- Windows SmartScreen mungkin memperingatkan aplikasi belum ditandatangani
  (unsigned). Itu normal untuk build sendiri: klik **More info → Run
  anyway** hanya untuk file hasil build-mu sendiri.
- Ikon aplikasi memakai `build/icon.ico` (logo Muse galactic). Ganti file
  itu bila ingin ikon lain, ukuran minimal 256×256.
- Data aplikasi (slot, quest, room, pengaturan, sesi login tiap slot)
  tersimpan di profil pengguna Windows
  (`%APPDATA%\Muse Galaxy`), bukan di folder program.

## Memakai aplikasinya

1. Menu **Akun** → **+ Slot baru**, beri nama dan peran tiap akun.
2. **Buka Slot** membuka jendela muse.ai khusus slot itu. Login sendiri
   di halaman resmi; sesi tiap slot terpisah, jadi akun lain tidak
   tertukar.
3. **Broadcast** / kirim brief dari **Muse Talk**: brief tercatat jadi
   quest tiap agent dan diisikan ke kolom chat jendela slot yang sedang
   terbuka — kamu yang menekan kirim di slotnya.
4. **Office** memvisualisasikan para agent — kepala tiap karakter
   memakai avatar slot yang sama dengan menu Akun/Agent/Token
   (manual > hasil pindai akun > avatar Omega bawaan khusus
   Mastermind/Omega; huruf awal hanya bila slot tidak punya avatar)
   dan ikut berubah bila avatar slot berubah. **Quest** daftar tugasnya,
   **Monitor** ringkasannya.
5. **Repositories** dan **Skills**: katalog repo/tool dan skills yang
   sudah terinstall di Omega beserta source-nya, halaman per halaman
   (pilihan 6/12/24 kartu per halaman) dengan pencarian + filter
   kategori. Sejak v1.7.2 menu Skills juga memuat katalog referensi
   awesome-muse-skills (3.461 skill, berstatus "Katalog referensi —
   belum terinstall aktif", kategori berawalan "Referensi:") di samping
   skills yang benar-benar terinstall di Omega; batas katalog server
   naik jadi 5.000 entri per daftar (server v2.4). Tombol **Salin
   perintah untuk agent** menyalin teks perintah install siap tempel
   ke DM/quest agent lain; entri bisa ditambah/diubah/dihapus lokal,
   diekspor/diimpor JSON, atau direset ke katalog Omega. Sejak
   v1.7.1 katalognya **ter-update otomatis**: penjaga inventaris
   Omega mengirim katalog terbaru ke server sinkron
   (`GET /api/katalog`, server v2.4) tiap ada repo/skill baru, dan
   aplikasi mengambilnya saat sinkron/menu katalog dibuka — tanpa
   perlu install exe baru. Entri manualmu tidak tertimpa update.
6. **Pengaturan** → isi URL + token server sinkronisasi PythonAnywhere-mu
   agar room dan quest tersinkron dengan aplikasi Android.

## Batas yang jujur

- Tanpa auto-approve izin, tanpa proxy/VPN penyamaran, tanpa pembuatan
  akun otomatis, tanpa bypass wilayah.
- Akun Muse bersifat personal; memakai banyak akun adalah tanggung
  jawabmu.
- Office adalah visualisasi cermin status slot, bukan bukti agent bekerja
  sendiri.

## Menu Agent, Token, dan sesi login (v1.6.0, token otomatis v1.6.1, blok Penggunaan ID v1.6.2, kontainer struktural v1.6.3, jumlah angka v1.6.4)

- **Menu Agent**: daftar semua agent dengan avatar, status (Bekerja /
  Siap / Idle / Belum masuk), dan last seen. Klik agent untuk chat
  pribadi terpisah; pesan pribadi memakai penanda `[[MG-DM:<slotId>]]`
  lewat server sinkron dan tidak tampil di room Muse Talk.
- **Menu Token**: dashboard monitoring token per agent, dibaca
  **otomatis** dari usage Muse (Settings > General) tiap slot yang
  sudah login di aplikasi desktop — tanpa pengisian manual dan
  **tanpa membuka slot**: saat aplikasi mulai semua slot dipindai dari
  sesi login tersimpan di partisinya, termasuk yang belum ditandai
  masuk; slot yang belum pernah login menampilkan "Belum login di
  slot ini". Pembacaan juga berjalan tiap ±30 menit atau lewat
  tombol **Baca ulang token**. Dashboard menampilkan persen limit
  terpakai + sisa beserta **jumlah angka token** tiap agent (mis.
  "±75.000.000 terpakai • sisa ±25.000.000 dari ±100.000.000
  token/minggu (perkiraan dari jatah paket)"), jenis limit, waktu
  reset (mis. "Batas mingguan diatur ulang pada 18 Des"), token
  tambahan (mis. "Token tambahan 0% digunakan (sisa 1 M token, tidak
  pernah kedaluwarsa)" dan "0 terpakai • sisa 1.000.000.000 dari
  1.000.000.000 token"), plan bila terbaca, status pembacaan
  (Membaca… / Terbaca jam / Gagal: alasan), dan kotak perkiraan total
  sisa token semua agent terbaca. Angka limit utama adalah perkiraan
  dari jatah mingguan paket (Gratis ±100 jt, Power 500 jt, Maximum
  3 M) karena Muse melaporkan persen yang dibulatkan; angka token
  tambahan dari sisa yang dilaporkan Muse. Estimasi aktivitas pesan/quest hanya info sekunder. Bila
  slot belum login atau tampilan muse.ai berubah, pembacaan bisa gagal
  dan dashboard menampilkan status gagal, bukan angka palsu. Di web
  biasa pembacaan otomatis tidak tersedia.
- **Menu Akun**: tiap kartu slot menampilkan sesi login (sejak kapan
  dan durasinya) yang tercatat saat slot ditandai masuk, avatar akun
  terdeteksi, atau slot dibuka dalam keadaan sudah masuk. Slot lama
  yang belum tercatat ditampilkan apa adanya, tanpa waktu karangan.
