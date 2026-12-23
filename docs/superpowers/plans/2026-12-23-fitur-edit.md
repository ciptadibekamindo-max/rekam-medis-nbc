# Fitur Edit Pasien & Rekam Medis Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pasien dan rekam medis bisa diedit dari UI, lewat aksi POST baru `update_patient` dan `update_record`.

**Architecture:** Backend `backend/Code.gs` mendapat helper Sheets `updateSheetRowById_` dan dua aksi baru di `doPost` (Sheets + Supabase PATCH). Frontend memakai ulang form Input RM dan modal pasien dengan "mode edit" (`state.editingRecordId`, `state.editingPatientId`).

**Tech Stack:** Google Apps Script (V8), Vanilla JS, Tailwind, Node 24 `node:test` untuk uji lokal (tanpa dependensi npm).

**Spec:** `docs/superpowers/specs/2026-12-23-fitur-edit-design.md`

## Global Constraints

- Ikuti `CLAUDE.md`: POST `Content-Type: text/plain;charset=utf-8` + `redirect: 'follow'`; tanpa `application/json` dari frontend; tanpa iframe/`google.script.run`.
- Supabase: key di header `apikey`; nilai di URL di-`encodeURIComponent()`.
- Tulis ke Sheets di dalam `LockService.getScriptLock()` (sudah dibungkus di `doPost`); jangan menambah kolom.
- Frontend: `escapeHtml()`, event delegation `data-action`, `setLoadingButton()` di setiap submit.
- `id`, `no_rm` pasien, `created_at`, `wa_terkirim` tidak berubah karena edit.
- Palet hijau `#15803d` / kuning `#facc15` / merah `#dc2626`.

## Review Focus

- Tanggal dari Sheets datang sebagai ISO UTC (`2026-12-22T17:00:00.000Z` untuk 23 Des WIB) → input tanggal harus terisi `2026-12-23`, bukan tanggal sehari sebelumnya. Uji di Task 3.
- `id` tidak ditemukan → `{ ok:false, error:'Data tidak ditemukan.' }`, bukan `ok:true`. Uji di Task 1.
- Kolom header Sheets urutannya berbeda/ada kolom ekstra → update menulis berdasarkan nama header, bukan posisi. Uji di Task 1.
- Batal edit lalu input baru → form kembali ke mode tambah (tidak menimpa data lama). Diverifikasi manual di Task 3.
- Edit pasien → nama/WA di rekam medis miliknya ikut berubah; rekam medis pasien lain tidak. Uji di Task 2.

---

### Task 1: Harness uji Code.gs + helper Sheets + aksi `update_record`

**Files:**
- Create: `tests/gas-harness.js`, `tests/code-gs.test.js`
- Modify: `backend/Code.gs`

**Interfaces:**
- Produces: `loadGas({ props, sheets }) -> { ctx, post(body) -> object, sheet(name) -> any[][] }` di `tests/gas-harness.js`. `sheets` = `{ Pasien: [[header...], [row...]], RekamMedis: [...] }`. Memuat `Code.gs` lewat `vm` dengan fake `PropertiesService`, `LockService`, `ContentService`, `Utilities` (`getUuid`, `formatDate`), `SpreadsheetApp` (`getActiveSpreadsheet().getSheetByName/insertSheet`, sheet `getDataRange().getValues()`, `getRange(r,c).setValue(v)`, `getRange(r,c,1,n).setValues`, `appendRow`, `deleteRow`). `post` memanggil `doPost({postData:{contents: JSON.stringify(body)}})` dan mengembalikan JSON hasil parse. Props default `{ APP_API_TOKEN: 't' }` (mode sheets).
- Produces: `updateSheetRowById_(name, headers, id, fields) -> boolean` di `Code.gs`.
- Produces: aksi `update_record` `{ action, token, id, data }` → `{ ok:true, data: <baris setelah update> }`.

- [ ] **Step 1: Tulis tes yang gagal** di `tests/code-gs.test.js`:
  - `update_record mengubah field dan mempertahankan id, created_at, wa_terkirim`: sheet berisi 1 rekam medis (`wa_terkirim` true, `keluhan_utama` 'lama'); post `update_record` dengan `keluhan_utama: 'baru'`, `terapis: 'Budi'` → `res.ok === true`, baris sheet `keluhan_utama === 'baru'`, `terapis === 'Budi'`, `id`/`created_at` sama, `wa_terkirim === true`.
  - `update_record id tidak ada → error`: `res.ok === false`, `res.error === 'Data tidak ditemukan.'`.
  - `update_record tanpa keluhan → error validasi`: `res.error === 'Nama pasien dan keluhan utama wajib diisi.'`.
  - `update_record menulis berdasarkan nama header`: header sheet `RekamMedis` diacak urutannya + kolom ekstra `catatan` di kanan → nilai masuk ke kolom yang benar, `catatan` tidak berubah.
  - `update_record token salah → ditolak`.
- [ ] **Step 2: Jalankan** `node --test tests/` → FAIL (aksi tidak dikenali).
- [ ] **Step 3: Implementasi**: `updateSheetRowById_` mencari baris lewat kolom `id` lalu `setValue` per field yang ada di header (abaikan field yang tidak ada di header). Ekstrak pembentukan field rekam medis dari `create_record` ke `buildRecordFields_(d) -> object` (semua field klinis + `patient_id`, `no_rm`, `nama_pasien`, `no_wa`, `tanggal_kunjungan`) dan pakai di `create_record` dan `update_record`. Supabase: `PATCH medical_records?id=eq.<encoded>`; hasil array kosong → 'Data tidak ditemukan.'.
- [ ] **Step 4: Jalankan** `node --test tests/` → PASS.
- [ ] **Step 5: Commit** `feat(backend): aksi update_record + harness uji Code.gs`.

### Task 2: Aksi `update_patient` + salin nama/WA ke rekam medis

**Files:**
- Modify: `backend/Code.gs`, `tests/code-gs.test.js`

**Interfaces:**
- Consumes: `updateSheetRowById_`, `loadGas`.
- Produces: aksi `update_patient` `{ action, token, id, data }` → `{ ok:true, data: <pasien setelah update>, recordsUpdated: number }`.

- [ ] **Step 1: Tulis tes yang gagal**:
  - `update_patient mengubah data dan mempertahankan no_rm`: `nama: 'Siti Aminah'`, `no_wa: '0812345'` → sheet `nama === 'Siti Aminah'`, `no_wa === '62812345'`, `no_rm` tetap.
  - `update_patient menyalin nama & WA ke rekam medis miliknya saja`: 2 rekam medis pasien A + 1 pasien B → 2 baris A berubah `nama_pasien`/`no_wa`, B tidak; `res.recordsUpdated === 2`.
  - `update_patient tanpa nama → 'Nama dan nomor WhatsApp wajib diisi.'`; id tidak ada → 'Data tidak ditemukan.'.
- [ ] **Step 2: Jalankan** `node --test tests/` → FAIL.
- [ ] **Step 3: Implementasi**: field yang boleh diubah: `nama`, `no_wa` (via `normalizePhone_`), `jenis_kelamin`, `tgl_lahir`, `alamat`, `riwayat_alergi`. Sheets: update baris pasien, lalu untuk setiap rekam medis dengan `patient_id` sama, `updateSheetRowById_` `{nama_pasien, no_wa}`. Supabase: `PATCH patients?id=eq.<enc>` lalu `PATCH medical_records?patient_id=eq.<enc>`.
- [ ] **Step 4: Jalankan** `node --test tests/` → PASS.
- [ ] **Step 5: Commit** `feat(backend): aksi update_patient`.

### Task 3: Frontend edit rekam medis

**Files:**
- Modify: `app.js`, `index.html`
- Create: `tests/app.test.js`

**Interfaces:**
- Consumes: aksi `update_record`.
- Produces: `toInputDate(value) -> 'yyyy-MM-dd' | ''` di `app.js`; `state.editingRecordId`; `startEditRecord(id)`, `resetRecordForm()`.

- [ ] **Step 1: Tulis tes yang gagal** `tests/app.test.js` (muat `app.js` di `vm` dengan stub `document.addEventListener`, `localStorage`, `TZ=Asia/Jakarta` via `process.env.TZ` sebelum load):
  - `toInputDate('2026-12-22T17:00:00.000Z') === '2026-12-23'`
  - `toInputDate('2026-05-01') === '2026-05-01'`
  - `toInputDate('') === ''`, `toInputDate(null) === ''`, `toInputDate('bukan tanggal') === ''`.
- [ ] **Step 2: Jalankan** `node --test tests/` → FAIL.
- [ ] **Step 3: Implementasi**:
  - `toInputDate`: string `yyyy-MM-dd` dikembalikan apa adanya; selain itu `new Date()` → tanggal lokal.
  - Kartu Riwayat: tombol `data-action="edit-record"` "Edit" (gaya border hijau) sebelum "Hapus".
  - `startEditRecord(id)`: isi semua field form dari record (layanan: centang checkbox yang namanya ada di `layanan.split(', ')`), pilih pasien, set `state.editingRecordId`, judul `Edit Rekam Medis Pasien`, tombol submit `Simpan Perubahan`, sembunyikan label checkbox WA, tampilkan tombol `btn-cancel-edit-record` "Batal Edit", `switchTab('input')`.
  - `handleRecordSubmit`: bila `state.editingRecordId` → `apiPost({ action:'update_record', id, data })`, toast `Rekam medis diperbarui.`; selain itu alur create lama.
  - `resetRecordForm()`: reset form, tanggal hari ini, kembalikan judul/tombol/checkbox WA, `editingRecordId = null`; dipanggil setelah simpan sukses dan oleh "Batal Edit".
  - Tab "+ Input RM" ditekan saat mode edit → tetap mode edit (tidak reset diam-diam).
- [ ] **Step 4: Jalankan** `node --test tests/` → PASS. Lalu verifikasi manual di browser (lihat Task 5).
- [ ] **Step 5: Commit** `feat(frontend): edit rekam medis`.

### Task 4: Frontend edit pasien

**Files:**
- Modify: `app.js`, `index.html`

**Interfaces:**
- Consumes: aksi `update_patient`, `toInputDate`.
- Produces: `state.editingPatientId`, `startEditPatient(id)`.

- [ ] **Step 1: Implementasi**:
  - Kartu Pasien: tombol `data-action="edit-patient"` "Edit" di samping "Buat RM".
  - `startEditPatient(id)`: isi field `pat-*`, judul modal `Edit Data Pasien` (beri `id="modal-patient-title"` pada `<h3>`), tombol `Simpan Perubahan`, buka modal.
  - `handlePatientSubmit`: bila mode edit → `update_patient`, ganti objek di `state.patients`, toast `Data pasien diperbarui.`, lalu `refreshAll()` supaya nama di Riwayat ikut berubah.
  - Membuka modal lewat tombol "+ Pasien Baru" mana pun, atau menutup modal → kembali ke mode tambah (reset form, judul `Registrasi Pasien Baru`, tombol `Simpan Pasien`).
- [ ] **Step 2: Jalankan** `node --test tests/` → PASS (tidak ada regresi).
- [ ] **Step 3: Commit** `feat(frontend): edit data pasien`.

### Task 5: Dokumentasi & verifikasi manual

**Files:**
- Modify: `PRD.md` (bagian 4: tambah `update_patient` dan `update_record`)

- [ ] **Step 1:** Tambahkan dua baris endpoint ke PRD bagian 4.
- [ ] **Step 2:** Jalankan `node --test tests/` → semua PASS.
- [ ] **Step 3:** Buka `index.html` lokal di browser (Playwright), pastikan tombol Edit tampil, form masuk mode edit dan Batal Edit mengembalikan mode tambah, tanpa error console. (Simpan ke server baru bisa dicek setelah pengguna deploy versi baru `Code.gs`.)
- [ ] **Step 4: Commit** `docs: endpoint update di PRD`.
