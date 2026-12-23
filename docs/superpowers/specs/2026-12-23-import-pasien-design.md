# Desain: Import Daftar Pasien dari Excel

## Tujuan
Memindahkan daftar pasien lama (file Excel, nomor RM lama 6 digit angka) ke aplikasi tanpa mengetik ulang, dan membuat nomor RM pasien baru melanjutkan urutan 6 digit.

## Goals
- Tombol **Import Pasien** (khusus admin) di menu Pasien → modal: pilih file `.xlsx`/`.xls`/`.csv`, tombol **Unduh Template**.
- Judul kolom dikenali fleksibel (tanpa beda huruf besar/kecil, spasi, titik): No RM, Nama, No WA/HP/Telepon, Jenis Kelamin/JK/L/P, Tanggal Lahir, Alamat, Riwayat Alergi/Alergi.
- **Pratinjau** dari server (tanpa menyimpan): per baris ✓ Siap / ⚠ Dilewati (sudah terdaftar / ganda di file) / ✗ Tidak lengkap, plus ringkasan jumlah.
- **Import** bertahap (kelompok 200 baris) dengan progres, lalu ringkasan hasil dan daftar baris bermasalah.
- Nomor RM: angka ≤ 6 digit dilengkapi nol di depan (`123` → `000123`); disimpan sebagai teks di Sheets (kolom `no_rm` format `@`).
- Pasien **baru** (form maupun import tanpa No RM) mendapat nomor 6 digit berikutnya: angka RM 6 digit terbesar + 1. Nomor `NBC-…` yang sudah ada dibiarkan.
- Ganda: baris dengan No RM → dilewati bila No RM sudah terdaftar; tanpa No RM → dilewati bila nama + WA sama persis dengan pasien yang ada. Aman di-import ulang.
- WA boleh kosong saat import; bila diisi harus 10–15 digit setelah dirapikan.

## Non-goals
- Import rekam medis/riwayat kunjungan; Supabase; mengubah nomor RM `NBC-…` lama.

## Anti-goals
- Nol di depan nomor RM hilang; nomor RM bentrok; anggota keluarga dengan WA sama ikut terlewati.

## Pendekatan
- **Dipilih: baca Excel di browser (SheetJS dari CDN, dimuat saat modal dibuka)**, kirim baris sebagai JSON ke `Code.gs`. Sesuai arsitektur (frontend statis + GAS JSON), tanpa Drive API.
- Ditolak: unggah file ke Apps Script lalu konversi lewat Drive (butuh layanan Drive Advanced, lebih rumit untuk pemula); minta pengguna simpan sebagai CSV (langkah tambahan, rawan salah encoding/format tanggal).

## Rincian (keputusan Claude)
- Endpoint POST `import_patients { rows, dryRun }` (admin). `dryRun:true` → hanya status per baris. Baris ber-No RM diproses lebih dulu, baru baris tanpa No RM, supaya nomor baru tidak bentrok dengan nomor lama di kelompok berikutnya.
- Penulisan Sheets sekaligus per kelompok (`setValues`), bukan per baris.
- Tanggal lahir: sel tanggal Excel, `yyyy-mm-dd`, atau `dd/mm/yyyy` / `dd-mm-yyyy` (format Indonesia); lainnya dikosongkan.
- Jenis kelamin: L/Laki-laki/Lk/Pria → `L`; P/Perempuan/Pr/Wanita → `P`; lainnya kosong.
