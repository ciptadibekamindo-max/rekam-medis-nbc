# Desain: Petugas per tahap & riwayat antrean

## Tujuan
Mengetahui siapa yang mendaftarkan pasien dan siapa yang mengerjakan konsultasi, tindakan, dan Selesai, termasuk pada hari yang sudah lewat.

## Data (sheet `Kunjungan`, dua kolom baru di ujung kanan)
- `oleh_registrasi`: nama akun saat `create_visit`; tidak pernah diubah.
- `oleh_selesai`: nama akun saat pindah ke `selesai`; dikosongkan bila mundur.
- Terapis konsultasi & tindakan tetap dari RM tertaut. `diubah_oleh` tidak berubah artinya.

## Tampilan
- Kartu hari ini: tambahan baris Registrasi dan Selesai (nama, jam).
- Pilihan tanggal di atas papan. Tanggal lampau = daftar petugas + jam per tahap, hanya tombol Lihat RM. Data lama ditulis "tidak tercatat".
- Terlihat oleh semua akun yang bisa membuka antrean.

## Pendekatan
Dipilih: B, kartu + riwayat per tanggal. Ditolak: A, kartu saja (hari lampau harus lewat Sheets); C, rekap jumlah per petugas (belum dibutuhkan).
