# PRD: Rekam Medis Rumah Sehat NBC (TCM & Thibun Nabawi)

## 1. Tujuan & Pengguna
- **Masalah utama:** Pencatatan rekam medis terapi tradisional (TCM & Thibun Nabawi) masih sering tercecer di kertas atau terhambat tampilan Web App GAS berbasis iframe yang lambat di HP dan sulit diintegrasikan ke PWA/cetak struk medis.
- **Lokasi layanan:** Rumah Sehat NBC, Jl. Raya Serang Cibarusah, Serang Baru, Bekasi.
- **Peran pengguna:** Admin klinik, terapis tetap, dan terapis freelance (akses menggunakan URL API + `APP_API_TOKEN`).
- **Layanan tercakup:** Akupunktur, Bekam Basah/Kering (Hijama), Totok Punggung, Full Body Massage, dan Herbal/Thibun Nabawi.

## 2. Stack & Arsitektur (Decoupled / Metode 2)
- **Frontend:** HTML5 + Tailwind CSS + Vanilla JS + PWA `manifest.json` (deploy gratis di GitHub Pages, tanpa iframe, tanpa `google.script.run`).
- **Backend:** Google Apps Script REST API (`backend/Code.gs`) yang hanya mengembalikan JSON via `ContentService`.
- **Database utama:** Supabase SQL (PostgreSQL) melalui REST API server-side (`sb_secret_...` di header `apikey`).
- **Database cadangan / alternatif:** Google Sheets (`Pasien` & `RekamMedis`) lewat `DB_MODE = sheets`.
- **Integrasi opsional:** API WhatsApp (proxy server-side di GAS untuk kompatibilitas gateway generik maupun WooWa CRM).

## 3. Skema Data
### Tabel `patients` (Sheet: `Pasien`)
`id` (UUID PK), `no_rm` (unik, format `NBC-YYYYMMDD-XXXX`), `created_at`, `nama`, `no_wa`, `jenis_kelamin`, `tgl_lahir`, `alamat`, `riwayat_alergi`.

### Tabel `medical_records` (Sheet: `RekamMedis`)
`id` (UUID PK), `created_at`, `patient_id` (FK ke `patients.id`), `no_rm`, `nama_pasien`, `no_wa`, `tanggal_kunjungan`, `terapis`, `keluhan_utama`, `tcm_wang_lidah`, `tcm_wen_suara`, `tcm_wen_tanya`, `tcm_qie_nadi`, `tcm_diferensiasi_sindrom`, `thibun_mizaj`, `vital_tensi`, `vital_nadi_bpm`, `layanan`, `titik_terapi`, `resep_herbal`, `anjuran_edukasi`, `jadwal_kontrol`, `wa_terkirim`, `lab_gula_darah`, `lab_gula_jenis` (`sewaktu`/`puasa`/`2jpp`), `lab_asam_urat`, `lab_kolesterol`, `lab_hemoglobin`.
- Kolom cek darah (`lab_*`) opsional, diisi bila ada indikasi. Di Google Sheets ditambahkan otomatis di ujung kanan oleh `ensureHeaders_()`.

## 4. Kontrak Endpoint REST API (`Code.gs`)
- `GET ?action=ping` → `{ ok: true, service, dbMode, timestamp }` (publik untuk health check).
- `GET ?action=dashboard&token=...` → ringkasan total pasien, kunjungan, kunjungan bulan ini.
- `GET ?action=list_patients&q=...&token=...` → daftar pasien.
- `GET ?action=list_records&patient_id=...&q=...&token=...` → riwayat rekam medis (terbaru di atas).
- `POST { action: "create_patient", token, data }` → simpan pasien baru & generate `no_rm`.
- `POST { action: "create_record", token, sendWa, data }` → simpan rekam medis & opsional kirim ringkasan ke WhatsApp pasien.
- `POST { action: "notify_wa", token, target, message, recordId }` → kirim notifikasi/pengingat kontrol via API WhatsApp.
- `POST { action: "delete_record", token, id }` → hapus data rekam medis berdasarkan ID.
- `POST { action: "update_patient", token, id, data }` → perbarui data pasien (`no_rm`, `id`, `created_at` tetap); `nama` & `no_wa` baru ikut disalin ke `nama_pasien` & `no_wa` semua rekam medis pasien tersebut. Respons: `{ ok, data, recordsUpdated }`.
- `POST { action: "update_record", token, id, data }` → perbarui rekam medis (`id`, `created_at`, `wa_terkirim` tetap). ID tidak ditemukan → `{ ok: false, error: "Data tidak ditemukan." }`.

## 5. Keamanan & Batasan
- **Semua secret wajib disimpan di GAS Script Properties** (`SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `APP_API_TOKEN`, `SPREADSHEET_ID`, `WA_API_URL`, `WA_API_TOKEN`, `WA_PROVIDER`).
- Dilarang menaruh key rahasia (`sb_secret_...` atau legacy `service_role`) di frontend maupun repositori GitHub.
- Semua `POST` dari frontend wajib memakai `Content-Type: text/plain;charset=utf-8` dan `redirect: 'follow'` untuk menghindari preflight CORS.
- Token operator (`APP_API_TOKEN`) dimasukkan manual di menu **Pengaturan** perangkat terapis dan disimpan di `localStorage` browser lokal.
- RLS diaktifkan di Supabase tanpa policy publik `anon`, sehingga seluruh akses hanya melalui proxy server GAS.