# Kategori Pasien & Jadwal Sesi Implementation Plan

**Goal:** Kategori pasien dan jadwal sesi pengobatan di rekam medis.
**Architecture:** Tiga kolom baru di RekamMedis, divalidasi di `Code.gs`. Perhitungan jadwal berupa fungsi murni di `app.js`.
**Spec:** docs/superpowers/specs/2026-12-25-kategori-pasien-sesi-design.md

## Review Focus
- Ganti pasien setelah jadwal terisi otomatis: jadwal pasien lama harus hilang.
- Edit RM lama dengan Full Body Massage: nilainya tetap tersimpan.
- Aplikasi versi lama mengedit RM: kategori tidak terhapus.
- Tanggal diubah menjadi ganda atau dikosongkan: ditolak, tanggal semula kembali.
- Jadwal melewati pergantian bulan/tahun.

### Task 1: Backend (`backend/Code.gs`, `backend/schema.sql`, `tests/code-gs.test.js`)
- [x] Tes gagal: kolom baru di kanan; pengobatan valid tersimpan; jumlah 6/22 atau jadwal tidak cocok ditolak; perawatan mengosongkan sesi; update tanpa field tidak menghapus.
- [x] `programFields_(d)` dan `programError_(d)`, dipakai create_record dan update_record.

### Task 2: Fungsi jadwal (`app.js`, `tests/app.test.js`)
- [x] `generateSessions(startISO, count, days)`, `resizeSessions(dates, count, days)`, `parseSessions(value)`, `replaceSession(dates, index, value)`, `findActiveProgram(records, today)`, `formatSessionDate(iso)`, `kategoriLabel(rec)`, pesan WA.

### Task 3: Form, Riwayat, cetak, layanan, footer (`index.html`, `app.js`, `PRD.md`)
- [x] Form dan isi otomatis; uji di browser dengan API tiruan.
