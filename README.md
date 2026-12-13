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

## Riwayat versi

- **1.0.0** — rilis Windows pertama (installer NSIS + portable via GitHub Actions).
- **1.4.1** — patch avatar: pemindai avatar slot diperkuat dengan fallback tangkapan elemen, avatar manual per slot, dan avatar Omega bawaan untuk slot Mastermind/Omega serta bubble pengirim Omega.
- **1.4.0** — empat revisi besar: (1) tombol hapus semua quest, (2) avatar slot terintegrasi dari web app masing-masing, (3) Omega masuk room Muse Talk lewat server sinkronisasi, (4) auto-refresh Muse Talk/brief/quest dari server.

Skema kenaikan versi: revisi/fitur besar menaikkan angka tengah (1.5.0, 1.6.0, dst), perbaikan kecil menaikkan angka terakhir (1.4.1, 1.4.2, dst).
