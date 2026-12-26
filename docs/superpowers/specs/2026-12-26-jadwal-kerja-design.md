# Desain: Jadwal kerja staf

## Tujuan
Admin menyusun jadwal shift staf Admin dan Terapis, dan booking hanya memakai terapis yang memang sedang bekerja.

## Keputusan pemilik
- Shift 1 09.00-17.00, Shift 2 11.00-19.00, Shift 3 13.00-21.00.
- Jam operasional tetap. Terapis bawaannya dibagi 2 shift: Senin-Kamis & Sabtu Shift 1 dan 3, Ahad Shift 1 dan 2. Jumat (14.00-17.00) cukup "Masuk".
- Yang dijadwalkan hanya akun level Admin dan Terapis. Yang mengatur: Admin (dan Administrator). Terapis hanya melihat dan mencetak.
- Tidak termasuk: absensi, gaji, jam istirahat, pengajuan izin oleh staf.

## Aturan
- Shift yang bisa dipilih pada satu hari = shift yang muat penuh di jam buka hari itu; bila tidak ada yang muat, pilihannya "Masuk" (sepanjang jam buka). Shift bawaan terapis = shift pertama dan terakhir yang muat. Dengan jam operasional sekarang hasilnya persis seperti keputusan di atas.
- Pola mingguan punya tanggal mulai berlaku (paling awal hari ini) supaya jadwal minggu lalu tidak ikut berubah. Pola baru menggantikan pola sejak tanggal itu dan seterusnya.
- Urutan yang berlaku: libur klinik, tombol libur di Booking, perubahan per tanggal, pola mingguan, belum diisi.
- Terapis yang belum diisi polanya tetap bisa dibooking sepanjang jam buka. Antrean tidak dibatasi.
- Booking lama tidak dibatalkan; yang bentrok dengan jadwal kerja ditampilkan sebagai daftar.
- Peringatan (hari ini dan seterusnya, hanya bila level itu sudah ada yang diisi): shift bawaan tanpa terapis; jam buka tanpa admin.

## Pendekatan
Dipilih: C, pola mingguan + perubahan per tanggal. Ditolak: A, pola saja (tidak bisa mencatat izin/tukar shift) dan B, per tanggal saja (harus diisi terus-menerus).
