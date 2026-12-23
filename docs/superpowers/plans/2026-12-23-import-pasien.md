# Import Pasien Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Import pasien dari Excel dengan pratinjau, cek ganda, dan nomor RM 6 digit berkelanjutan.

**Architecture:** `Code.gs`: `normRm_`, `nextNoRm_`, format teks kolom `no_rm`, aksi `import_patients` (dryRun + tulis massal). `app.js`: fungsi murni pemetaan kolom & normalisasi baris, modal import memakai SheetJS (CDN, dimuat saat dibutuhkan).

**Tech Stack:** GAS, Vanilla JS, SheetJS 0.20.3 (CDN), Node `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-23-import-pasien-design.md`

## Global Constraints
- CLAUDE.md (POST text/plain, LockService lewat doPost, kolom baru hanya di kanan, escapeHtml, data-action, setLoadingButton).
- Tes: `node --test "tests/*.test.js"`.

## Review Focus
- RM `"000123"` / angka `123` → tersimpan & tampil `000123`. Uji Task 1–2.
- File berisi RM lama + baris tanpa RM dalam beberapa kelompok → nomor baru tidak bentrok. Uji Task 1.
- Dua anggota keluarga, WA sama, nama beda → keduanya masuk. Uji Task 1.
- Import ulang file yang sama → semua dilewati. Uji Task 1.
- Tanggal `31/12/1990`, sel tanggal Excel, teks acak → benar / kosong. Uji Task 2.

---

### Task 1: Backend nomor RM 6 digit + import_patients
**Files:** Modify `backend/Code.gs`, `tests/gas-harness.js`; Create `tests/import.test.js`
**Interfaces:** `normRm_(v) -> string`; `nextNoRm_(patients) -> string`; POST `import_patients {rows:[{no_rm,nama,no_wa,jenis_kelamin,tgl_lahir,alamat,riwayat_alergi}], dryRun}` → `{ok, data:{results:[{index,status:'ok'|'skip'|'error',no_rm,message}], counts:{ok,skip,error}}}`; terapis → FORBIDDEN.
- [ ] Tes gagal: create_patient memberi `000001` saat kosong dan max+1 (abaikan NBC-…); RM angka 123 di sheet dibaca `000123`; import: dryRun tidak menulis; RM dipad; RM sudah ada → skip; ganda dalam file → skip; nama kosong → error; WA tidak valid → error; WA kosong boleh; keluarga WA sama nama beda → ok; tanpa RM & nama+WA sama → skip; nomor baru > RM terbesar di file meski kelompok berbeda (baris ber-RM dulu); import ulang → semua skip; kolom no_rm diformat `@`; terapis FORBIDDEN.
- [ ] FAIL → implementasi → PASS → commit `feat(backend): import pasien dan nomor RM 6 digit`.

### Task 2: Fungsi murni import di frontend
**Files:** Modify `app.js`, `tests/app.test.js`
**Interfaces:** `mapImportHeaders(row) -> {field: colIndex}`; `findHeaderRow(rows) -> index|-1`; `normalizeImportRow(cells, map) -> {no_rm,nama,no_wa,jenis_kelamin,tgl_lahir,alamat,riwayat_alergi}`; `orderImportRows(rows) -> rows` (ber-RM dulu, simpan index asli).
- [ ] Tes gagal untuk sinonim judul, baris judul tidak di baris pertama, pad RM, JK, tanggal (Date, dd/mm/yyyy, yyyy-mm-dd, acak), WA angka.
- [ ] FAIL → implementasi → PASS → commit `feat(frontend): pemetaan kolom import pasien`.

### Task 3: UI import
**Files:** Modify `index.html`, `app.js`, `PRD.md`
- [ ] Tombol admin-only "Import Pasien"; modal: file, Unduh Template, tabel pratinjau (escapeHtml), ringkasan, tombol Import (setLoadingButton, progres per kelompok 200), hasil. SheetJS dimuat saat modal dibuka. PRD: endpoint & aturan RM.
- [ ] Verifikasi browser dengan file .xlsx uji + backend tiruan → commit `feat(frontend): import pasien dari Excel`.
