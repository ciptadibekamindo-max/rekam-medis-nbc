# Desain: Fitur Edit Pasien & Rekam Medis

## Tujuan
Admin dan terapis bisa memperbaiki salah ketik di data pasien dan rekam medis tanpa harus hapus lalu input ulang.

## Goals
- Tombol **Edit** di kartu Riwayat → form Input RM terisi data lama → simpan menimpa data.
- Tombol **Edit** di kartu Pasien → modal pasien terisi data lama → simpan menimpa data.
- Backend: aksi POST `update_patient` dan `update_record` (Sheets & Supabase).

## Non-goals
- Riwayat perubahan / audit log.
- Edit dari halaman Dashboard (tetap lewat Riwayat).
- Hapus pasien.

## Anti-goals
- Nomor RM, `id`, `created_at`, dan status `wa_terkirim` tidak boleh berubah karena edit.
- Melanggar aturan `CLAUDE.md` (POST `text/plain` + `redirect: 'follow'`, `LockService`, `escapeHtml`, `data-action`, `setLoadingButton`, `encodeURIComponent` untuk Supabase).

## Pendekatan
Satu pendekatan yang masuk akal: pakai ulang form yang sudah ada (form Input RM dan modal pasien) dengan "mode edit" yang menyimpan `id` yang sedang diedit. Alternatif membuat form edit terpisah ditolak karena menggandakan ~25 field dan dua form akan cepat tidak sinkron.

## Rincian
- **`update_patient`** `{ id, data }`: memperbarui `nama`, `no_wa`, `jenis_kelamin`, `tgl_lahir`, `alamat`, `riwayat_alergi`. Karena rekam medis menyimpan salinan `nama_pasien` dan `no_wa`, nilai baru juga disalin ke semua rekam medis dengan `patient_id` yang sama (keputusan Claude: supaya cetak resume lama tidak memuat salah ketik yang sudah diperbaiki).
- **`update_record`** `{ id, data }`: memperbarui semua field klinis, tanggal, terapis, dan pasien (boleh ganti pasien bila salah pilih; `patient_id`, `no_rm`, `nama_pasien`, `no_wa` ikut pasien terpilih).
- Validasi sama dengan create (nama + WA wajib; nama pasien + keluhan wajib). `id` wajib; bila tidak ditemukan → `{ ok:false, error }`.
- Sheets: helper baru `updateSheetRowById_(name, headers, id, fields)` menulis per kolom berdasarkan header baris 1; tidak menambah kolom.
- Frontend mode edit: judul form/modal dan teks tombol berubah ("Edit Rekam Medis" / "Simpan Perubahan"), ada tombol **Batal Edit**; checkbox kirim WA disembunyikan saat edit (kirim WA tetap lewat tombol "Kirim WA" di kartu). Tanggal dari server diubah ke format `yyyy-MM-dd` lokal untuk input tanggal.
- Setelah `Code.gs` berubah, pengguna harus membuat deployment versi baru di Apps Script.

## Diserahkan ke pembuat
Penempatan tombol, teks toast, dan cara menguji fungsi `Code.gs` secara lokal.
