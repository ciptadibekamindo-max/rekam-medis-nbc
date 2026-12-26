-- Skema Database Rekam Medis Rumah Sehat NBC (TCM & Thibun Nabawi)
create extension if not exists pgcrypto;

create table if not exists public.patients (
  id uuid primary key default gen_random_uuid(),
  no_rm text unique not null,
  created_at timestamptz not null default now(),
  nama text not null,
  no_wa text not null,
  jenis_kelamin text default 'L',
  tgl_lahir date,
  alamat text default '',
  riwayat_alergi text default ''
);

create table if not exists public.medical_records (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  patient_id uuid references public.patients(id) on delete set null,
  no_rm text not null default '',
  nama_pasien text not null,
  no_wa text default '',
  tanggal_kunjungan date not null default current_date,
  terapis text default '',
  keluhan_utama text not null,
  tcm_wang_lidah text default '',
  tcm_wen_suara text default '',
  tcm_wen_tanya text default '',
  tcm_qie_nadi text default '',
  tcm_diferensiasi_sindrom text default '',
  thibun_mizaj text default '',
  vital_tensi text default '',
  vital_nadi_bpm text default '',
  layanan text default '',
  titik_terapi text default '',
  resep_herbal text default '',
  anjuran_edukasi text default '',
  jadwal_kontrol date,
  wa_terkirim boolean not null default false
);

create index if not exists idx_patients_nama on public.patients (nama);
create index if not exists idx_patients_wa on public.patients (no_wa);
create index if not exists idx_records_tanggal on public.medical_records (tanggal_kunjungan desc);
create index if not exists idx_records_patient on public.medical_records (patient_id);

-- Aktifkan Row Level Security (RLS): tanpa policy publik 'anon',
-- semua akses hanya melewati Google Apps Script dengan sb_secret_...
alter table public.patients enable row level security;
alter table public.medical_records enable row level security;

-- Migrasi untuk tabel yang sudah ada (fitur cek darah)
alter table public.medical_records
  add column if not exists lab_gula_darah text default '',
  add column if not exists lab_gula_jenis text default '',
  add column if not exists lab_asam_urat text default '',
  add column if not exists lab_kolesterol text default '',
  add column if not exists lab_hemoglobin text default '';

-- Migrasi untuk tabel yang sudah ada (kategori pasien & jadwal sesi)
alter table public.medical_records
  add column if not exists kategori_pasien text default '',
  add column if not exists jumlah_sesi text default '',
  add column if not exists jadwal_sesi text default '';

-- Migrasi untuk tabel yang sudah ada (diagnosa dokter & prognosis)
alter table public.medical_records
  add column if not exists diagnosa_dokter text default '',
  add column if not exists prognosis text default '';

-- Migrasi untuk tabel yang sudah ada (terapis per tindakan)
alter table public.medical_records
  add column if not exists terapis_tindakan_1 text default '',
  add column if not exists terapis_tindakan_2 text default '';

-- Migrasi untuk tabel yang sudah ada (keluhan & tindakan yang diinginkan saat registrasi)
alter table public.patients
  add column if not exists keluhan_utama text default '',
  add column if not exists tindakan_diinginkan text default '';
