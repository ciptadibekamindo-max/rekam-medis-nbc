# Desain: Status Pasien (Antrean Hari Ini)

## Tujuan
Di jam ramai, admin dan terapis — masing-masing di HP sendiri — bisa melihat sekilas siapa yang baru datang, siapa yang sedang konsultasi/terapi, dan siapa yang sudah selesai. Status berurutan: **Registrasi → Konsultasi → Tindakan Terapi → Selesai**.

## Goals
- Kotak **Antrean Hari Ini** di Dashboard: 4 kolom (Registrasi, Konsultasi, Tindakan Terapi, Selesai), kartu berisi nama, No RM, terapis, jam tiba, dengan jumlah per kolom.
- Tombol **+ Pasien Datang**: cari pasien lama lalu masukkan ke antrean, atau daftarkan pasien baru (langsung masuk antrean setelah tersimpan) → status Registrasi.
- Kartu: **Lanjut →** (tahap berikutnya), **← Kembali** (koreksi salah tekan), **Isi RM** (buka form RM dengan pasien & terapis terisi), **Lihat RM** bila sudah ada, **Hapus** (admin saja, mis. pasien batal).
- Pindah ke Konsultasi: pilih terapis dari dropdown (default terapis yang sedang masuk).
- RM yang disimpan dari "Isi RM" menautkan RM-nya dan memindahkan kartu ke **Tindakan Terapi** (koreksi pengguna 2026-12-23: RM diisi saat konsultasi, terapi menyusul); petugas menekan Selesai setelah terapi.
- Jam tiap tahap dan nama petugas terakhir yang mengubah dicatat.
- Dilihat bersama: daftar antrean menyegarkan diri otomatis tiap 30 detik (hanya saat tab Dashboard terbuka & halaman terlihat), dan langsung setelah setiap aksi.
- Antrean otomatis "kosong" di hari baru (hanya kunjungan tanggal hari ini WIB yang tampil); data lama tetap di sheet.

## Non-goals
- Laporan lama tunggu / statistik; Supabase (antrean hanya mode Google Sheets); notifikasi suara/WA; nomor antrean.

## Anti-goals
- Dua orang memindahkan kartu yang sama bersamaan sehingga status loncat dua tahap.
- Pasien yang sama masuk antrean aktif dua kali di hari yang sama.
- Form RM biasa (tanpa antrean) berubah perilakunya.

## Pendekatan
- **Dipilih: sheet baru `Kunjungan`** (satu baris per kedatangan) + endpoint baru. Sheet `Pasien`/`RekamMedis` tidak berubah strukturnya.
- Ditolak: kolom status di `RekamMedis` — RM wajib berisi keluhan, padahal saat pasien tiba keluhan belum diketahui; juga mencampur antrean dengan catatan medis.
- Ditolak: status di sheet `Pasien` — tidak bisa menyimpan riwayat per hari dan jam tiap tahap.

## Rincian (keputusan Claude)
- Kolom `Kunjungan`: `id, created_at, tanggal, patient_id, no_rm, nama_pasien, status, terapis, record_id, jam_registrasi, jam_konsultasi, jam_terapi, jam_selesai, diubah_oleh`. `tanggal` (yyyy-MM-dd WIB) dan `no_rm` disimpan berformat teks.
- Nilai status: `registrasi`, `konsultasi`, `terapi`, `selesai`.
- Pindah hanya satu langkah maju/mundur. Klien mengirim status yang ia lihat (`from`); bila sudah berbeda di server → ditolak dengan pesan "sudah diubah petugas lain" dan daftar dimuat ulang. Mundur mengosongkan jam tahap yang ditinggalkan.
- Masuk antrean ditolak bila pasien itu sudah punya kunjungan hari ini yang belum Selesai.
- Semua akun boleh membuat & memindahkan; hapus khusus admin.
- `create_record` menerima `visit_id` opsional → `record_id` terisi; status sebelum `terapi` dipindah ke `terapi` (jam_terapi, dan jam_konsultasi bila kosong); `terapi`/`selesai` tidak berubah.
