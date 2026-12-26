# Rancangan: Menu Laporan

Disetujui pemilik 2026-12-26 (opsi A: tanpa keuangan).

**Tujuan:** pemilik melihat kinerja klinik per periode dari data yang sudah tercatat, bisa dicetak dan diunduh.

**Pilihan yang dipertimbangkan**
- A (dipilih): laporan dari data yang ada. Langsung bisa dipakai.
- B: dengan keuangan. Perlu tarif, pembayaran, dan penjualan herbal lebih dulu; bisa menyusul sebagai fitur terpisah.

**Keputusan**
- Server (`laporan_()` di `Code.gs`) menghitung dan mengirim tabel siap tampil; layar, cetak, dan Excel memakai tabel yang sama supaya angkanya tidak pernah berbeda.
- Periode: hari ini, minggu ini, bulan ini, bulan lalu, tahun ini, atau tanggal bebas (maks 366 hari).
- Hak `lihat_laporan` dan `unduh_laporan`; awalnya hanya Administrator.
- Aturan hitung dan batasan privasi ada di `PRD.md` bagian Laporan.

**Tidak termasuk:** keuangan, absensi, laporan otomatis terjadwal.
