# Status Pasien Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Antrean Hari Ini (Registrasi → Konsultasi → Tindakan Terapi → Selesai) yang dilihat bersama dan menyegarkan diri otomatis.

**Architecture:** `Code.gs`: sheet `Kunjungan`, GET `list_visits`, POST `create_visit` / `move_visit` / `delete_visit`, `create_record` menerima `visit_id`. `app.js`: fungsi murni pengelompokan & langkah status, papan antrean di Dashboard, modal Pasien Datang & pilih terapis, polling 30 detik.

**Tech Stack:** GAS, Vanilla JS, Tailwind CDN, Node `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-23-status-pasien-design.md`

## Global Constraints
- CLAUDE.md: POST `text/plain;charset=utf-8` + `redirect:'follow'`; tulis Sheets lewat `doPost` (LockService); kolom baru hanya di kanan via `ensureHeaders_`; `escapeHtml`, `data-action`, `setLoadingButton`; palet hijau/putih/kuning/merah.
- Tes: `node --test "tests/*.test.js"`.

## Review Focus
- Dua HP menekan "Lanjut" pada kartu yang sama → hanya satu yang berhasil (cek `from`). Uji Task 1.
- `tanggal` tersimpan sebagai teks; nilai Date dari Sheets tetap dikenali sebagai hari ini. Uji Task 1.
- Simpan RM dari "Isi RM" lalu "Buat RM" biasa → RM biasa tidak menyentuh antrean (`visit_id` dibersihkan saat reset form). Uji Task 3 (browser).
- Polling berhenti saat keluar / tab lain / halaman tersembunyi; tidak menimpa saat aksi berjalan. Uji Task 2 (`shouldPollVisits`).
- Kunjungan pasien yang sama: aktif ditolak, sesudah Selesai boleh lagi. Uji Task 1.

---

### Task 1: Backend Kunjungan
**Files:** Modify `backend/Code.gs`; Create `tests/visits.test.js`
**Interfaces:**
- `VISIT_HEADERS`, `VISIT_STEPS = ['registrasi','konsultasi','terapi','selesai']`, `todayWib_() -> 'yyyy-MM-dd'`, `visitDate_(v) -> 'yyyy-MM-dd'`.
- GET `list_visits {tanggal?}` → `{ok, data:[visit]}` (tanggal default hari ini, urut `created_at` naik).
- POST `create_visit {patient_id}` → `{ok, data: visit}`; error bila pasien tidak ada / masih aktif hari ini.
- POST `move_visit {id, from, to, terapis?}` → `{ok, data: visit}`; `to` harus tetangga `from`; `from` ≠ status server → error `code:'CONFLICT'`.
- POST `delete_visit {id}` (admin) → `{ok, id}`.
- `create_record {..., visit_id?}` → kunjungan jadi `selesai`, `record_id`, `jam_selesai`.
- Mode Supabase → `list_visits`/`create_visit`/`move_visit`/`delete_visit` mengembalikan error "hanya mode Google Sheets"; `visit_id` diabaikan.
- [ ] Tes gagal: create_visit status registrasi + jam_registrasi + diubah_oleh + kolom tanggal/no_rm diformat `@`; pasien tidak ada → error; aktif hari ini → error; setelah selesai → boleh lagi; list_visits hanya hari ini (termasuk tanggal berupa Date); move maju isi jam & terapis; mundur kosongkan jam tahap ditinggal; loncat dua tahap → error; `from` usang → CONFLICT; terapis boleh create/move tapi delete → FORBIDDEN; admin delete; create_record dengan visit_id → selesai + record_id; tanpa visit_id → sheet Kunjungan tak tersentuh.
- [ ] FAIL → implementasi → PASS → commit `feat(backend): antrean kunjungan pasien`.

### Task 2: Fungsi murni antrean di frontend
**Files:** Modify `app.js`, `tests/app.test.js`
**Interfaces:** `VISIT_STEPS` (sama dengan backend), `VISIT_LABEL = {registrasi:'Registrasi', konsultasi:'Konsultasi', terapi:'Tindakan Terapi', selesai:'Selesai'}`, `visitNeighbors(status) -> {prev, next}` (null di ujung), `groupVisits(visits) -> {registrasi:[],konsultasi:[],terapi:[],selesai:[]}` (status tak dikenal → registrasi), `formatTimeId(iso) -> 'HH.mm'|''`, `shouldPollVisits({loggedIn, visible, tab, busy}) -> bool` (true hanya bila loggedIn && visible && tab==='dashboard' && !busy).
- [ ] Tes gagal → implementasi → PASS → commit `feat(frontend): fungsi antrean kunjungan`.

### Task 3: UI antrean
**Files:** Modify `index.html`, `app.js`, `PRD.md`
- [ ] Dashboard: bagian "Antrean Hari Ini" (grid 1/2/4 kolom, jumlah per kolom, tombol + Pasien Datang & Muat ulang). Kartu: Lanjut/Kembali (`data-action="visit-next"/"visit-prev"`), Isi RM, Lihat RM, Hapus (admin-only). Semua tombol aksi memakai `setLoadingButton`.
- [ ] Modal Pasien Datang: cari (list_patients q), tombol "Masukkan" per pasien, tombol "Pasien Baru" → modal pasien; setelah tersimpan otomatis create_visit (`state.visitAfterPatient`).
- [ ] Modal pilih terapis saat registrasi → konsultasi (default `defaultTerapisName()`).
- [ ] Isi RM: `state.recordVisitId`, pilih pasien, isi terapis, judul form "(dari antrean)"; `handleRecordSubmit` mengirim `visit_id` hanya untuk RM baru; `resetRecordForm` & `wipeUserData` membersihkannya.
- [ ] Polling 30 detik memakai `shouldPollVisits`; CONFLICT → toast + muat ulang.
- [ ] PRD: sheet Kunjungan, endpoint, aturan.
- [ ] Verifikasi browser dengan backend tiruan (2 tab, alur penuh, konflik) → commit `feat(frontend): papan antrean hari ini`.
