# Desain: Terapis Konsultasi & maksimal 2 Tindakan

## Tujuan
Konsultasi dan Tindakan Terapi boleh dikerjakan orang berbeda. Satu sesi (satu RM) maksimal 2 jenis tindakan, masing-masing punya terapis (boleh sama).

## Data
- `terapis` = Terapis Konsultasi.
- `layanan` = jenis tindakan berurutan, dipisah koma (tetap, agar pencarian, WA, dan data lama cocok).
- Kolom baru di ujung kanan: `terapis_tindakan_1`, `terapis_tindakan_2` (urutan sama dengan `layanan`). Termasuk bagian `rm_tindakan`.

## Aturan (server & form)
- Maksimal 2 tindakan, jenis tidak boleh sama, terapis wajib untuk setiap tindakan.
- Tindakan boleh kosong saat konsultasi, lalu diisi terapis lain lewat Edit RM.
- RM lama tanpa terapis tindakan (termasuk yang > 2 layanan) boleh disimpan selama `layanan`-nya tidak berubah.
- Aplikasi versi lama tidak mengirim `terapis_tindakan_*`: batas 2 tetap berlaku, terapis tidak diwajibkan.

## Tampilan
- Form: dua baris Tindakan + Terapis. Memilih jenis mengisi terapis otomatis dengan akun yang sedang masuk bila ada di daftar terapis.
- Riwayat, cetak, kartu antrean menampilkan terapis per tindakan. WA hanya jenis tindakan. Tanda tangan cetak = terapis konsultasi.
- `list_visits` menyertakan `tindakan: [{ jenis, terapis }]` dari RM yang tertaut.

## Pendekatan
Dipilih: Selesai ditekan satu kali oleh terapis mana pun. Ditolak: setiap terapis menandai tindakannya sendiri (pasien tertahan bila lupa).
