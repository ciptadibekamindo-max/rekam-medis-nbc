# Desain: Akun Pengguna (Admin/Terapis) & Dropdown Terapis

## Tujuan
Mengganti satu `APP_API_TOKEN` bersama dengan akun per orang (nama pengguna + PIN), agar akses bisa diputus per orang (mis. terapis freelance berhenti), hak akses dibedakan Admin/Terapis, dan nama terapis di RM seragam lewat dropdown.

## Goals
- Sheet `Pengguna`: `id, created_at, nama, username, pin_salt, pin_hash, role (admin|terapis), jenis (tetap|freelance), no_wa, tampil_terapis, aktif`.
- Halaman Masuk (username + PIN 6 digit). Sesi 7 hari per perangkat. Header menampilkan nama + tombol Keluar.
- PIN disimpan sebagai hash SHA-256 bergaram (`sha256:<hex>`), tidak pernah dikirim balik ke frontend.
- 5 kali PIN salah → nama pengguna dikunci 15 menit.
- Hak akses: Terapis = lihat semua, daftar/edit pasien, input/edit RM, kirim WA. Admin = semua + hapus RM + kelola pengguna.
- Menu **Pengguna** (admin): tambah, edit, reset PIN, aktif/nonaktifkan. Tidak ada hapus akun.
- Dropdown terapis di form RM: pengguna aktif dengan `tampil_terapis`; pengguna yang masuk otomatis terpilih bila ada di daftar; RM tetap menyimpan nama terapis; nama lama yang tidak ada di daftar tetap tersedia saat edit.
- Admin pertama dibuat otomatis saat masuk pertama kali bila sheet `Pengguna` kosong dan kredensial cocok dengan Script Properties `ADMIN_USERNAME` / `ADMIN_PIN`.
- Peralihan: `APP_API_TOKEN` lama tetap diterima backend sebagai admin sampai pengguna menghapus property itu.

## Non-goals
- Log siapa membuat/mengubah RM (masuk fitur status nanti).
- Ganti PIN sendiri, login Google, Supabase.

## Anti-goals
- Secret/PIN di frontend atau repo (CLAUDE.md aturan 4).
- Admin mengunci diri sendiri: perubahan yang membuat tidak ada admin aktif ditolak.
- Mematahkan aplikasi lama di HP saat backend baru di-deploy lebih dulu.

## Pendekatan (dipilih pengguna: B)
- A. Dua token (admin & staf): sederhana, tapi bukan akun per orang. Ditolak.
- **B. Akun per orang + daftar terapis = pengguna.** Dipilih.
- C. Login Google: bertentangan dengan arsitektur tanpa iframe/HtmlService dan rumit untuk pemula. Ditolak.

## Rincian teknis (keputusan Claude)
- Sesi: token acak (2× UUID) disimpan di Script Properties `sess_<token>` = `{uid, exp}`; dibersihkan yang kedaluwarsa saat login; dihapus saat keluar, reset PIN, atau akun dinonaktifkan.
- Penguncian gagal masuk memakai `CacheService` (TTL 15 menit).
- Semua aksi selain `ping` dan `login` mewajibkan token sesi (atau token lama). Token tidak valid/kedaluwarsa → `{ ok:false, code:'AUTH', error }` sehingga frontend kembali ke halaman Masuk.
- Aksi baru: POST `login`, `logout`, `create_user`, `update_user`, `reset_pin`; GET `me`, `list_terapis`, `list_users`. `delete_record` khusus admin (`code:'FORBIDDEN'`).
- Username: huruf kecil/angka/titik/garis bawah, 3–30 karakter, unik (tanpa beda huruf besar/kecil).
- Frontend menyimpan token sesi & profil di `localStorage`; isian `APP_API_TOKEN` di Pengaturan dihapus (Pengaturan tinggal URL Web App).
- Builder check oleh subagent dilewati; desain diperiksa sendiri (catat di ledger).
