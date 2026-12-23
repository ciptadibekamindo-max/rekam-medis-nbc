# Desain: Cek Darah di Rekam Medis

## Tujuan
Mencatat hasil cek darah sederhana (gula darah, asam urat, kolesterol total, hemoglobin) saat kunjungan terapi bila ada indikasi keluhan, lengkap dengan penanda Normal/Batas/Tinggi/Rendah, untuk pemantauan dan pertimbangan keamanan bekam.

## Goals
- Bagian opsional "Cek Darah" di form Input RM (di bawah tensi/nadi); semua field boleh kosong.
- 5 kolom baru di rekam medis: `lab_gula_darah`, `lab_gula_jenis` (`sewaktu` | `puasa` | `2jpp`), `lab_asam_urat`, `lab_kolesterol`, `lab_hemoglobin`.
- Penanda status otomatis saat mengetik; batas asam urat & Hb mengikuti jenis kelamin pasien.
- Peringatan (bukan blokir) sebelum simpan bila gula darah ≥ 200 atau Hb rendah: "Pertimbangkan sebelum bekam".
- Ditampilkan di kartu Riwayat, cetak resume (hitam-putih), ringkasan WhatsApp; ikut di mode Edit RM.
- Google Sheets: `ensureHeaders_()` menambah kolom yang belum ada di ujung kanan header secara otomatis saat menulis.

## Non-goals
- Supabase (pengguna masih memakai Sheets). Hanya `schema.sql` diberi kolom baru sebagai catatan; tidak diuji.
- Grafik tren, halaman cek darah terpisah, cek darah tanpa kunjungan terapi.

## Anti-goals
- Mengubah/menggeser kolom lama di Sheets atau merusak data lama.
- Memblokir penyimpanan karena nilai abnormal.

## Batas status (mg/dL; Hb g/dL)
| Pemeriksaan | Rendah | Normal | Batas | Tinggi |
|---|---|---|---|---|
| Gula sewaktu | < 70 | 70–199 | – | ≥ 200 |
| Gula puasa | < 70 | 70–99 | 100–125 | ≥ 126 |
| Gula 2 jam PP | < 70 | 70–139 | 140–199 | ≥ 200 |
| Asam urat L / P | – | ≤ 7,0 / ≤ 6,0 | – | > 7,0 / > 6,0 |
| Kolesterol total | – | < 200 | 200–239 | ≥ 240 |
| Hb L / P | < 13 / < 12 | 13–17 / 12–15 | – | > 17 / > 15 |

## Pendekatan
Satu pendekatan yang masuk akal: kolom tambahan di rekam medis yang sama (cek darah selalu bagian dari kunjungan berkeluhan). Tabel terpisah ditolak karena menambah relasi dan endpoint tanpa kebutuhan.

## Keputusan Claude
- Gula 2 jam PP 140–199 = "Batas" (rentang yang di percakapan belum disebut; mengikuti standar prediabetes).
- Jenis kelamin tidak diketahui (data lama): asam urat pakai batas laki-laki, Hb pakai batas perempuan (paling longgar, menghindari alarm palsu).
- Koma desimal ("5,6") diterima dan disimpan sebagai titik.
- `appendObjectToSheet_` menulis berdasarkan header aktual sheet (bukan urutan konstanta) agar aman setelah kolom ditambah.
