# Desain: Kategori Pasien & Jadwal Sesi Pengobatan

## Tujuan
Terapis menandai pasien sebagai Perawatan atau Pengobatan saat input RM. Pasien Pengobatan mendapat jadwal 7-21 sesi (hari dan tanggal) yang bisa dibaca petugas dan pasien.

## Goals
- Kategori wajib pada RM baru; RM lama boleh tetap kosong saat diedit.
- Pengobatan: jumlah sesi 7-21, tanggal mulai, hari praktik. Tanggal terisi otomatis; tiap tanggal bisa diubah.
- Tampil di Riwayat, cetak resume (hitam-putih), dan pesan WA.
- RM baru untuk pasien dengan program yang masih berjalan: jadwal terisi otomatis dari RM sebelumnya.
- Layanan: tambah Gurah, Akupresure, Ruqyah; hapus Full Body Massage. Nilai lama pada RM lama tidak hilang saat diedit.
- Footer hanya nama klinik dan alamat.

## Non-goals
Penanda sesi hadir/tidak hadir, pengingat WA otomatis per sesi, perubahan "Jadwal Kontrol".

## Data
Tiga kolom baru di ujung kanan `RekamMedis`: `kategori_pasien` (`perawatan`/`pengobatan`/kosong), `jumlah_sesi`, `jadwal_sesi` (teks `yyyy-MM-dd` dipisah koma, urut).

## Pendekatan
- **A. Pilih hari praktik (dipilih pengguna):** hari libur klinik terlewati dengan sendirinya.
- B. Jarak tetap: cepat, tetapi bisa jatuh di hari libur.
- C. Isi satu per satu: bebas, tetapi lama untuk 21 sesi.

## Keputusan Claude
- Menambah jumlah sesi melanjutkan dari tanggal terakhir, mengurangi memotong dari belakang; ubahan tanggal manual tetap. Mengganti tanggal mulai atau hari menyusun ulang semuanya.
- Dua sesi di tanggal yang sama ditolak; tanggal yang diubah diurutkan ulang.
- Program masih berjalan = tanggal sesi terakhir belum lewat.
- `update_record` tanpa field kategori (aplikasi versi lama) tidak menghapus kategori yang tersimpan.
