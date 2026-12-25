# Desain: Catatan sterilisasi per tindakan

## Tujuan
Setiap tindakan terapi diikuti sterilisasi alat, pakaian/kain, dan tempat. Harus tercatat siapa dan kapan, tanpa masuk RM.

## Data
- Sheet baru `Sterilisasi`, satu baris per tindakan per kunjungan (kolom di PRD). Dibuat saat catatan pertama disimpan.
- `Kunjungan.wajib_steril` = `ya` saat Selesai ditekan, sehingga data sebelum fitur ini tidak ikut ditandai.

## Aturan
- Semua akun boleh mengisi, mulai tahap Tindakan Terapi. Selesai tidak tertahan.
- Memperbaiki: hanya pengisinya atau Administrator; petugas dan jam pertama tetap.
- Tidak ikut terhapus bersama antrean/RM. Tidak ada di RM, cetak, WA.
- Batasan: RM tanpa antrean dan kunjungan tanpa tindakan tidak diingatkan.

## Tampilan
- Kartu: "Belum steril: ..." merah setelah Selesai, atau "Steril: nama, jam". Tombol Sterilisasi.
- Peringatan jumlah di atas antrean (semua tanggal) yang membuka daftar.
- Riwayat per tanggal: satu baris per tindakan.

## Pendekatan
Dipilih B: diisi setelah Selesai dengan pengingat. Ditolak: A, wajib sebelum Selesai (pasien tertahan, dicentang sebelum dikerjakan); C, mengunci pasien berikutnya (menghambat saat ramai).
