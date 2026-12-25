# Desain: Level Akun & Hak Akses

## Tujuan
Tiga level akun (Administrator, Admin, Terapis) dan menu Hak Akses per akun. Pemeriksaan TCM dan Tindakan Terapi hanya diisi Terapis (Administrator bisa semua).

## Hak dan bawaan
| Hak | Admin | Terapis |
|---|---|---|
| `pasien` daftar & edit pasien | ya | ya |
| `import_pasien` | ya | tidak |
| `antrean` atur antrean | ya | ya |
| `hapus_antrean` | ya | tidak |
| `rm_awal` RM: data awal | ya | ya |
| `rm_tcm` RM: Pemeriksaan TCM (termasuk prognosis) | terkunci | ya |
| `rm_tindakan` RM: Tindakan Terapi (termasuk jadwal kontrol) | terkunci | ya |
| `kirim_wa` | ya | ya |
| `hapus_rm` | ya | tidak |

Administrator selalu punya semua hak. Kelola pengguna dan hak akses hanya untuk Administrator.

## Keputusan
- Pengguna memilih: Admin boleh melihat TCM & Tindakan (agar bisa cetak/WA), tidak bisa mengubah. Alternatif "tidak terlihat sama sekali" ditolak.
- Dijaga di server: bagian RM yang tidak berhak diabaikan saat simpan; aksi lain dibalas `FORBIDDEN`.
- Data: kolom `hak_akses` di sheet `Pengguna` (`v1:` + daftar hak). Baris lama `role=admin` dengan `hak_akses` kosong dibaca sebagai Administrator, jadi tidak ada yang terkunci.
- Ganti level tanpa mengirim hak → hak kembali ke bawaan level baru.
- Alur: RM dari antrean oleh akun tanpa hak TCM/Tindakan → pasien ke Konsultasi. Terapis menekan "Lengkapi RM" → pasien ke Tindakan Terapi.
- Tombol Selesai (Tindakan Terapi → Selesai) hanya untuk pemilik hak `rm_tindakan`: Terapis dan Administrator, bukan Admin. Tidak bergantung pada hak `antrean`.
- Level Admin hanya bisa memajukan antrean; mengembalikan ke tahap sebelumnya hanya Terapis (dengan hak `antrean`) dan Administrator.
- Token lama `APP_API_TOKEN` tetap berhak penuh atas data, tetapi tidak bisa mengelola pengguna.
