# Desain: Booking & jadwal terapi

## Tujuan
Satu layar untuk melihat siapa datang kapan, membuat booking tanpa bentrok, dan memasukkan pasien booking ke antrean dengan satu klik. Booking dibuat petugas.

## Aturan
Rincian data, status, dan batas slot ada di PRD bagian "Booking & jadwal terapi". Keputusan pemilik:
- Jam buka: setiap hari 09.00-21.00, Jumat 14.00-17.00, Ahad 09.00-19.00. Satu sesi 60 menit (termasuk bila 2 tindakan). 4 ruangan.
- Enam status: Terjadwal, Terkonfirmasi, Ubah Jadwal, Datang, Batal, Tidak datang. Konfirmasi tidak wajib.
- Tidak datang ditandai petugas, tidak otomatis.
- Mengatur booking memakai hak "Atur antrean"; akun lain hanya melihat. Jam buka, ruangan, dan libur klinik khusus Administrator.

## Pendekatan
Dipilih: A, petugas saja. Ditunda: B, booking oleh pasien (halaman umum, butuh perlindungan booking palsu) dan pengingat WA otomatis.
