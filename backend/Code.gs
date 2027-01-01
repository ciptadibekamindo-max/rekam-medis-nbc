/**
 * Backend REST API Google Apps Script — Rekam Medis Rumah Sehat NBC
 * Arsitektur: Decoupled (tanpa iframe / HtmlService)
 * Database: Supabase SQL (utama) atau Google Sheets (fallback/alternatif)
 * Integrasi: Server-side proxy WhatsApp API
 */

const PATIENT_HEADERS = [
  'id', 'no_rm', 'created_at', 'nama', 'no_wa',
  'jenis_kelamin', 'tgl_lahir', 'alamat', 'riwayat_alergi',
  // Diisi saat registrasi (opsional)
  'keluhan_utama', 'tindakan_diinginkan'
];

const RECORD_HEADERS = [
  'id', 'created_at', 'patient_id', 'no_rm', 'nama_pasien', 'no_wa',
  'tanggal_kunjungan', 'terapis', 'keluhan_utama',
  'tcm_wang_lidah', 'tcm_wen_suara', 'tcm_wen_tanya', 'tcm_qie_nadi',
  'tcm_diferensiasi_sindrom', 'thibun_mizaj',
  'vital_tensi', 'vital_nadi_bpm', 'layanan', 'titik_terapi',
  'resep_herbal', 'anjuran_edukasi', 'jadwal_kontrol', 'wa_terkirim',
  // Cek darah (opsional) — kolom baru selalu di ujung kanan
  'lab_gula_darah', 'lab_gula_jenis', 'lab_asam_urat', 'lab_kolesterol', 'lab_hemoglobin',
  // Kategori pasien & jadwal sesi pengobatan
  'kategori_pasien', 'jumlah_sesi', 'jadwal_sesi',
  'diagnosa_dokter', 'prognosis',
  // Terapis per tindakan, urutannya sama dengan isi kolom layanan (terapis = terapis konsultasi)
  'terapis_tindakan_1', 'terapis_tindakan_2'
];

const MAX_TINDAKAN = 2;

const PROGNOSIS = ['Baik', 'Cenderung Baik', 'Meragukan', 'Cenderung Buruk'];

const LAB_GULA_JENIS = ['sewaktu', 'puasa', '2jpp'];

const USER_HEADERS = [
  'id', 'created_at', 'nama', 'username', 'pin_salt', 'pin_hash',
  'role', 'jenis', 'no_wa', 'tampil_terapis', 'aktif', 'hak_akses',
  // Nomor ID staf (opsional, unik); Administrator tidak memakainya
  'no_id',
  // Tindakan sebelum tanggal ini tidak masuk upah freelance; kosong = sejak modul upah dipakai
  'freelance_sejak'
];

// Level akun & hak akses. Hak diatur per level (sheet Level); daftar hak ini harus sama dengan
// app.js (dijaga tests/access.test.js). Administrator selalu punya semua hak dan satu-satunya
// yang mengelola pengguna & level.
const LEVEL_BAWAAN = {
  administrator: { nama: 'Administrator', kelompok: '' },
  admin: { nama: 'Admin', kelompok: 'admin' },
  terapis: { nama: 'Terapis', kelompok: 'terapis' }
};
// kelompok = bagian di jadwal kerja: 'admin', 'terapis', atau '' (tidak dijadwalkan).
// Baris admin/terapis baru ada setelah haknya diubah dari isi awal.
const LEVEL_HEADERS = ['id', 'created_at', 'nama', 'hak', 'kelompok', 'diubah_oleh', 'jam_diubah'];
const HAK = {
  lihat_antrean: 'Lihat dashboard dan antrean',
  antrean: 'Atur antrean (pasien datang, lanjut tahap)',
  selesai: 'Tekan Selesai',
  mundur_antrean: 'Kembalikan tahap antrean',
  hapus_antrean: 'Hapus antrean',
  steril: 'Isi sterilisasi',
  steril_lain: 'Perbaiki sterilisasi isian orang lain',
  lihat_pasien: 'Lihat data pasien',
  pasien: 'Daftar dan edit pasien',
  import_pasien: 'Import pasien dari Excel',
  hapus_pasien: 'Hapus data pasien',
  lihat_rm: 'Lihat riwayat RM dan cetak',
  rm_awal: 'Isi data awal RM',
  rm_tcm: 'Isi Pemeriksaan TCM',
  rm_tindakan: 'Isi Tindakan Terapi',
  kirim_wa: 'Kirim WhatsApp',
  hapus_rm: 'Hapus rekam medis',
  lihat_booking: 'Lihat booking',
  booking: 'Atur booking dan libur terapis',
  lihat_kerja: 'Lihat jadwal kerja',
  atur_kerja: 'Atur jadwal kerja',
  atur_klinik: 'Atur jam buka, ruangan, dan libur klinik',
  lihat_laporan: 'Lihat dan cetak laporan',
  unduh_laporan: 'Unduh laporan ke Excel',
  upah: 'Lihat dan bayar upah terapis',
  atur_tarif: 'Atur tarif upah terapis',
  lihat_crm: 'Lihat CRM (pasien yang perlu dihubungi)',
  atur_pesan: 'Atur template pesan WhatsApp'
};
// Hak yang ikut dibutuhkan (sudah termasuk syarat dari syaratnya)
const HAK_SYARAT = {
  antrean: ['lihat_antrean', 'lihat_pasien'], selesai: ['lihat_antrean'], mundur_antrean: ['lihat_antrean'],
  hapus_antrean: ['lihat_antrean'], steril: ['lihat_antrean'], steril_lain: ['steril', 'lihat_antrean'],
  pasien: ['lihat_pasien'], import_pasien: ['lihat_pasien'], hapus_pasien: ['lihat_pasien'],
  rm_awal: ['lihat_rm', 'lihat_pasien'], rm_tcm: ['lihat_rm'], rm_tindakan: ['lihat_rm'],
  kirim_wa: ['lihat_rm'], hapus_rm: ['lihat_rm'],
  booking: ['lihat_booking', 'lihat_pasien'], atur_kerja: ['lihat_kerja'], atur_klinik: ['lihat_booking'],
  unduh_laporan: ['lihat_laporan'], atur_tarif: ['upah'],
  lihat_crm: ['lihat_pasien', 'lihat_booking'], atur_pesan: ['lihat_crm', 'lihat_pasien', 'lihat_booking']
};
// Isi awal level bawaan
const HAK_BAWAAN = {
  admin: ['lihat_antrean', 'antrean', 'hapus_antrean', 'steril', 'lihat_pasien', 'pasien', 'import_pasien',
    'lihat_rm', 'rm_awal', 'kirim_wa', 'hapus_rm', 'lihat_booking', 'booking', 'lihat_kerja', 'atur_kerja'],
  terapis: ['lihat_antrean', 'antrean', 'selesai', 'mundur_antrean', 'steril', 'lihat_pasien', 'pasien',
    'lihat_rm', 'rm_awal', 'rm_tcm', 'rm_tindakan', 'kirim_wa', 'lihat_booking', 'booking', 'lihat_kerja']
};
// Hak yang wajib dimiliki per aksi POST. RM, move_visit, dan set_libur diperiksa di handler-nya.
const ACTION_HAK = {
  create_patient: 'pasien', update_patient: 'pasien', import_patients: 'import_pasien', delete_patient: 'hapus_pasien',
  create_visit: 'antrean', delete_visit: 'hapus_antrean', save_steril: 'steril',
  save_booking: 'booking', set_booking_status: 'booking', save_jadwal: 'atur_klinik',
  save_pola_kerja: 'atur_kerja', save_hari_kerja: 'atur_kerja',
  save_tarif: 'atur_tarif', bayar_upah: 'upah', batal_upah: 'upah',
  kirim_pesan: 'kirim_wa', tandai_pesan: 'lihat_crm', save_template: 'atur_pesan', save_pesan_otomatis: 'atur_pesan',
  create_record: 'rm_awal', delete_record: 'hapus_rm', notify_wa: 'kirim_wa'
};
// Kolom RM per bagian; kolom lain termasuk data awal
const RM_SECTIONS = {
  rm_tcm: ['tcm_wang_lidah', 'tcm_wen_suara', 'tcm_wen_tanya', 'tcm_qie_nadi', 'tcm_diferensiasi_sindrom', 'thibun_mizaj', 'prognosis'],
  rm_tindakan: ['layanan', 'titik_terapi', 'resep_herbal', 'anjuran_edukasi', 'jadwal_kontrol',
    'terapis_tindakan_1', 'terapis_tindakan_2']
};
// Hak yang wajib dimiliki per aksi GET
const GET_HAK = {
  list_patients: 'lihat_pasien', list_records: 'lihat_rm', list_visits: 'lihat_antrean',
  list_bookings: 'lihat_booking', list_jadwal_kerja: 'lihat_kerja',
  laporan: 'lihat_laporan', upah: 'upah',
  crm: 'lihat_crm', riwayat_pesan: 'lihat_crm', pesan: 'kirim_wa', template_pesan: 'atur_pesan', pesan_otomatis: 'atur_pesan'
};
const SESSION_DAYS = 7;

// Antrean kunjungan harian (sheet Kunjungan)
const VISIT_HEADERS = [
  'id', 'created_at', 'tanggal', 'patient_id', 'no_rm', 'nama_pasien', 'status', 'terapis',
  'record_id', 'jam_registrasi', 'jam_konsultasi', 'jam_terapi', 'jam_selesai', 'diubah_oleh',
  // Nama akun yang mendaftarkan & yang menekan Selesai (diubah_oleh tertimpa setiap perubahan)
  'oleh_registrasi', 'oleh_selesai',
  // 'ya' sejak Selesai ditekan; kunjungan sebelum fitur sterilisasi ada tetap kosong
  'wajib_steril'
];
// Catatan sterilisasi: satu baris per tindakan, terpisah dari RM
const STERIL_HEADERS = [
  'id', 'created_at', 'tanggal', 'visit_id', 'record_id', 'no_rm', 'nama_pasien', 'tindakan', 'terapis',
  'alat', 'pakaian', 'tempat', 'catatan', 'petugas_id', 'petugas', 'jam', 'diubah_oleh', 'jam_diubah'
];
// Pilihan harus sama dengan app.js (dijaga tests/steril.test.js)
const STERIL_ALAT = ['Alat disterilkan, jarum sekali pakai & dibuang', 'Jarum sekali pakai & dibuang', 'Tidak memakai alat'];
// Nama lama: masih diterima dari halaman yang belum dimuat ulang; catatan lama tidak diubah
const STERIL_ALAT_LAMA = ['Disterilkan', 'Sekali pakai, dibuang'];
const STERIL_PAKAIAN = ['Diganti bersih', 'Tidak dipakai'];
const STERIL_TEMPAT = 'Sudah dibersihkan';
// Booking terapi: satu baris per booking; pindah waktu = baris baru, baris lama menjadi "Ubah Jadwal"
const BOOKING_HEADERS = [
  'id', 'created_at', 'tanggal', 'jam', 'patient_id', 'no_rm', 'nama_pasien', 'no_wa', 'terapis', 'tindakan',
  'catatan', 'status', 'visit_id', 'pindah_dari', 'pindah_ke', 'dibuat_oleh', 'diubah_oleh', 'jam_diubah', 'riwayat',
  'keluhan_utama'
];
const BOOKING_TEXT_COLS = ['tanggal', 'jam', 'no_rm', 'no_wa', 'catatan', 'riwayat', 'keluhan_utama'];
// Hari libur: terapis kosong = klinik tutup sehari penuh
const LIBUR_HEADERS = ['id', 'created_at', 'tanggal', 'terapis', 'keterangan', 'dibuat_oleh'];
const BOOKING_MENUNGGU = ['Terjadwal', 'Terkonfirmasi'];
const BOOKING_MENGISI = ['Terjadwal', 'Terkonfirmasi', 'Datang'];
// Batas booking satu pasien per tanggal (jam berbeda); sama dengan batas tindakan per RM
const BOOKING_PER_PASIEN = 2;
// Perpindahan status yang boleh ditekan langsung (pindah waktu lewat save_booking)
const BOOKING_NEXT = {
  'Terjadwal': ['Terkonfirmasi', 'Ubah Jadwal', 'Datang', 'Batal', 'Tidak datang'],
  'Terkonfirmasi': ['Ubah Jadwal', 'Datang', 'Batal', 'Tidak datang'],
  'Ubah Jadwal': ['Terjadwal', 'Batal'],
  'Batal': ['Terjadwal'],
  'Tidak datang': ['Terjadwal'],
  'Datang': ['Terjadwal']
};
// Upah terapis freelance. Tindakan sebelum UPAH_MULAI sudah dibayar di luar aplikasi.
const UPAH_MULAI = '2026-12-27';
// user_id kosong = tarif umum; terisi = tarif khusus terapis itu
const TARIF_HEADERS = ['id', 'created_at', 'user_id', 'jenis', 'nominal', 'diubah_oleh', 'jam_diubah'];
// Satu baris per pembayaran. Yang dibatalkan tetap disimpan (jam_batal terisi).
const UPAH_HEADERS = ['id', 'created_at', 'user_id', 'nama', 'no_id', 'bayar', 'mulai', 'akhir', 'jumlah', 'subtotal',
  'penyesuaian', 'keterangan', 'total', 'cara', 'dibayar_oleh', 'jam_bayar', 'dibatalkan_oleh', 'jam_batal', 'alasan_batal'];
// Tindakan yang dibayar beserta tarif saat itu
const UPAH_RINCI_HEADERS = ['id', 'created_at', 'upah_id', 'terapis', 'visit_id', 'tanggal', 'no_rm', 'jenis', 'nominal'];
const UPAH_CARA = ['Tunai', 'Transfer'];
const UPAH_MAKS = 10000000;
// Pesan WhatsApp ke pasien (CRM). Satu baris per percobaan kirim atau tanda "sudah dihubungi".
// kunci = jenis|rujukan (id booking, atau patient_id@tanggal untuk jadwal sesi/kontrol)
const PESAN_HEADERS = ['id', 'created_at', 'patient_id', 'no_rm', 'nama_pasien', 'no_wa', 'jenis', 'kunci',
  'status', 'teks', 'galat', 'cara', 'oleh',
  // Jam pesan otomatis benar-benar dikirim (created_at = jam masuk daftar tunggu)
  'jam_kirim'];
// id = jenis pesan; hanya berisi template yang sudah diubah dari bawaan
const TEMPLATE_HEADERS = ['id', 'created_at', 'teks', 'diubah_oleh', 'jam_diubah'];
const PESAN_MAKS = 1500;
const KATA_BOOKING = ['sapaan', 'nama', 'no_rm', 'kode', 'hari_tanggal', 'jam', 'terapis'];
const PESAN_SALAM = "Assalamu'alaikum {sapaan} *{nama}* (RM {no_rm}),\n\n";
const PESAN_JADWAL = '*{hari_tanggal}* pukul *{jam}*\nTerapis: {terapis}\nKode: *{kode}*\n\n';
const PESAN_PENUTUP = '*Rumah Sehat NBC*\nJl. Raya Serang Cibarusah, Serang Baru, Bekasi';
// Baris yang data uniknya kosong tidak ikut terkirim (kecuali {sapaan})
const PESAN_JENIS = {
  terjadwal: { judul: 'Booking terjadwal', kata: KATA_BOOKING,
    teks: `${PESAN_SALAM}Booking terapi sudah kami catat:\n${PESAN_JADWAL}Balas pesan ini bila ingin mengganti waktu.\n\n${PESAN_PENUTUP}` },
  pindah: { judul: 'Pindah waktu', kata: KATA_BOOKING.concat('jadwal_lama'),
    teks: `${PESAN_SALAM}Jadwal terapi sudah dipindah.\nJadwal lama: {jadwal_lama}\nJadwal baru:\n${PESAN_JADWAL}${PESAN_PENUTUP}` },
  konfirmasi: { judul: 'Terkonfirmasi', kata: KATA_BOOKING,
    teks: `${PESAN_SALAM}Terima kasih, kehadirannya sudah dikonfirmasi:\n${PESAN_JADWAL}Mohon datang sedikit lebih awal.\n\n${PESAN_PENUTUP}` },
  pengingat: { judul: 'Pengingat jadwal', kata: KATA_BOOKING,
    teks: `${PESAN_SALAM}Mengingatkan jadwal terapi:\n${PESAN_JADWAL}Balas *YA* bila bisa hadir, atau *UBAH* bila ingin mengganti waktu.\n\n${PESAN_PENUTUP}` },
  sesi: { judul: 'Jadwal sesi/kontrol tanpa booking', kata: ['sapaan', 'nama', 'no_rm', 'kode', 'hari_tanggal', 'sesi'],
    teks: `${PESAN_SALAM}Mengingatkan jadwal terapi berikutnya:\n*{hari_tanggal}*\nKeterangan: {sesi}\nKode: *{kode}*\n\nJamnya belum ditentukan. Balas pesan ini dengan jam yang diinginkan.\n\n${PESAN_PENUTUP}` },
  batal: { judul: 'Booking batal', kata: KATA_BOOKING,
    teks: `${PESAN_SALAM}Booking terapi berikut sudah dibatalkan:\n${PESAN_JADWAL}Bila ingin dijadwalkan ulang, balas pesan ini dengan hari dan jam yang diinginkan.\n\n${PESAN_PENUTUP}` },
  tidak_datang: { judul: 'Tidak datang', kata: KATA_BOOKING,
    teks: `${PESAN_SALAM}Kami menunggu kehadirannya pada jadwal terapi:\n${PESAN_JADWAL}Semoga dalam keadaan baik. Bila ingin dijadwalkan ulang, balas pesan ini dengan hari dan jam yang diinginkan.\n\n${PESAN_PENUTUP}` }
};
// Pesan otomatis. Bawaan mati sampai dinyalakan di menu CRM (Script Property PESAN_OTOMATIS, bukan rahasia).
const PESAN_CARA = ['otomatis', 'manual', 'mati'];
const PESAN_OTOMATIS_BAWAAN = {
  aktif: false, jam: 16,
  mode: { terjadwal: 'otomatis', pindah: 'otomatis', konfirmasi: 'manual', pengingat: 'otomatis', sesi: 'otomatis', batal: 'otomatis', tidak_datang: 'manual' }
};
const PESAN_JAM_KIRIM = ['07:00', '21:00']; // di luar jam ini pesan otomatis menunggu
const PESAN_KEDALUWARSA_MS = 24 * 60 * 60 * 1000;
const PESAN_MACET_MS = 10 * 60 * 1000;
// Status salinan malam (satu baris), ditulis proyek Apps Script terpisah: backend/Salinan.gs
const SALINAN_HEADERS = ['id', 'jam_coba', 'status', 'galat', 'jam_berhasil', 'nama_salinan', 'jumlah_pasien'];
const SLOT_MENIT = 60;
// Bawaan bila Administrator belum mengubah lewat menu Jadwal (0 = Ahad … 6 = Sabtu)
const JADWAL_BAWAAN = {
  ruangan: 4,
  jam: {
    0: ['09:00', '19:00'], 1: ['09:00', '21:00'], 2: ['09:00', '21:00'], 3: ['09:00', '21:00'],
    4: ['09:00', '21:00'], 5: ['14:00', '17:00'], 6: ['09:00', '21:00']
  }
};
// Jadwal kerja staf. Pola mingguan berlaku sejak berlaku_mulai; UbahKerja menimpanya untuk satu tanggal.
const HARI_KERJA = ['ahad', 'senin', 'selasa', 'rabu', 'kamis', 'jumat', 'sabtu'];
const POLA_HEADERS = ['id', 'created_at', 'user_id', 'nama', 'berlaku_mulai',
  'senin', 'selasa', 'rabu', 'kamis', 'jumat', 'sabtu', 'ahad', 'diubah_oleh'];
const UBAH_KERJA_HEADERS = ['id', 'created_at', 'tanggal', 'user_id', 'nama', 'kode', 'catatan', 'diubah_oleh', 'jam_diubah'];
// Harus sama dengan app.js (dijaga tests/kerja.test.js)
const SHIFT_KERJA = { s1: ['09:00', '17:00'], s2: ['11:00', '19:00'], s3: ['13:00', '21:00'] };
const TIDAK_MASUK = ['libur', 'izin', 'sakit'];
const VISIT_STEPS = ['registrasi', 'konsultasi', 'terapi', 'selesai'];
const LOGIN_MAX_FAIL = 5;
// Kunci bertahap per 5 kali gagal berturut-turut: 15 menit, 1 jam, lalu 24 jam
const LOGIN_LOCK_STEPS_MS = [15 * 60 * 1000, 60 * 60 * 1000, 24 * 60 * 60 * 1000];

function getProp_(key) {
  return (PropertiesService.getScriptProperties().getProperty(key) || '').trim();
}

function getDbMode_() {
  const mode = getProp_('DB_MODE').toLowerCase();
  if (mode === 'supabase' || mode === 'sheets') return mode;
  return (getProp_('SUPABASE_URL') && getProp_('SUPABASE_SECRET_KEY')) ? 'supabase' : 'sheets';
}

function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

// ---------------- Akun Pengguna & Sesi ----------------
function toBool_(v) {
  return v === true || String(v).trim().toLowerCase() === 'true';
}

function normUsername_(u) {
  return String(u === undefined || u === null ? '' : u).trim().toLowerCase();
}

function normNoId_(v) {
  return String(v === undefined || v === null ? '' : v).trim();
}

// PIN tidak pernah disimpan apa adanya: SHA-256 dari "salt:pin", diberi awalan
// "sha256:" agar Sheets tidak menafsirkan hasilnya sebagai angka.
function hashPin_(pin, salt) {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, `${salt}:${pin}`, Utilities.Charset.UTF_8);
  return 'sha256:' + bytes.map(b => ((b + 256) % 256).toString(16).padStart(2, '0')).join('');
}

function listUsersRaw_() {
  return sheetToObjects_('Pengguna', USER_HEADERS).map(u => Object.assign(u, {
    username: normUsername_(u.username),
    no_id: normNoId_(u.no_id),
    freelance_sejak: visitDate_(u.freelance_sejak),
    role: storedRole_(u),
    tampil_terapis: toBool_(u.tampil_terapis),
    aktif: toBool_(u.aktif)
  }));
}

// Sebelum ada level Administrator, 'admin' berarti akses penuh. Baris lama itu dikenali
// dari hak_akses yang kosong; akun Admin baru selalu punya hak_akses berawalan "v1:".
function storedRole_(u) {
  const role = String(u.role || '').trim();
  if (role === 'admin') return String(u.hak_akses || '').trim() ? 'admin' : 'administrator';
  return role === 'administrator' || role.indexOf('lv_') === 0 ? role : 'terapis';
}

// Hanya hak yang dikenal, urut sesuai HAK, berikut hak yang menjadi syaratnya
function cleanHak_(list) {
  const all = new Set(list);
  list.forEach(h => (HAK_SYARAT[h] || []).forEach(x => all.add(x)));
  return Object.keys(HAK).filter(h => all.has(h));
}

function packHak_(list) {
  return `v1:${cleanHak_(list).join(',')}`;
}

// Semua level: tiga bawaan lalu tambahan. Dibaca sekali per permintaan.
let levelMemo_ = null;
function levels_() {
  if (levelMemo_) return levelMemo_;
  const rows = readSheetIfExists_('Level', LEVEL_HEADERS);
  const hakOf = r => cleanHak_(String(r.hak || '').replace(/^v1:/, '').split(','));
  const bawaan = Object.keys(LEVEL_BAWAAN).map(id => {
    const row = rows.find(r => r.id === id);
    return {
      id: id, nama: LEVEL_BAWAAN[id].nama, kelompok: LEVEL_BAWAAN[id].kelompok, bawaan: true,
      hak: id === 'administrator' ? Object.keys(HAK) : (row ? hakOf(row) : cleanHak_(HAK_BAWAAN[id]))
    };
  });
  levelMemo_ = bawaan.concat(rows.filter(r => String(r.id).indexOf('lv_') === 0).map(r => ({
    id: String(r.id), nama: String(r.nama || ''), kelompok: String(r.kelompok || ''), bawaan: false, hak: hakOf(r)
  })));
  return levelMemo_;
}

// Level pengguna. Level yang barisnya hilang dari sheet = tanpa hak, bukan hak bawaan.
function levelOf_(role) {
  return levels_().find(l => l.id === role) || { id: role, nama: 'Level tidak ditemukan', kelompok: '', bawaan: false, hak: [] };
}

function hasHak_(user, hak) {
  return user.hak.indexOf(hak) >= 0;
}

// Boleh mengisi TCM atau Tindakan
function isClinical_(user) {
  return hasHak_(user, 'rm_tcm') || hasHak_(user, 'rm_tindakan');
}

function noHakError_(hak) {
  return jsonResponse_({ ok: false, code: 'FORBIDDEN', error: `Akun Anda tidak punya hak "${HAK[hak]}". Hubungi Administrator.` });
}

// Hanya kolom RM yang boleh diisi pengguna ini
function allowedRecordFields_(fields, user) {
  const out = {};
  Object.keys(fields).forEach(f => {
    const section = Object.keys(RM_SECTIONS).find(s => RM_SECTIONS[s].indexOf(f) >= 0) || 'rm_awal';
    if (hasHak_(user, section)) out[f] = fields[f];
  });
  return out;
}

// Data pengguna yang aman dikirim ke frontend (tanpa pin_salt / pin_hash)
function publicUser_(u) {
  return {
    id: u.id,
    nama: String(u.nama || ''),
    username: u.username,
    no_id: normNoId_(u.no_id),
    role: u.role,
    level_nama: levelOf_(u.role).nama,
    hak: levelOf_(u.role).hak,
    jenis: String(u.jenis || ''),
    freelance_sejak: String(u.freelance_sejak || ''),
    no_wa: String(u.no_wa || ''),
    tampil_terapis: !!u.tampil_terapis,
    aktif: !!u.aktif
  };
}

// Token lama APP_API_TOKEN (masa peralihan) diperlakukan sebagai admin
const LEGACY_ADMIN = {
  id: 'legacy', nama: 'Admin (token lama)', username: '', role: 'administrator', level_nama: 'Administrator', hak: Object.keys(HAK),
  jenis: '', no_wa: '', tampil_terapis: false, aktif: true
};

function scriptProps_() {
  return PropertiesService.getScriptProperties();
}

function createSession_(uid) {
  const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  const exp = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000;
  scriptProps_().setProperty(`sess_${token}`, JSON.stringify({ uid: uid, exp: exp }));
  return { token: token, exp: exp };
}

// Hapus sesi yang kedaluwarsa, atau semua sesi milik `uid` bila diberikan
function purgeSessions_(uid) {
  const props = scriptProps_();
  const all = props.getProperties();
  const now = Date.now();
  Object.keys(all).forEach(key => {
    if (key.indexOf('sess_') !== 0) return;
    let s = null;
    try { s = JSON.parse(all[key]); } catch (e) { s = null; }
    if (!s || s.exp < now || (uid !== undefined && String(s.uid) === String(uid))) {
      props.deleteProperty(key);
    }
  });
}

// Mengembalikan pengguna (publik) pemilik token, atau null bila tidak valid
function authenticate_(token) {
  const t = String(token || '').trim();
  if (!t) return null;
  const legacy = getProp_('APP_API_TOKEN');
  if (legacy && t === legacy) return LEGACY_ADMIN;
  if (!/^[A-Za-z0-9]{32,128}$/.test(t)) return null;
  const raw = scriptProps_().getProperty(`sess_${t}`);
  if (!raw) return null;
  let sess = null;
  try { sess = JSON.parse(raw); } catch (e) { sess = null; }
  if (!sess || !(sess.exp > Date.now())) {
    scriptProps_().deleteProperty(`sess_${t}`);
    return null;
  }
  const user = listUsersRaw_().find(u => String(u.id) === String(sess.uid));
  if (!user || !user.aktif) return null;
  return publicUser_(user);
}

function authError_() {
  return jsonResponse_({ ok: false, code: 'AUTH', error: 'Sesi berakhir atau tidak valid. Silakan masuk kembali.' });
}

// Token lama bersama tidak boleh membuat/mengubah akun: akun yang dibuat lewat
// token lama akan tetap hidup setelah token itu dihapus.
const USER_ADMIN_ACTIONS = ['create_user', 'update_user', 'reset_pin', 'create_level', 'update_level', 'delete_level'];

function legacyForbiddenError_() {
  return jsonResponse_({ ok: false, code: 'FORBIDDEN', error: 'Token lama tidak boleh mengelola pengguna. Masuk dengan akun Administrator.' });
}

function forbiddenError_() {
  return jsonResponse_({ ok: false, code: 'FORBIDDEN', error: 'Hanya Administrator yang boleh melakukan ini.' });
}

// Diawali huruf agar Sheets tidak mengubahnya menjadi angka (mis. "007" → 7)
const USERNAME_RE = /^[a-z][a-z0-9._]{2,29}$/;
const USERNAME_ERROR = 'Nama pengguna 3–30 karakter, diawali huruf: huruf kecil, angka, titik, atau garis bawah.';
const PIN_RE = /^\d{6}$/;
const NO_ID_RE = /^[A-Za-z0-9][A-Za-z0-9.\/-]{0,19}$/;
// Saat masuk cukup batasi panjang & karakter (akun lama berupa angka tetap bisa masuk)
const LOGIN_NAME_RE = /^[a-z0-9._]{1,30}$/;

// Validasi data pengguna; mengembalikan pesan error atau '' bila valid
function validateUser_(u, users) {
  if (!String(u.nama || '').trim()) return 'Nama wajib diisi.';
  if (!USERNAME_RE.test(u.username)) return USERNAME_ERROR;
  if (users.some(x => x.username === u.username && String(x.id) !== String(u.id))) {
    return 'Nama pengguna sudah dipakai.';
  }
  if (u.no_id) {
    if (!NO_ID_RE.test(u.no_id)) return 'Nomor ID maksimal 20 karakter: huruf, angka, titik, garis miring, atau tanda hubung.';
    const owner = users.find(x => x.no_id.toLowerCase() === u.no_id.toLowerCase() && String(x.id) !== String(u.id));
    if (owner) return `Nomor ID ${u.no_id} sudah dipakai ${owner.nama}.`;
  }
  return '';
}

// Kolom username & no_id dipaksa format teks agar Sheets tidak menafsirkannya (mis. "007" → 7)
function formatUserSheet_() {
  const sheet = getOrCreateSheet_('Pengguna', USER_HEADERS);
  const head = ensureHeaders_(sheet, USER_HEADERS);
  ['username', 'no_id', 'freelance_sejak'].forEach(h => sheet.getRange(1, head.indexOf(h) + 1, sheet.getMaxRows(), 1).setNumberFormat('@'));
}

// Catatan gagal masuk disimpan di Script Properties (tahan lama, tidak hilang seperti cache)
function loginFailKey_(username) {
  return `loginfail_${username}`;
}

function readLoginFail_(username) {
  try {
    return JSON.parse(scriptProps_().getProperty(loginFailKey_(username)) || 'null') || { fails: 0, lockUntil: 0 };
  } catch (e) {
    return { fails: 0, lockUntil: 0 };
  }
}

function recordLoginFail_(username) {
  const rec = readLoginFail_(username);
  rec.fails = (rec.fails || 0) + 1;
  if (rec.fails % LOGIN_MAX_FAIL === 0) {
    const cycle = rec.fails / LOGIN_MAX_FAIL;
    rec.lockUntil = Date.now() + LOGIN_LOCK_STEPS_MS[Math.min(cycle, LOGIN_LOCK_STEPS_MS.length) - 1];
  }
  scriptProps_().setProperty(loginFailKey_(username), JSON.stringify(rec));
}

function clearLoginFail_(username) {
  scriptProps_().deleteProperty(loginFailKey_(username));
}

function countActiveAdmins_(users) {
  return users.filter(u => u.role === 'administrator' && u.aktif).length;
}

// Kolom hak_akses pengguna kini hanya salinan hak levelnya saat disimpan (penanda akun Admin
// baru, dan dipakai bila Code.gs versi lama dipasang lagi). Yang berlaku selalu hak level.
function hakAksesText_(role) {
  return role === 'administrator' ? '' : packHak_(levelOf_(role).hak);
}

// ---- Level akun ----
// Validasi isian level; `id` = level yang sedang diubah. Mengembalikan { error } atau { fields }.
function checkLevel_(d, id) {
  const nama = String(d.nama || '').replace(/\s+/g, ' ').trim();
  if (!nama || nama.length > 40) return { error: 'Nama level wajib diisi, maksimal 40 karakter.' };
  if (levels_().some(l => l.id !== id && l.nama.toLowerCase() === nama.toLowerCase())) return { error: 'Nama level sudah dipakai.' };
  const kelompok = String(d.kelompok || '');
  if (['', 'admin', 'terapis'].indexOf(kelompok) < 0) return { error: 'Kelompok jadwal kerja tidak dikenali.' };
  const hak = cleanHak_(Array.isArray(d.hak) ? d.hak : []);
  if (!hak.length) return { error: 'Centang minimal satu hak akses.' };
  return { fields: { nama: nama, hak: packHak_(hak), kelompok: kelompok } };
}

function handleSaveLevel_(body, user) {
  const now = new Date().toISOString();
  const id = String(body.id || '');
  const old = id ? levels_().find(l => l.id === id) : null;
  if (id === 'administrator') return jsonResponse_({ ok: false, error: 'Administrator selalu punya semua hak dan tidak bisa diubah.' });
  if (body.action === 'update_level' && !old) return jsonResponse_({ ok: false, error: 'Level tidak ditemukan.' });
  const d = body.data || {};
  // Nama & kelompok level bawaan tetap
  const res = checkLevel_(old && old.bawaan ? { nama: old.nama, kelompok: old.kelompok, hak: d.hak } : d, id);
  if (res.error) return jsonResponse_({ ok: false, error: res.error });
  const fields = Object.assign(res.fields, { diubah_oleh: user.nama, jam_diubah: now });
  const newId = old ? id : `lv_${Utilities.getUuid()}`;
  if (!old || !updateSheetRowById_('Level', LEVEL_HEADERS, id, fields)) {
    appendObjectsToSheet_('Level', LEVEL_HEADERS, [Object.assign({ id: newId, created_at: now }, fields)], ['nama']);
  }
  levelMemo_ = null;
  return jsonResponse_({ ok: true, data: levelOf_(newId) });
}

function handleDeleteLevel_(body) {
  const level = levels_().find(l => l.id === String(body.id || ''));
  if (!level) return jsonResponse_({ ok: false, error: 'Level tidak ditemukan.' });
  if (level.bawaan) return jsonResponse_({ ok: false, error: `Level ${level.nama} tidak bisa dihapus.` });
  const n = listUsersRaw_().filter(u => u.role === level.id).length;
  if (n) return jsonResponse_({ ok: false, error: `Level ${level.nama} masih punya ${n} anggota. Pindahkan dulu ke level lain.` });
  deleteSheetRowById_('Level', LEVEL_HEADERS, level.id);
  levelMemo_ = null;
  return jsonResponse_({ ok: true });
}

function handleCreateUser_(body) {
  const d = body.data || {};
  const users = listUsersRaw_();
  const role = d.role || 'terapis';
  if (!levels_().some(l => l.id === role)) return jsonResponse_({ ok: false, error: 'Level akun tidak dikenali.' });
  const u = {
    id: Utilities.getUuid(),
    created_at: new Date().toISOString(),
    nama: String(d.nama || '').trim(),
    username: normUsername_(d.username),
    no_id: role === 'administrator' ? '' : normNoId_(d.no_id),
    role: role,
    jenis: d.jenis === 'freelance' ? 'freelance' : 'tetap',
    freelance_sejak: d.jenis === 'freelance' ? visitDate_(d.freelance_sejak) : '',
    no_wa: normalizePhone_(d.no_wa),
    tampil_terapis: d.tampil_terapis === undefined ? levelOf_(role).kelompok === 'terapis' : toBool_(d.tampil_terapis),
    aktif: true,
    hak_akses: hakAksesText_(role)
  };
  const err = validateUser_(u, users);
  if (err) return jsonResponse_({ ok: false, error: err });
  const pin = String(d.pin || '').trim();
  if (!PIN_RE.test(pin)) return jsonResponse_({ ok: false, error: 'PIN harus 6 digit angka.' });
  u.pin_salt = Utilities.getUuid();
  u.pin_hash = hashPin_(pin, u.pin_salt);
  formatUserSheet_();
  appendObjectsToSheet_('Pengguna', USER_HEADERS, [u], ['username', 'no_id', 'freelance_sejak']);
  return jsonResponse_({ ok: true, data: publicUser_(u) });
}

function handleUpdateUser_(body) {
  const d = body.data || {};
  const users = listUsersRaw_();
  const current = users.find(u => String(u.id) === String(body.id));
  if (!current) return jsonResponse_({ ok: false, error: 'Pengguna tidak ditemukan.' });

  // Aplikasi versi lama masih mengirim hak per akun: jangan pura-pura tersimpan
  if (Array.isArray(d.hak)) return jsonResponse_({ ok: false, error: 'Hak akses kini diatur per level. Muat ulang halaman ini.' });

  const merged = Object.assign({}, current);
  if (d.nama !== undefined) merged.nama = String(d.nama).trim();
  if (d.username !== undefined) merged.username = normUsername_(d.username);
  if (d.role !== undefined) {
    if (!levels_().some(l => l.id === d.role)) return jsonResponse_({ ok: false, error: 'Level akun tidak dikenali.' });
    merged.role = d.role;
  }
  merged.hak_akses = hakAksesText_(merged.role);
  if (d.no_id !== undefined) merged.no_id = normNoId_(d.no_id);
  if (merged.role === 'administrator') merged.no_id = '';
  if (d.jenis !== undefined) merged.jenis = d.jenis === 'freelance' ? 'freelance' : 'tetap';
  if (d.freelance_sejak !== undefined) merged.freelance_sejak = visitDate_(d.freelance_sejak);
  // Tindakannya selama menjadi terapis tetap tidak ikut ditagihkan
  if (current.jenis !== 'freelance' && merged.jenis === 'freelance' && !merged.freelance_sejak) merged.freelance_sejak = todayWib_();
  if (merged.jenis !== 'freelance') merged.freelance_sejak = '';
  if (d.no_wa !== undefined) merged.no_wa = normalizePhone_(d.no_wa);
  if (d.tampil_terapis !== undefined) merged.tampil_terapis = toBool_(d.tampil_terapis);
  if (d.aktif !== undefined) merged.aktif = toBool_(d.aktif);

  const err = validateUser_(merged, users);
  if (err) return jsonResponse_({ ok: false, error: err });
  const after = users.map(u => (String(u.id) === String(merged.id) ? merged : u));
  if (countActiveAdmins_(after) === 0) {
    return jsonResponse_({ ok: false, error: 'Harus ada minimal satu Administrator aktif.' });
  }
  // Upah dicocokkan lewat nama di RM: ganti nama/jenis akan menghilangkan yang belum dibayar
  if (current.jenis === 'freelance' && (merged.jenis !== 'freelance' || namaKey_(merged.nama) !== namaKey_(current.nama)) &&
    getDbMode_() === 'sheets') {
    const n = upahData_().belum.filter(t => String(t.user.id) === String(current.id)).length;
    if (n) return jsonResponse_({ ok: false, error: `Upah ${current.nama} untuk ${n} tindakan belum dibayar. Bayar dulu sebelum mengganti nama atau jenisnya.` });
  }
  formatUserSheet_();
  updateSheetRowById_('Pengguna', USER_HEADERS, merged.id, {
    nama: merged.nama,
    username: merged.username,
    no_id: merged.no_id,
    role: merged.role,
    jenis: merged.jenis,
    freelance_sejak: merged.freelance_sejak,
    no_wa: merged.no_wa,
    tampil_terapis: merged.tampil_terapis,
    aktif: merged.aktif,
    hak_akses: merged.hak_akses
  });
  if (!merged.aktif) purgeSessions_(merged.id);
  return jsonResponse_({ ok: true, data: publicUser_(merged) });
}

function handleResetPin_(body) {
  const pin = String(body.pin || '').trim();
  if (!PIN_RE.test(pin)) return jsonResponse_({ ok: false, error: 'PIN harus 6 digit angka.' });
  const user = listUsersRaw_().find(u => String(u.id) === String(body.id));
  if (!user) return jsonResponse_({ ok: false, error: 'Pengguna tidak ditemukan.' });
  const salt = Utilities.getUuid();
  updateSheetRowById_('Pengguna', USER_HEADERS, user.id, { pin_salt: salt, pin_hash: hashPin_(pin, salt) });
  purgeSessions_(user.id);
  clearLoginFail_(user.username); // reset PIN oleh admin sekaligus membuka kunci
  return jsonResponse_({ ok: true });
}

function handleLogin_(body) {
  const username = normUsername_(body.username);
  const pin = String(body.pin || '').trim();
  if (!username || !pin) {
    return jsonResponse_({ ok: false, error: 'Nama pengguna dan PIN wajib diisi.' });
  }
  const wrong = () => jsonResponse_({ ok: false, error: 'Nama pengguna atau PIN salah.' });
  let users = listUsersRaw_();
  const adminUser = normUsername_(getProp_('ADMIN_USERNAME'));
  const adminPin = getProp_('ADMIN_PIN');
  if (!users.length && adminUser && adminPin && (!USERNAME_RE.test(adminUser) || !PIN_RE.test(adminPin))) {
    return jsonResponse_({
      ok: false,
      error: `ADMIN_USERNAME atau ADMIN_PIN di Script Properties tidak valid. ${USERNAME_ERROR} PIN harus 6 digit angka.`
    });
  }
  // Nama pengguna yang mustahil valid ditolak tanpa mencatat apa pun
  if (!LOGIN_NAME_RE.test(username)) return wrong();
  const fail = readLoginFail_(username);
  if (fail.lockUntil > Date.now()) {
    const minutes = Math.ceil((fail.lockUntil - Date.now()) / 60000);
    return jsonResponse_({ ok: false, error: `Terlalu banyak percobaan. Coba lagi dalam ${minutes} menit, atau minta admin mereset PIN.` });
  }

  if (!users.length) {
    // Admin pertama dari Script Properties (hanya saat belum ada pengguna sama sekali)
    if (adminUser && adminPin && username === adminUser && pin === adminPin) {
      formatUserSheet_();
      const salt = Utilities.getUuid();
      appendObjectToSheet_('Pengguna', USER_HEADERS, {
        id: Utilities.getUuid(),
        created_at: new Date().toISOString(),
        nama: 'Administrator',
        username: adminUser,
        pin_salt: salt,
        pin_hash: hashPin_(adminPin, salt),
        role: 'administrator',
        jenis: 'tetap',
        no_wa: '',
        tampil_terapis: false,
        aktif: true
      });
      users = listUsersRaw_();
    }
  }

  const user = users.find(u => u.username === username);
  if (!user || hashPin_(pin, user.pin_salt) !== String(user.pin_hash)) {
    recordLoginFail_(username);
    return wrong();
  }
  if (!user.aktif) {
    return jsonResponse_({ ok: false, error: 'Akun nonaktif. Hubungi admin.' });
  }
  clearLoginFail_(username);
  purgeSessions_();
  const sess = createSession_(user.id);
  return jsonResponse_({
    ok: true,
    data: { token: sess.token, expiresAt: new Date(sess.exp).toISOString(), user: publicUser_(user) }
  });
}

function normalizePhone_(phone) {
  let clean = String(phone || '').replace(/\D/g, '');
  if (!clean) return '';
  if (clean.startsWith('0')) clean = '62' + clean.slice(1);
  if (clean.startsWith('8')) clean = '62' + clean;
  return clean;
}

// ---------------- Nomor RM 6 digit ----------------
// Nomor RM angka dilengkapi nol di depan menjadi 6 digit ("123" / 123 → "000123").
// Format lain (mis. NBC-20261201-ABCD) dibiarkan apa adanya.
function normRm_(v) {
  const s = String(v === undefined || v === null ? '' : v).trim();
  return /^\d{1,6}$/.test(s) ? s.padStart(6, '0') : s;
}

function maxNumericRm_(patients) {
  let max = 0;
  patients.forEach(p => {
    const r = normRm_(p.no_rm);
    if (/^\d{6}$/.test(r)) max = Math.max(max, Number(r));
  });
  return max;
}

// Nomor RM berikutnya: RM angka terbesar + 1 (6 digit)
function nextNoRm_(patients) {
  return String(maxNumericRm_(patients) + 1).padStart(6, '0');
}

// Nomor RM yang diketik petugas: 1–6 angka dan belum dipakai. Mengembalikan pesan error atau ''.
function manualRmError_(rm, mode) {
  if (!/^\d{6}$/.test(rm) || Number(rm) === 0) return 'Nomor RM harus berupa angka, maksimal 6 digit.';
  const owner = mode === 'supabase'
    ? (supabaseRequest_(`patients?select=nama&no_rm=eq.${encodeURIComponent(rm)}&limit=1`, 'GET') || [])[0]
    : sheetToObjects_('Pasien', PATIENT_HEADERS).find(p => normRm_(p.no_rm) === rm);
  return owner ? `Nomor RM ${rm} sudah dipakai pasien ${owner.nama}.` : '';
}

// Hanya pasien tanpa RM, antrean, dan booking aktif (salah daftar / ganda) yang boleh dihapus,
// supaya riwayat medis tidak hilang atau kehilangan pemiliknya.
function handleDeletePatient_(body, mode) {
  if (!body.id) return jsonResponse_({ ok: false, error: 'Parameter id wajib diisi.' });
  const enc = encodeURIComponent(body.id);
  const patient = mode === 'supabase'
    ? (supabaseRequest_(`patients?select=id,nama,no_rm&id=eq.${enc}&limit=1`, 'GET') || [])[0]
    : sheetToObjects_('Pasien', PATIENT_HEADERS).find(p => String(p.id) === String(body.id));
  if (!patient) return jsonResponse_({ ok: false, error: 'Data pasien tidak ditemukan. Mungkin sudah dihapus.' });

  const rm = normRm_(patient.no_rm);
  // RM lama bisa tanpa patient_id: dikenali dari nomor RM-nya
  const milik = r => r.patient_id ? String(r.patient_id) === String(patient.id) : !!rm && normRm_(r.no_rm) === rm;
  const sisa = [];
  const catat = (jumlah, nama) => { if (jumlah) sisa.push(`${jumlah} ${nama}`); };
  if (mode === 'supabase') {
    const cari = [`patient_id=eq.${enc}`].concat(rm ? `patient_id=is.null&no_rm=eq.${encodeURIComponent(rm)}` : []);
    catat(cari.reduce((n, q) => n + (supabaseRequest_(`medical_records?select=id&${q}`, 'GET') || []).length, 0), 'rekam medis');
  } else {
    catat(sheetToObjects_('RekamMedis', RECORD_HEADERS).filter(milik).length, 'rekam medis');
    catat(listVisitsRaw_().filter(milik).length, 'kunjungan di antrean');
    catat(listBookingsRaw_().filter(b => milik(b) &&
      (BOOKING_MENUNGGU.indexOf(b.status) >= 0 || (b.status === 'Ubah Jadwal' && !b.pindah_ke))).length, 'booking aktif');
  }
  if (sisa.length) {
    return jsonResponse_({ ok: false, code: 'DIPAKAI', error: `${patient.nama} belum bisa dihapus karena masih punya ${sisa.join(', ')}.` });
  }

  if (mode === 'supabase') supabaseRequest_(`patients?id=eq.${enc}`, 'DELETE');
  else deleteSheetRowById_('Pasien', PATIENT_HEADERS, patient.id);
  return jsonResponse_({ ok: true, id: patient.id });
}

// Kunci pasien ganda tanpa No RM: nama (tanpa beda huruf/spasi) + WA
function patientDupKey_(nama, wa) {
  return `${String(nama || '').toLowerCase().replace(/\s+/g, ' ').trim()}|${normalizePhone_(wa)}`;
}

// Keluhan & tindakan yang diinginkan saat registrasi. Tidak dikirim (halaman versi lama) = tidak diubah.
function patientIntakeFields_(d) {
  const fields = {};
  if (d.keluhan_utama !== undefined) fields.keluhan_utama = String(d.keluhan_utama || '').trim().slice(0, 500);
  if (d.tindakan_diinginkan !== undefined) fields.tindakan_diinginkan = String(d.tindakan_diinginkan || '').trim().slice(0, 100);
  return fields;
}

function cleanJk_(v) {
  const s = String(v || '').trim().toUpperCase();
  return s === 'L' || s === 'P' ? s : '';
}

function handleImportPatients_(body) {
  const rows = body.rows;
  if (!Array.isArray(rows) || !rows.length) return jsonResponse_({ ok: false, error: 'Data import kosong.' });
  // Pratinjau memeriksa seluruh file sekaligus; penyimpanan dikirim per kelompok kecil
  if (body.dryRun && rows.length > 5000) return jsonResponse_({ ok: false, error: 'Maksimal 5000 baris per file.' });
  if (!body.dryRun && rows.length > 500) return jsonResponse_({ ok: false, error: 'Maksimal 500 baris per kiriman.' });
  if (getDbMode_() !== 'sheets') {
    return jsonResponse_({ ok: false, error: 'Import pasien hanya tersedia untuk mode Google Sheets.' });
  }

  const existing = sheetToObjects_('Pasien', PATIENT_HEADERS);
  const rmTaken = new Set(existing.map(p => normRm_(p.no_rm)).filter(Boolean));
  const rmOwner = new Map(existing.map(p => [normRm_(p.no_rm), String(p.nama || '')]));
  // Pasien bernomor non-angka (mis. NBC-…) dicari lewat nama + WA
  const legacyByKey = new Map(existing.filter(p => !/^\d{6}$/.test(normRm_(p.no_rm)))
    .map(p => [patientDupKey_(p.nama, p.no_wa), normRm_(p.no_rm)]));
  const sameName = (a, b) => String(a || '').toLowerCase().replace(/\s+/g, ' ').trim() ===
    String(b || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const keyTaken = new Set(existing.map(p => patientDupKey_(p.nama, p.no_wa)));
  const rmInFile = new Set();
  const keyInFile = new Set();
  let max = maxNumericRm_(existing);
  const results = new Array(rows.length);
  const toWrite = [];

  // Baris ber-No RM diproses dulu supaya nomor baru tidak bentrok dengan nomor lama
  const items = rows.map((r, i) => ({ i: i, r: r || {}, rm: normRm_((r || {}).no_rm) }));
  const ordered = items.filter(x => x.rm).concat(items.filter(x => !x.rm));

  ordered.forEach(x => {
    const r = x.r;
    const nama = String(r.nama || '').trim();
    const waRaw = String(r.no_wa === undefined || r.no_wa === null ? '' : r.no_wa).trim();
    const wa = normalizePhone_(waRaw);
    const done = (status, message, rm) => { results[x.i] = { index: x.i, status: status, no_rm: rm || x.rm, message: message || '' }; };

    if (!nama) return done('error', 'Nama kosong.');
    if (waRaw && (wa.length < 10 || wa.length > 15)) return done('error', 'No WA tidak valid (harus 10–15 digit).');

    const key = patientDupKey_(nama, wa);
    let rm = x.rm;
    if (rm) {
      if (/^\d+$/.test(rm) && rm.length > 6) return done('error', 'No RM angka maksimal 6 digit.');
      if (rmInFile.has(rm)) return done('skip', 'No RM ganda di file.');
      if (rmOwner.has(rm)) {
        const owner = rmOwner.get(rm);
        if (sameName(owner, nama)) return done('skip', 'No RM sudah terdaftar.');
        return done('error', `No RM ${rm} sudah dipakai pasien lain (${owner}).`);
      }
      if (legacyByKey.has(key)) return done('skip', `Sudah terdaftar dengan No RM ${legacyByKey.get(key)}.`);
    } else {
      if (keyInFile.has(key)) return done('skip', 'Nama + WA ganda di file.');
      if (keyTaken.has(key)) return done('skip', 'Nama + WA sudah terdaftar.');
      do { max += 1; rm = String(max).padStart(6, '0'); } while (rmTaken.has(rm));
    }
    if (/^\d{6}$/.test(rm)) max = Math.max(max, Number(rm));
    rmTaken.add(rm);
    rmInFile.add(rm);
    keyInFile.add(key);
    const tgl = String(r.tgl_lahir || '').trim();
    toWrite.push({
      id: Utilities.getUuid(),
      no_rm: rm,
      created_at: new Date().toISOString(),
      nama: nama,
      no_wa: wa,
      jenis_kelamin: cleanJk_(r.jenis_kelamin),
      tgl_lahir: /^\d{4}-\d{2}-\d{2}$/.test(tgl) ? tgl : '',
      alamat: String(r.alamat || '').trim(),
      riwayat_alergi: String(r.riwayat_alergi || '').trim()
    });
    done('ok', '', rm);
  });

  if (!body.dryRun && toWrite.length) {
    appendObjectsToSheet_('Pasien', PATIENT_HEADERS, toWrite, ['no_rm']);
  }
  const counts = { ok: 0, skip: 0, error: 0 };
  results.forEach(r => { counts[r.status] += 1; });
  return jsonResponse_({ ok: true, data: { results: results, counts: counts } });
}

// ---------------- Antrean Kunjungan (Status Pasien) ----------------
function todayWib_() {
  return Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd');
}

// Tanggal kunjungan sebagai yyyy-MM-dd. Bila Sheets sempat mengubahnya menjadi
// Date (dibaca sebagai ISO oleh sheetToObjects_), dikembalikan ke tanggal WIB.
function visitDate_(v) {
  const s = String(v === undefined || v === null ? '' : v).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  return s && !isNaN(d.getTime()) ? Utilities.formatDate(d, 'Asia/Jakarta', 'yyyy-MM-dd') : '';
}

function listVisitsRaw_() {
  return sheetToObjects_('Kunjungan', VISIT_HEADERS).map(v => Object.assign(v, {
    tanggal: visitDate_(v.tanggal),
    no_rm: normRm_(v.no_rm),
    status: VISIT_STEPS.indexOf(v.status) >= 0 ? v.status : 'registrasi'
  }));
}

function visitsOnlySheetsError_() {
  return jsonResponse_({ ok: false, error: 'Antrean pasien hanya tersedia untuk mode Google Sheets.' });
}

// Sheet tambahan baru dibuat saat baris pertama disimpan, bukan saat dibaca
function readSheetIfExists_(name, headers) {
  const ss = getSpreadsheet_();
  return ss && ss.getSheetByName(name) ? sheetToObjects_(name, headers) : [];
}

function listSteril_() {
  return readSheetIfExists_('Sterilisasi', STERIL_HEADERS);
}

function visitTindakan_(rec) {
  return layananList_(rec && rec.layanan).map((jenis, i) => ({ jenis: jenis, terapis: String(rec[`terapis_tindakan_${i + 1}`] || '') }));
}

// Antrean satu tanggal + dari semua tanggal: kunjungan yang sterilisasinya belum lengkap dan
// kunjungan hari sebelumnya yang belum Selesai
function visitsWithSteril_(tanggal) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(tanggal || '')) ? tanggal : todayWib_();
  const today = todayWib_();
  const needSteril = v => v.status === 'selesai' && v.wajib_steril === 'ya';
  const tertinggal = v => v.status !== 'selesai' && v.tanggal && v.tanggal < today;
  const visits = listVisitsRaw_()
    .filter(v => v.tanggal === day || needSteril(v) || tertinggal(v))
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  // Terapis konsultasi & tindakan diambil dari RM yang tertaut
  const records = visits.some(v => v.record_id) ? sheetToObjects_('RekamMedis', RECORD_HEADERS) : [];
  const recordById = new Map(records.map(r => [String(r.id), r]));
  const sterilByVisit = new Map();
  listSteril_().forEach(s => {
    const key = String(s.visit_id);
    sterilByVisit.set(key, (sterilByVisit.get(key) || []).concat(s));
  });
  visits.forEach(v => {
    const rec = v.record_id ? recordById.get(String(v.record_id)) : null;
    if (!rec && v.status !== 'selesai') v.record_id = ''; // RM-nya sudah dihapus: tawarkan isi RM lagi
    Object.assign(v, {
      terapis: String((rec && rec.terapis) || '') || v.terapis,
      tindakan: visitTindakan_(rec),
      steril: sterilByVisit.get(String(v.id)) || []
    });
  });
  return {
    data: visits.filter(v => v.tanggal === day),
    belumSelesai: visits.filter(tertinggal).sort((a, b) => String(a.tanggal).localeCompare(String(b.tanggal))),
    sterilBelum: visits.filter(v => needSteril(v) &&
      v.tindakan.some(t => !v.steril.some(s => s.tindakan === t.jenis)))
  };
}

// Simpan / perbaiki catatan sterilisasi satu tindakan. Mengisi butuh hak steril;
// memperbaiki isian orang lain butuh hak steril_lain.
function handleSaveSteril_(body, user) {
  const d = body.data || {};
  const jenis = String(body.tindakan || '').trim();
  const visit = listVisitsRaw_().find(v => String(v.id) === String(body.visit_id));
  if (!body.visit_id || !visit) return jsonResponse_({ ok: false, error: 'Kunjungan tidak ditemukan.' });
  if (STERIL_ALAT.concat(STERIL_ALAT_LAMA).indexOf(d.alat) < 0) return jsonResponse_({ ok: false, error: 'Pilih keterangan alat.' });
  if (STERIL_PAKAIAN.indexOf(d.pakaian) < 0) return jsonResponse_({ ok: false, error: 'Pilih keterangan pakaian/kain.' });
  if (d.tempat !== STERIL_TEMPAT) return jsonResponse_({ ok: false, error: 'Tempat terapi harus sudah dibersihkan.' });
  const now = new Date().toISOString();
  const isi = { alat: d.alat, pakaian: d.pakaian, tempat: d.tempat, catatan: String(d.catatan || '').trim().slice(0, 300) };

  const old = listSteril_().find(s => String(s.visit_id) === String(visit.id) && s.tindakan === jenis);
  if (old) {
    if (!hasHak_(user, 'steril_lain') && String(old.petugas_id) !== String(user.id)) {
      return jsonResponse_({
        ok: false, code: 'CONFLICT', data: old,
        error: `Sterilisasi ${jenis} sudah diisi ${old.petugas}. Akun Anda tidak bisa memperbaiki isian orang lain.`
      });
    }
    const fields = Object.assign(isi, { diubah_oleh: user.nama, jam_diubah: now });
    updateSheetRowById_('Sterilisasi', STERIL_HEADERS, old.id, fields);
    return jsonResponse_({ ok: true, data: Object.assign(old, fields) });
  }

  if (['terapi', 'selesai'].indexOf(visit.status) < 0) {
    return jsonResponse_({ ok: false, error: 'Sterilisasi diisi mulai tahap Tindakan Terapi.' });
  }
  const tindakan = visitTindakan_(visit.record_id ? findRecord_(visit.record_id, 'sheets') : null).find(t => t.jenis === jenis);
  if (!tindakan) return jsonResponse_({ ok: false, error: 'Tindakan ini tidak ada di rekam medis pasien. Muat ulang antrean.' });
  const row = Object.assign({
    id: Utilities.getUuid(),
    created_at: now,
    tanggal: visit.tanggal,
    visit_id: visit.id,
    record_id: visit.record_id,
    no_rm: visit.no_rm,
    nama_pasien: visit.nama_pasien,
    tindakan: jenis,
    terapis: tindakan.terapis
  }, isi, { petugas_id: user.id, petugas: user.nama, jam: now, diubah_oleh: '', jam_diubah: '' });
  appendObjectsToSheet_('Sterilisasi', STERIL_HEADERS, [row], ['tanggal', 'no_rm', 'catatan']);
  return jsonResponse_({ ok: true, data: row });
}

// Masukkan pasien ke antrean hari ini. Mengembalikan { error } atau { visit }.
function addVisit_(patientId, user, terapis) {
  const patient = sheetToObjects_('Pasien', PATIENT_HEADERS).find(p => String(p.id) === String(patientId));
  if (!patientId || !patient) return { error: 'Pasien tidak ditemukan.' };
  const day = todayWib_();
  const active = listVisitsRaw_().some(v =>
    v.tanggal === day && String(v.patient_id) === String(patient.id) && v.status !== 'selesai');
  if (active) return { error: `${patient.nama} sudah ada di antrean hari ini.` };
  // RM hari ini yang belum punya kunjungan (mis. kartunya sempat dihapus) dipakai lagi, supaya tidak diisi dua kali
  const dipakai = new Set(listVisitsRaw_().map(v => String(v.record_id)));
  const rec = sheetToObjects_('RekamMedis', RECORD_HEADERS).filter(r => String(r.patient_id) === String(patient.id) &&
    visitDate_(r.tanggal_kunjungan) === day && !dipakai.has(String(r.id))).pop();
  const now = new Date().toISOString();
  const visit = {
    id: Utilities.getUuid(),
    created_at: now,
    tanggal: day,
    patient_id: patient.id,
    no_rm: normRm_(patient.no_rm),
    nama_pasien: String(patient.nama || ''),
    status: 'registrasi',
    terapis: terapis || String((rec && rec.terapis) || ''),
    record_id: rec ? rec.id : '',
    jam_registrasi: now,
    jam_konsultasi: '',
    jam_terapi: '',
    jam_selesai: '',
    diubah_oleh: user.nama,
    oleh_registrasi: user.nama,
    oleh_selesai: '',
    wajib_steril: ''
  };
  appendObjectsToSheet_('Kunjungan', VISIT_HEADERS, [visit], ['tanggal', 'no_rm']);
  return { visit: visit };
}

// Booking yang dimaksud saat pasien datang pukul `jam`: paling awal yang slotnya belum habis, atau yang terakhir
function bookingDatang_(bookings, jam) {
  const urut = bookings.slice().sort((a, b) => a.jam.localeCompare(b.jam));
  return urut.find(b => toMinutes_(b.jam) + SLOT_MENIT > toMinutes_(jam)) || urut[urut.length - 1];
}

// Kartu antrean yang dipakai bersama untuk booking ini: yang belum selesai, atau yang selesainya setelah
// jam booking dimulai. Kartu yang selesai sebelumnya milik kedatangan lain; pasien kembali = kartu baru.
function visitBooking_(b) {
  const visits = listVisitsRaw_().filter(v => v.tanggal === b.tanggal && String(v.patient_id) === String(b.patient_id));
  return visits.find(v => v.status !== 'selesai') ||
    visits.filter(v => b.tanggal !== todayWib_() || !v.jam_selesai || wibText_(v.jam_selesai) >= `${b.tanggal} ${b.jam}`).pop();
}

// Pasien datang: masuk antrean, dan booking-nya hari ini (bila ada) ikut menjadi Datang.
// Mengembalikan { error } atau { visit }.
function arriveVisit_(patientId, user, terapis) {
  const day = todayWib_();
  const booking = bookingDatang_(listBookingsRaw_().filter(b => b.tanggal === day &&
    String(b.patient_id) === String(patientId) && BOOKING_MENUNGGU.indexOf(b.status) >= 0), jamWib_());
  const res = addVisit_(patientId, user, terapis || (booking ? booking.terapis : ''));
  if (booking && res.visit) changeBooking_(booking, { status: 'Datang', visit_id: res.visit.id }, user);
  return res;
}

function handleCreateVisit_(body, user) {
  const res = arriveVisit_(body.patient_id, user, '');
  return jsonResponse_(res.error ? { ok: false, error: res.error } : { ok: true, data: res.visit });
}

// RM bertanggal hari ini yang disimpan tanpa lewat kartu antrean: pakai kunjungan hari ini yang belum
// punya RM, atau masukkan pasien ke antrean. Mengembalikan 'tertaut', 'masuk', atau '' (tidak ada perubahan).
function autoVisitRecord_(rec, user) {
  const day = todayWib_();
  if (!rec.patient_id || visitDate_(rec.tanggal_kunjungan) !== day) return '';
  const visits = listVisitsRaw_().filter(v => v.tanggal === day && String(v.patient_id) === String(rec.patient_id));
  const kosong = visits.filter(v => !v.record_id);
  const visit = kosong.find(v => v.status !== 'selesai') || kosong.pop();
  if (visit) return linkVisitRecord_(visit.id, rec, user) ? 'tertaut' : '';
  if (visits.some(v => v.status !== 'selesai') || !hasHak_(user, 'antrean')) return '';
  const res = arriveVisit_(rec.patient_id, user, rec.terapis);
  return res.visit && linkVisitRecord_(res.visit.id, rec, user) ? 'masuk' : '';
}

function handleMoveVisit_(body, user) {
  const from = VISIT_STEPS.indexOf(body.from);
  const to = VISIT_STEPS.indexOf(body.to);
  if (from < 0 || to < 0 || Math.abs(to - from) !== 1) {
    return jsonResponse_({ ok: false, error: 'Status hanya bisa maju atau mundur satu tahap.' });
  }
  const hak = to < from ? 'mundur_antrean' : (body.to === 'selesai' ? 'selesai' : 'antrean');
  if (!hasHak_(user, hak)) return noHakError_(hak);
  const keTerapi = body.from === 'konsultasi' && body.to === 'terapi';
  if (keTerapi && !hasHak_(user, 'rm_tindakan')) return noHakError_('rm_tindakan');
  const visit = listVisitsRaw_().find(v => String(v.id) === String(body.id));
  if (!body.id || !visit) return jsonResponse_({ ok: false, error: 'Kunjungan tidak ditemukan.' });
  if (visit.status !== body.from) {
    return jsonResponse_({ ok: false, code: 'CONFLICT', error: `Status ${visit.nama_pasien} sudah diubah petugas lain. Daftar dimuat ulang.` });
  }
  if (body.from === 'registrasi' && !visit.record_id) {
    return jsonResponse_({ ok: false, error: `Isi data awal RM ${visit.nama_pasien} dulu sebelum pindah ke Konsultasi. Bila tombolnya belum ada, muat ulang halaman.` });
  }
  if (keTerapi && !rmLengkap_(visit.record_id && findRecord_(visit.record_id, 'sheets'))) {
    return jsonResponse_({ ok: false, error: `Lengkapi RM ${visit.nama_pasien} dulu: isi Tindakan Terapi dan terapisnya.` });
  }
  const fields = { status: body.to, diubah_oleh: user.nama };
  if (to > from) fields[`jam_${body.to}`] = new Date().toISOString();
  else fields[`jam_${body.from}`] = '';
  if (body.to === 'selesai') Object.assign(fields, { oleh_selesai: user.nama, wajib_steril: 'ya' });
  if (body.from === 'selesai') Object.assign(fields, { oleh_selesai: '', wajib_steril: '' });
  const terapis = String(body.terapis || '').trim();
  if (terapis) fields.terapis = terapis;
  updateSheetRowById_('Kunjungan', VISIT_HEADERS, visit.id, fields);
  return jsonResponse_({ ok: true, data: Object.assign(visit, fields) });
}

// RM lengkap = jenis tindakan sudah diisi (terapisnya dijaga checkTindakan_); syarat masuk Tindakan Terapi
function rmLengkap_(rec) {
  return !!rec && layananList_(rec.layanan).length > 0;
}

// RM yang disimpan ditautkan ke kunjungannya. Bila pengisinya berhak atas Tindakan dan RM-nya
// lengkap, pasien pindah ke Tindakan Terapi; selain itu pasien di Konsultasi menunggu
// dilengkapi Terapis. Selesai tetap ditekan petugas. `rec` = { id, terapis, layanan }.
function linkVisitRecord_(visitId, rec, user) {
  const visit = listVisitsRaw_().find(v => String(v.id) === String(visitId));
  if (!visit) return false;
  const fields = { record_id: rec.id, diubah_oleh: user.nama };
  if (!visit.terapis && rec.terapis) fields.terapis = rec.terapis;
  const target = hasHak_(user, 'rm_tindakan') && rmLengkap_(rec) ? 'terapi' : 'konsultasi';
  if (VISIT_STEPS.indexOf(visit.status) < VISIT_STEPS.indexOf(target)) {
    const now = new Date().toISOString();
    fields.status = target;
    if (target === 'terapi') fields.jam_terapi = now;
    if (!visit.jam_konsultasi) fields.jam_konsultasi = now;
  }
  return updateSheetRowById_('Kunjungan', VISIT_HEADERS, visit.id, fields);
}

// ---------------- Booking & Jadwal Terapi ----------------
function listBookingsRaw_() {
  return readSheetIfExists_('Booking', BOOKING_HEADERS).map(b => Object.assign(b, {
    tanggal: visitDate_(b.tanggal),
    no_rm: normRm_(b.no_rm),
    no_wa: String(b.no_wa || ''),
    terapis: String(b.terapis || '')
  }));
}

function listLibur_() {
  return readSheetIfExists_('Libur', LIBUR_HEADERS).map(l => Object.assign(l, {
    tanggal: visitDate_(l.tanggal), terapis: String(l.terapis || ''), keterangan: String(l.keterangan || '')
  }));
}

function jadwalKlinik_() {
  try {
    return JSON.parse(getProp_('JADWAL_KLINIK') || 'null') || JADWAL_BAWAAN;
  } catch (e) {
    return JADWAL_BAWAAN;
  }
}

function toMinutes_(jam) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(jam || ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
}

// Jam mulai booking pada satu tanggal menurut jam buka hari itu
function slotsOf_(cfg, tanggal) {
  const range = cfg.jam[new Date(`${tanggal}T00:00:00Z`).getUTCDay()];
  const slots = [];
  if (!range) return slots;
  for (let m = toMinutes_(range[0]); m + SLOT_MENIT <= toMinutes_(range[1]); m += SLOT_MENIT) {
    slots.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  }
  return slots;
}

function slotPassed_(tanggal, jam) {
  const today = todayWib_();
  if (tanggal !== today) return tanggal < today;
  return toMinutes_(jam) + SLOT_MENIT <= toMinutes_(Utilities.formatDate(new Date(), 'Asia/Jakarta', 'HH:mm'));
}

function jamText_(jam) {
  return String(jam).replace(':', '.');
}

// Urutan staf menurut nomor ID (T2 sebelum T10); yang belum punya nomor ID di akhir, menurut nama
function urutNoId_(a, b) {
  const kunci = u => normNoId_(u.no_id).toLowerCase().replace(/\d+/g, n => n.padStart(20, '0'));
  const x = kunci(a);
  const y = kunci(b);
  if (!x !== !y) return x ? -1 : 1;
  return x.localeCompare(y) || String(a.nama || '').localeCompare(String(b.nama || ''));
}

function terapisNames_() {
  return listUsersRaw_().filter(u => u.aktif && u.tampil_terapis).sort(urutNoId_).map(u => String(u.nama || ''));
}

// ---- Jadwal kerja staf ----
function weekdayOf_(tanggal) {
  return new Date(`${tanggal}T00:00:00Z`).getUTCDay();
}

function addDays_(tanggal, n) {
  return new Date(Date.parse(`${tanggal}T00:00:00Z`) + n * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// Semua data jadwal kerja, dibaca sekali per permintaan
function kerjaData_() {
  return {
    cfg: jadwalKlinik_(),
    users: listUsersRaw_().filter(u => u.aktif).map(u => Object.assign(u, { nama: String(u.nama || '') })),
    libur: listLibur_(),
    pola: readSheetIfExists_('PolaKerja', POLA_HEADERS)
      .map(p => Object.assign(p, { berlaku_mulai: visitDate_(p.berlaku_mulai) }))
      .sort((a, b) => a.berlaku_mulai.localeCompare(b.berlaku_mulai)),
    ubah: readSheetIfExists_('UbahKerja', UBAH_KERJA_HEADERS).map(x => Object.assign(x, { tanggal: visitDate_(x.tanggal) }))
  };
}

// Jam buka tanggal itu [buka, tutup], atau null bila klinik tutup/libur
function bukaKlinik_(k, tanggal) {
  return k.libur.some(l => l.tanggal === tanggal && !l.terapis) ? null : (k.cfg.jam[weekdayOf_(tanggal)] || null);
}

// Shift yang muat penuh di jam buka; bila tidak ada (mis. Jumat) cukup "masuk"
function pilihanShift_(range) {
  if (!range) return [];
  const list = Object.keys(SHIFT_KERJA).filter(s =>
    toMinutes_(SHIFT_KERJA[s][0]) >= toMinutes_(range[0]) && toMinutes_(SHIFT_KERJA[s][1]) <= toMinutes_(range[1]));
  return list.length ? list : ['masuk'];
}

// Terapis bawaannya dibagi 2 shift: yang pertama dan yang terakhir
function shiftBawaan_(range) {
  const list = pilihanShift_(range);
  return list.length > 1 ? [list[0], list[list.length - 1]] : list;
}

function jamKerja_(kode, range) {
  if (!range || !kode || TIDAK_MASUK.indexOf(kode) >= 0) return null;
  if (!SHIFT_KERJA[kode]) return range;
  const mulai = toMinutes_(SHIFT_KERJA[kode][0]) > toMinutes_(range[0]) ? SHIFT_KERJA[kode][0] : range[0];
  const akhir = toMinutes_(SHIFT_KERJA[kode][1]) < toMinutes_(range[1]) ? SHIFT_KERJA[kode][1] : range[1];
  return toMinutes_(akhir) > toMinutes_(mulai) ? [mulai, akhir] : null;
}

function kodePola_(k, user, tanggal) {
  const p = k.pola.filter(x => String(x.user_id) === String(user.id) && x.berlaku_mulai <= tanggal).pop();
  return p ? String(p[HARI_KERJA[weekdayOf_(tanggal)]] || '') : '';
}

// Jadwal satu staf pada satu tanggal. kode '' = belum diisi, 'tutup' = klinik tutup.
function kerjaStaf_(k, user, tanggal) {
  const range = bukaKlinik_(k, tanggal);
  if (!range) return { kode: 'tutup', jam: null, ubah: false, catatan: '', oleh: '' };
  // Tanda libur dari tombol di Booking berlaku di atas perubahan & pola
  const l = user.tampil_terapis && k.libur.find(x => x.tanggal === tanggal && x.terapis === user.nama);
  if (l) return { kode: 'libur', jam: null, ubah: true, catatan: l.keterangan, oleh: String(l.dibuat_oleh || '') };
  const u = k.ubah.find(x => x.tanggal === tanggal && String(x.user_id) === String(user.id));
  const kode = u ? String(u.kode) : kodePola_(k, user, tanggal);
  return { kode: kode, jam: jamKerja_(kode, range), ubah: !!u, catatan: u ? String(u.catatan || '') : '', oleh: u ? String(u.diubah_oleh || '') : '' };
}

// Alasan terapis (menurut nama di booking) tidak bisa menerima pasien pada jam itu, atau ''.
// Yang belum diisi jadwalnya dianggap bisa sepanjang jam buka.
function kerjaError_(k, nama, tanggal, jam) {
  const list = k.users.filter(u => u.tampil_terapis && u.nama === nama).map(u => kerjaStaf_(k, u, tanggal));
  const muat = x => !x.kode || x.kode === 'tutup' || (x.jam && toMinutes_(jam) >= toMinutes_(x.jam[0]) &&
    toMinutes_(jam) + SLOT_MENIT <= toMinutes_(x.jam[1]));
  if (!list.length || list.some(muat)) return '';
  const kerja = list.find(x => x.jam);
  return kerja ? `${nama} bekerja pukul ${jamText_(kerja.jam[0])}–${jamText_(kerja.jam[1])} pada tanggal ini.`
    : `${nama} ${TIDAK_MASUK.indexOf(list[0].kode) >= 0 ? list[0].kode : 'libur'} pada tanggal ini.`;
}

// Booking menunggu (hari ini dan seterusnya) yang terapisnya tidak bekerja pada jam itu
function bookingBentrok_(k) {
  const today = todayWib_();
  return listBookingsRaw_().filter(b => b.tanggal >= today && b.terapis && BOOKING_MENUNGGU.indexOf(b.status) >= 0)
    .map(b => ({ id: b.id, tanggal: b.tanggal, jam: b.jam, nama_pasien: String(b.nama_pasien || ''), terapis: b.terapis,
      alasan: kerjaError_(k, b.terapis, b.tanggal, b.jam) }))
    .filter(b => b.alasan)
    .sort((a, b) => `${a.tanggal} ${a.jam}`.localeCompare(`${b.tanggal} ${b.jam}`));
}

// Ringkasan per nama terapis untuk menu Booking. kunci = libur menurut pola (diatur di Jadwal Kerja).
function terapisKerja_(k, tanggal) {
  const out = {};
  k.users.filter(u => u.tampil_terapis).forEach(u => {
    const x = kerjaStaf_(k, u, tanggal);
    if (!x.kode || x.kode === 'tutup') { out[u.nama] = { kode: '', jam: null, kunci: false }; return; }
    const lama = out[u.nama];
    if (lama && (!lama.kode || lama.jam)) return; // nama kembar: pakai yang bisa bekerja
    out[u.nama] = { kode: x.kode, jam: x.jam, kunci: !x.jam && !x.ubah };
  });
  return out;
}

// Bagian jam buka yang tidak tertutup oleh jam kerja mana pun
function jamKosong_(range, kerja) {
  const out = [];
  let mulai = range[0];
  kerja.slice().sort((a, b) => a[0].localeCompare(b[0])).forEach(j => {
    if (toMinutes_(j[0]) > toMinutes_(mulai)) out.push([mulai, j[0]]);
    if (toMinutes_(j[1]) > toMinutes_(mulai)) mulai = j[1];
  });
  if (toMinutes_(mulai) < toMinutes_(range[1])) out.push([mulai, range[1]]);
  return out;
}

function stafKerja_(k) {
  return k.users.map(u => Object.assign(u, { kelompok: levelOf_(u.role).kelompok })).filter(u => u.kelompok)
    .sort((a, b) => a.kelompok.localeCompare(b.kelompok) || urutNoId_(a, b));
}

// Jadwal kerja satu minggu (Senin–Ahad) yang memuat `tanggal`
function jadwalKerja_(tanggal, user) {
  const today = todayWib_();
  const day = isIsoDate_(String(tanggal || '')) ? tanggal : today;
  const mulai = addDays_(day, -((weekdayOf_(day) + 6) % 7));
  const tanggals = [0, 1, 2, 3, 4, 5, 6].map(i => addDays_(mulai, i));
  const k = kerjaData_();
  const staf = stafKerja_(k).map(u => {
    const pola = k.pola.filter(p => String(p.user_id) === String(u.id));
    const kini = pola.filter(p => p.berlaku_mulai <= today).pop();
    return {
      id: u.id, nama: u.nama, role: u.kelompok, // 'admin' | 'terapis'
      hari: tanggals.map(t => kerjaStaf_(k, u, t)),
      // Pola yang berlaku hari ini, lalu yang direncanakan
      pola: pola.filter(p => p === kini || p.berlaku_mulai > today).map(p => ({
        mulai: p.berlaku_mulai, oleh: String(p.diubah_oleh || ''),
        hari: HARI_KERJA.reduce((o, h, i) => Object.assign(o, { [i]: String(p[h] || '') }), {})
      }))
    };
  });
  return {
    mulai: mulai,
    hariIni: today,
    hari: tanggals.map((t, i) => {
      const buka = bukaKlinik_(k, t);
      const tutup = k.libur.find(l => l.tanggal === t && !l.terapis);
      const kerja = role => staf.filter(s => s.role === role && s.hari[i].kode).map(s => s.hari[i]);
      const terapis = kerja('terapis');
      const admin = kerja('admin');
      const cek = buka && t >= today;
      return {
        tanggal: t, buka: buka, keterangan: tutup ? tutup.keterangan : '',
        pilihan: pilihanShift_(buka), bawaan: shiftBawaan_(buka),
        // Hanya diperiksa bila level itu sudah ada yang diisi jadwalnya
        tanpaTerapis: cek && terapis.length
          ? shiftBawaan_(buka).filter(s => !terapis.some(x => x.jam && (x.kode === s || x.kode === 'masuk' || s === 'masuk'))) : [],
        tanpaAdmin: cek && admin.length ? jamKosong_(buka, admin.filter(x => x.jam).map(x => x.jam)) : []
      };
    }),
    // Pilihan per hari (0 = Ahad) untuk formulir pola mingguan
    mingguan: [0, 1, 2, 3, 4, 5, 6].map(h => {
      const buka = k.cfg.jam[h] || null;
      return { buka: buka, pilihan: pilihanShift_(buka), bawaan: shiftBawaan_(buka) };
    }),
    staf: staf,
    // Berisi nama pasien: hanya untuk yang boleh melihat booking
    bentrok: hasHak_(user, 'lihat_booking') ? bookingBentrok_(k) : []
  };
}

function handleSavePolaKerja_(body, user) {
  const staf = stafKerja_(kerjaData_()).find(u => String(u.id) === String(body.user_id));
  if (!staf) return jsonResponse_({ ok: false, error: 'Staf tidak ditemukan.' });
  const mulai = String(body.mulai || '');
  if (!isIsoDate_(mulai) || mulai < todayWib_()) return jsonResponse_({ ok: false, error: 'Tanggal mulai berlaku paling awal hari ini.' });
  if (!body.hari || typeof body.hari !== 'object') return jsonResponse_({ ok: false, error: 'Pola masih kosong.' });
  const cfg = jadwalKlinik_();
  const urut = [1, 2, 3, 4, 5, 6, 0];
  const kode = h => String(body.hari[h] || '');
  // Semua dikosongkan = staf tanpa pola tetap; selain itu setiap hari buka wajib diisi
  if (urut.some(kode)) {
    const salah = urut.find(h => cfg.jam[h] && pilihanShift_(cfg.jam[h]).concat('libur').indexOf(kode(h)) < 0);
    if (salah !== undefined) return jsonResponse_({ ok: false, error: `Pilih shift atau Libur untuk hari ${HARI_KERJA[salah].replace(/^./, c => c.toUpperCase())}.` });
  }
  const now = new Date().toISOString();
  const row = { id: Utilities.getUuid(), created_at: now, user_id: staf.id, nama: staf.nama, berlaku_mulai: mulai, diubah_oleh: user.nama };
  urut.forEach(h => { row[HARI_KERJA[h]] = cfg.jam[h] ? kode(h) : ''; });
  const lama = kerjaData_().pola.filter(p => String(p.user_id) === String(staf.id) && p.berlaku_mulai >= mulai);
  appendObjectsToSheet_('PolaKerja', POLA_HEADERS, [row], ['berlaku_mulai']);
  // Pola baru berlaku seterusnya, jadi pola sejak tanggal itu tidak dipakai lagi
  lama.forEach(p => deleteSheetRowById_('PolaKerja', POLA_HEADERS, p.id));
  return jsonResponse_({ ok: true, terdampak: bookingBentrok_(kerjaData_()).filter(b => staf.tampil_terapis && b.terapis === staf.nama).length });
}

// Ubah jadwal satu staf pada satu tanggal; kode '' = kembali mengikuti pola
function handleSaveHariKerja_(body, user) {
  const k = kerjaData_();
  const staf = stafKerja_(k).find(u => String(u.id) === String(body.user_id));
  if (!staf) return jsonResponse_({ ok: false, error: 'Staf tidak ditemukan.' });
  const tanggal = String(body.tanggal || '');
  const kode = String(body.kode || '');
  if (!isIsoDate_(tanggal)) return jsonResponse_({ ok: false, error: 'Tanggal tidak valid.' });
  if (tanggal < todayWib_()) return jsonResponse_({ ok: false, error: 'Jadwal yang sudah lewat tidak bisa diubah.' });
  const buka = bukaKlinik_(k, tanggal);
  if (!buka) return jsonResponse_({ ok: false, error: 'Klinik libur pada tanggal ini.' });
  if (kode && pilihanShift_(buka).concat(TIDAK_MASUK).indexOf(kode) < 0) {
    return jsonResponse_({ ok: false, error: 'Shift ini tidak tersedia pada tanggal tersebut.' });
  }
  const lama = k.ubah.filter(x => x.tanggal === tanggal && String(x.user_id) === String(staf.id));
  if (kode) {
    const now = new Date().toISOString();
    const fields = { nama: staf.nama, kode: kode, catatan: String(body.catatan || '').trim().slice(0, 200), diubah_oleh: user.nama, jam_diubah: now };
    if (lama.length) updateSheetRowById_('UbahKerja', UBAH_KERJA_HEADERS, lama[0].id, fields);
    else {
      appendObjectsToSheet_('UbahKerja', UBAH_KERJA_HEADERS,
        [Object.assign({ id: Utilities.getUuid(), created_at: now, tanggal: tanggal, user_id: staf.id }, fields)], ['tanggal', 'catatan']);
    }
  } else {
    lama.forEach(x => deleteSheetRowById_('UbahKerja', UBAH_KERJA_HEADERS, x.id));
  }
  if (staf.tampil_terapis) {
    k.libur.filter(l => l.tanggal === tanggal && l.terapis === staf.nama).forEach(l => deleteSheetRowById_('Libur', LIBUR_HEADERS, l.id));
  }
  return jsonResponse_({ ok: true, terdampak: bookingBentrok_(kerjaData_())
    .filter(b => staf.tampil_terapis && b.terapis === staf.nama && b.tanggal === tanggal).length });
}

// Pesan error bila booking tidak muat di slot, atau ''. `ignoreId` = booking yang sedang dipindah/diubah.
// Booking lain milik pasien yang sama pada tanggal itu
function bookingPasien_(b, bookings, ignoreId) {
  return bookings.filter(x => x.tanggal === b.tanggal && String(x.id) !== String(ignoreId || '') &&
    String(x.patient_id) === String(b.patient_id) && BOOKING_MENGISI.indexOf(x.status) >= 0);
}

function slotError_(b, bookings, ignoreId) {
  const cfg = jadwalKlinik_();
  const libur = listLibur_().filter(l => l.tanggal === b.tanggal);
  const tutup = libur.find(l => !l.terapis);
  if (tutup) return `Klinik libur pada tanggal ini${tutup.keterangan ? ` (${tutup.keterangan})` : ''}.`;
  if (slotsOf_(cfg, b.tanggal).indexOf(b.jam) < 0) return 'Jam ini di luar jam buka klinik.';
  const kerja = b.terapis ? kerjaError_(kerjaData_(), b.terapis, b.tanggal, b.jam) : '';
  if (kerja) return kerja;
  const others = bookings.filter(x => x.tanggal === b.tanggal && String(x.id) !== String(ignoreId || ''));
  const milik = bookingPasien_(b, bookings, ignoreId);
  if (milik.some(x => x.jam === b.jam)) return `${b.nama_pasien} sudah punya booking pukul ${jamText_(b.jam)} pada tanggal ini.`;
  if (milik.length >= BOOKING_PER_PASIEN) return `${b.nama_pasien} sudah punya ${BOOKING_PER_PASIEN} booking pada tanggal ini (pukul ${milik.map(x => jamText_(x.jam)).join(' dan ')}).`;
  const same = others.filter(x => x.jam === b.jam && BOOKING_MENGISI.indexOf(x.status) >= 0);
  if (same.length >= cfg.ruangan) return `Pukul ${jamText_(b.jam)} sudah penuh (${cfg.ruangan} ruangan).`;
  if (b.terapis && same.some(x => x.terapis === b.terapis)) return `${b.terapis} sudah punya pasien pukul ${jamText_(b.jam)}.`;
  return '';
}

function bookingLog_(user, text) {
  return `${Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm')} ${user.nama}: ${text}`;
}

// Ubah booking tersimpan sambil mencatat petugas & jamnya
function changeBooking_(b, fields, user, note) {
  const all = Object.assign({}, fields, {
    diubah_oleh: user.nama,
    jam_diubah: new Date().toISOString(),
    riwayat: [b.riwayat, bookingLog_(user, note || fields.status)].filter(Boolean).join('\n')
  });
  updateSheetRowById_('Booking', BOOKING_HEADERS, b.id, all);
  return Object.assign(b, all);
}

// Pasien yang menurut RM punya sesi/kontrol pada `day` tetapi belum punya booking atau kunjungan.
// Hanya RM terbaru tiap pasien yang dipakai, karena jadwal lama bisa sudah diganti.
function withoutTime_(day, bookings) {
  if (day < todayWib_()) return [];
  const newer = (a, b) => visitDate_(a.tanggal_kunjungan).localeCompare(visitDate_(b.tanggal_kunjungan)) ||
    String(a.created_at).localeCompare(String(b.created_at));
  const last = new Map();
  const program = new Map();
  sheetToObjects_('RekamMedis', RECORD_HEADERS).forEach(r => {
    const key = String(r.patient_id || '');
    if (!key) return;
    if (!last.has(key) || newer(r, last.get(key)) >= 0) last.set(key, r);
    if (r.kategori_pasien === 'pengobatan' && (!program.has(key) || newer(r, program.get(key)) >= 0)) program.set(key, r);
  });
  const skip = new Set(bookings.filter(b => b.tanggal === day).map(b => String(b.patient_id))
    .concat(listVisitsRaw_().filter(v => v.tanggal === day).map(v => String(v.patient_id))));
  const out = [];
  last.forEach((r, key) => {
    if (skip.has(key)) return;
    const dates = sessionDates_((program.get(key) || {}).jadwal_sesi);
    const n = dates.indexOf(day) + 1;
    if (!n && visitDate_(r.jadwal_kontrol) !== day) return;
    out.push({
      patient_id: key, nama_pasien: String(r.nama_pasien || ''), no_rm: normRm_(r.no_rm),
      alasan: n ? `Sesi ${n} dari ${dates.length}` : 'Kontrol'
    });
  });
  return out.sort((a, b) => a.nama_pasien.localeCompare(b.nama_pasien));
}

function jadwalHarian_(tanggal) {
  const today = todayWib_();
  const day = isIsoDate_(String(tanggal || '')) ? tanggal : today;
  const cfg = jadwalKlinik_();
  const bookings = listBookingsRaw_();
  const libur = listLibur_();
  const tutup = libur.find(l => l.tanggal === day && !l.terapis);
  const kerja = terapisKerja_(kerjaData_(), day);
  const visitIds = new Set(listVisitsRaw_().map(v => String(v.id)));
  const byVisit = hitung_(bookings.filter(b => b.status === 'Datang' && b.visit_id), b => String(b.visit_id));
  const byTime = (a, b) => `${a.tanggal} ${a.jam} ${a.created_at}`.localeCompare(`${b.tanggal} ${b.jam} ${b.created_at}`);
  return {
    tanggal: day,
    hariIni: today,
    jamSekarang: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'HH:mm'),
    slots: tutup ? [] : slotsOf_(cfg, day),
    ruangan: cfg.ruangan,
    tutup: tutup ? { keterangan: tutup.keterangan } : null,
    terapis: terapisNames_(),
    terapisLibur: Object.keys(kerja).filter(n => kerja[n].kode && !kerja[n].jam),
    terapisKerja: kerja,
    // antrean_ada = false: kunjungannya sudah dihapus, booking boleh dikembalikan.
    // antrean_bersama: kartunya juga dipakai booking lain, jadi booking ini boleh dikembalikan tanpa menghapus kartu
    bookings: bookings.filter(b => b.tanggal === day).sort(byTime)
      .map(b => Object.assign(b, {
        antrean_ada: visitIds.has(String(b.visit_id)),
        antrean_bersama: b.status === 'Datang' && byVisit.get(String(b.visit_id)) > 1
      })),
    belumJam: tutup ? [] : withoutTime_(day, bookings),
    jadwalUlang: bookings.filter(b => b.status === 'Ubah Jadwal' && !b.pindah_ke).sort(byTime),
    terlewat: bookings.filter(b => b.tanggal < today && BOOKING_MENUNGGU.indexOf(b.status) >= 0).sort(byTime),
    pengaturan: {
      jam: cfg.jam,
      ruangan: cfg.ruangan,
      libur: libur.filter(l => !l.terapis && l.tanggal >= today).map(l => ({ tanggal: l.tanggal, keterangan: l.keterangan }))
        .sort((a, b) => a.tanggal.localeCompare(b.tanggal))
    }
  };
}

// Tiga pemakaian: booking baru; `id` = ubah keluhan/terapis/tindakan/catatan; `from_id` = pindah waktu
function handleSaveBooking_(body, user) {
  const d = body.data || {};
  const bookings = listBookingsRaw_();
  const text = (v, max) => String(v || '').trim().slice(0, max);
  const isi = { terapis: text(d.terapis, 100), tindakan: text(d.tindakan, 100), catatan: text(d.catatan, 300) };
  const refId = body.id || body.from_id;
  const old = refId ? bookings.find(b => String(b.id) === String(refId)) : null;
  if (refId && !old) return jsonResponse_({ ok: false, error: 'Booking tidak ditemukan.' });
  // Halaman yang belum dimuat ulang tidak mengirim keluhan: pertahankan yang tersimpan
  isi.keluhan_utama = text(d.keluhan_utama === undefined && old ? old.keluhan_utama : d.keluhan_utama, 500);
  if (isi.terapis && !(old && old.terapis === isi.terapis) && terapisNames_().indexOf(isi.terapis) < 0) {
    return jsonResponse_({ ok: false, error: 'Terapis tidak ada di daftar terapis aktif.' });
  }

  if (body.id) {
    if (BOOKING_MENUNGGU.indexOf(old.status) < 0) {
      return jsonResponse_({ ok: false, code: 'CONFLICT', error: `Booking ini sudah berstatus ${old.status}. Jadwal dimuat ulang.` });
    }
    const err = isi.terapis !== old.terapis ? slotError_(Object.assign({}, old, isi), bookings, old.id) : '';
    if (err) return jsonResponse_({ ok: false, error: err });
    return jsonResponse_({ ok: true, data: changeBooking_(old, isi, user, 'isi booking diubah') });
  }

  if (old && (BOOKING_MENUNGGU.concat('Ubah Jadwal').indexOf(old.status) < 0 || old.pindah_ke)) {
    return jsonResponse_({ ok: false, code: 'CONFLICT', error: 'Booking ini sudah diubah petugas lain. Jadwal dimuat ulang.' });
  }
  const patientId = old ? old.patient_id : d.patient_id;
  const patient = sheetToObjects_('Pasien', PATIENT_HEADERS).find(p => String(p.id) === String(patientId));
  if (!patientId || !patient) return jsonResponse_({ ok: false, error: 'Pilih pasien terlebih dahulu.' });
  if (!isIsoDate_(String(d.tanggal || ''))) return jsonResponse_({ ok: false, error: 'Tanggal booking tidak valid.' });
  if (toMinutes_(d.jam) < 0) return jsonResponse_({ ok: false, error: 'Pilih jam booking.' });
  if (slotPassed_(d.tanggal, d.jam)) return jsonResponse_({ ok: false, error: 'Waktu ini sudah lewat.' });
  const row = Object.assign({
    id: Utilities.getUuid(),
    created_at: new Date().toISOString(),
    tanggal: d.tanggal,
    jam: d.jam,
    patient_id: patient.id,
    no_rm: normRm_(patient.no_rm),
    nama_pasien: String(patient.nama || ''),
    no_wa: normalizePhone_(patient.no_wa)
  }, isi, {
    status: 'Terjadwal',
    visit_id: '',
    pindah_dari: old ? old.id : '',
    pindah_ke: '',
    dibuat_oleh: user.nama,
    diubah_oleh: '',
    jam_diubah: '',
    riwayat: bookingLog_(user, old ? `Terjadwal (pindah dari ${old.tanggal} ${jamText_(old.jam)})` : 'Terjadwal')
  });
  const err = slotError_(row, bookings, old ? old.id : '');
  if (err) return jsonResponse_({ ok: false, error: err });
  // Booking kedua pada hari yang sama harus disengaja: petugas memastikan dulu, lalu dikirim ulang dengan `kedua`
  const lain = bookingPasien_(row, bookings, old ? old.id : '')[0];
  if (lain && body.kedua !== true) {
    return jsonResponse_({
      ok: false, code: 'BOOKING_KEDUA',
      error: `${row.nama_pasien} sudah punya booking pukul ${jamText_(lain.jam)}${lain.tindakan ? ` (${lain.tindakan})` : ''} pada tanggal ini.`
    });
  }
  appendObjectsToSheet_('Booking', BOOKING_HEADERS, [row], BOOKING_TEXT_COLS);
  if (old) {
    changeBooking_(old, { status: 'Ubah Jadwal', pindah_ke: row.id }, user, `Ubah Jadwal ke ${row.tanggal} ${jamText_(row.jam)}`);
  }
  return jsonResponse_({ ok: true, data: row, waOtomatis: antrePesan_(row, old ? 'pindah' : 'terjadwal', user) });
}

function handleSetBookingStatus_(body, user) {
  const bookings = listBookingsRaw_();
  const b = bookings.find(x => String(x.id) === String(body.id));
  if (!body.id || !b) return jsonResponse_({ ok: false, error: 'Booking tidak ditemukan.' });
  if (b.status !== body.from || b.pindah_ke) {
    return jsonResponse_({ ok: false, code: 'CONFLICT', error: `Booking ${b.nama_pasien} sudah diubah petugas lain. Jadwal dimuat ulang.` });
  }
  const to = String(body.to || '');
  if ((BOOKING_NEXT[b.status] || []).indexOf(to) < 0) {
    return jsonResponse_({ ok: false, error: `Status ${b.status} tidak bisa diubah menjadi ${to}.` });
  }
  const today = todayWib_();
  const fields = { status: to };
  let antrean;

  if (to === 'Datang') {
    // Pasien mungkin sudah di antrean (tanpa lewat booking, atau lewat booking sebelumnya): tautkan saja
    let visit = visitBooking_(b);
    antrean = visit ? 'ikut' : 'baru';
    if (!visit) {
      if (b.tanggal !== today) return jsonResponse_({ ok: false, error: 'Datang hanya bisa ditekan pada hari booking.' });
      const res = addVisit_(b.patient_id, user, b.terapis);
      if (res.error) return jsonResponse_({ ok: false, error: res.error });
      visit = res.visit;
    }
    fields.visit_id = visit.id;
  }
  if (to === 'Tidak datang' && (b.tanggal > today ||
    (b.tanggal === today && toMinutes_(b.jam) > toMinutes_(Utilities.formatDate(new Date(), 'Asia/Jakarta', 'HH:mm'))))) {
    return jsonResponse_({ ok: false, error: 'Waktu booking belum tiba.' });
  }
  if (to === 'Terjadwal') {
    const bersama = bookings.some(x => x !== b && x.status === 'Datang' && b.visit_id && String(x.visit_id) === String(b.visit_id));
    if (b.status === 'Datang' && !bersama && listVisitsRaw_().some(v => String(v.id) === String(b.visit_id))) {
      return jsonResponse_({ ok: false, error: 'Pasien masih ada di antrean. Hapus dulu dari antrean bila salah tekan.' });
    }
    // Pada hari yang sama jam yang sudah lewat tetap boleh, mis. pasien ternyata datang terlambat
    if (b.tanggal < today) return jsonResponse_({ ok: false, error: 'Tanggal booking sudah lewat. Buat booking baru.' });
    const err = slotError_(b, bookings, b.id);
    if (err) return jsonResponse_({ ok: false, error: err });
    fields.visit_id = '';
  }
  const dariBatal = b.status === 'Batal' && to === 'Terjadwal';
  changeBooking_(b, fields, user, to === 'Terjadwal' ? 'dikembalikan ke Terjadwal' : to);
  const jenis = dariBatal ? jenisBooking_(b)[0] : { Terkonfirmasi: 'konfirmasi', Batal: 'batal', 'Tidak datang': 'tidak_datang' }[to];
  return jsonResponse_({ ok: true, data: b, antrean: antrean, waOtomatis: antrePesan_(b, jenis, user, dariBatal) });
}

// Tandai / batalkan libur. terapis kosong = klinik (hak atur_klinik).
function handleSetLibur_(body, user) {
  const tanggal = String(body.tanggal || '');
  const terapis = String(body.terapis || '').trim();
  if (!isIsoDate_(tanggal)) return jsonResponse_({ ok: false, error: 'Tanggal libur tidak valid.' });
  const hak = terapis ? 'booking' : 'atur_klinik';
  if (!hasHak_(user, hak)) return noHakError_(hak);
  const same = listLibur_().filter(l => l.tanggal === tanggal && l.terapis === terapis);
  if (!body.libur && terapis) {
    // Izin/sakit/libur yang diisi di Jadwal Kerja ikut dibuka
    const k = kerjaData_();
    const ids = k.users.filter(u => u.tampil_terapis && u.nama === terapis).map(u => String(u.id));
    const tutupHari = k.ubah.filter(x => x.tanggal === tanggal && ids.indexOf(String(x.user_id)) >= 0 && TIDAK_MASUK.indexOf(String(x.kode)) >= 0);
    k.libur = k.libur.filter(l => !(l.tanggal === tanggal && l.terapis === terapis));
    k.ubah = k.ubah.filter(x => tutupHari.indexOf(x) < 0);
    const sisa = terapisKerja_(k, tanggal)[terapis];
    if (sisa && sisa.kode && !sisa.jam) {
      return jsonResponse_({ ok: false, error: `${terapis} libur menurut pola mingguan. Pilih shiftnya di Jadwal Kerja.` });
    }
    tutupHari.forEach(x => deleteSheetRowById_('UbahKerja', UBAH_KERJA_HEADERS, x.id));
  }
  if (!body.libur) {
    same.forEach(l => deleteSheetRowById_('Libur', LIBUR_HEADERS, l.id));
  } else if (!same.length) {
    if (terapis && terapisNames_().indexOf(terapis) < 0) return jsonResponse_({ ok: false, error: 'Terapis tidak ditemukan.' });
    appendObjectsToSheet_('Libur', LIBUR_HEADERS, [{
      id: Utilities.getUuid(), created_at: new Date().toISOString(), tanggal: tanggal, terapis: terapis,
      keterangan: String(body.keterangan || '').trim().slice(0, 100), dibuat_oleh: user.nama
    }], ['tanggal', 'keterangan']);
  }
  // Booking yang sudah ada tidak dibatalkan otomatis; petugas diberi tahu jumlahnya
  const terdampak = body.libur ? listBookingsRaw_().filter(b => b.tanggal === tanggal &&
    BOOKING_MENUNGGU.indexOf(b.status) >= 0 && (!terapis || b.terapis === terapis)).length : 0;
  return jsonResponse_({ ok: true, terdampak: terdampak });
}

function handleSaveJadwal_(body) {
  const d = body.data || {};
  const ruangan = Number(d.ruangan);
  if (!Number.isInteger(ruangan) || ruangan < 1 || ruangan > 50) return jsonResponse_({ ok: false, error: 'Jumlah ruangan harus 1 sampai 50.' });
  const jam = {};
  for (let h = 0; h < 7; h++) {
    const r = (d.jam || {})[h];
    if (!r) { jam[h] = null; continue; }
    const buka = toMinutes_(r[0]);
    const tutup = toMinutes_(r[1]);
    if (buka < 0 || tutup < 0 || tutup - buka < SLOT_MENIT) {
      return jsonResponse_({ ok: false, error: 'Jam tutup harus minimal 60 menit setelah jam buka.' });
    }
    jam[h] = [r[0], r[1]];
  }
  const cfg = { ruangan: ruangan, jam: jam };
  scriptProps_().setProperty('JADWAL_KLINIK', JSON.stringify(cfg));
  return jsonResponse_({ ok: true, data: cfg });
}

// ---------------- Upah Terapis Freelance ----------------
function namaKey_(nama) {
  return String(nama || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

// Hari bayar untuk terapi pada `tanggal`: Jumat–Senin → Selasa, Selasa–Kamis → Jumat
function tglBayar_(tanggal) {
  return addDays_(tanggal, [2, 1, 3, 2, 1, 4, 3][weekdayOf_(tanggal)]);
}

function isHariBayar_(tanggal) {
  return isIsoDate_(tanggal) && [2, 5].indexOf(weekdayOf_(tanggal)) >= 0;
}

// Periode terapi yang dibayar pada hari bayar itu
function periodeBayar_(bayar) {
  return { mulai: addDays_(bayar, weekdayOf_(bayar) === 2 ? -4 : -3), akhir: addDays_(bayar, -1) };
}

// Semua tindakan sejak UPAH_MULAI beserta status bayarnya. Upah dihitung per tindakan pada kunjungan
// yang sudah Selesai; satu tindakan (kunjungan + jenis) hanya bisa dibayar satu kali.
function upahData_() {
  const byName = new Map();
  listUsersRaw_().forEach(u => byName.set(namaKey_(u.nama), (byName.get(namaKey_(u.nama)) || []).concat(u)));
  const semuaVisit = listVisitsRaw_();
  const visits = semuaVisit.filter(v => v.tanggal >= UPAH_MULAI);
  const records = sheetToObjects_('RekamMedis', RECORD_HEADERS);
  const recById = new Map(records.map(r => [String(r.id), r]));

  const bayar = readSheetIfExists_('Upah', UPAH_HEADERS).filter(b => !b.jam_batal).map(b => Object.assign(b, {
    bayar: visitDate_(b.bayar), mulai: visitDate_(b.mulai), akhir: visitDate_(b.akhir)
  }));
  const bayarById = new Map(bayar.map(b => [String(b.id), Object.assign(b, { item: [] })]));
  // Rincian tanpa pembayaran yang sah (dibatalkan / gagal di tengah) diabaikan
  const lunas = new Set();
  readSheetIfExists_('UpahRinci', UPAH_RINCI_HEADERS).forEach(r => {
    const b = bayarById.get(String(r.upah_id));
    if (!b) return;
    lunas.add(`${r.visit_id}|${r.jenis}`);
    b.item.push({ visit_id: String(r.visit_id), terapis: String(r.terapis), tanggal: visitDate_(r.tanggal), no_rm: normRm_(r.no_rm), jenis: String(r.jenis), nominal: Number(r.nominal) });
  });
  const terakhir = new Map(); // hari bayar terakhir tiap terapis
  bayar.forEach(b => { const k = String(b.user_id); if (!(terakhir.get(k) >= b.bayar)) terakhir.set(k, b.bayar); });

  const umum = {};
  const khusus = {};
  readSheetIfExists_('TarifUpah', TARIF_HEADERS).forEach(t => {
    const k = String(t.user_id || '');
    const isi = k ? (khusus[k] = khusus[k] || {}) : umum;
    isi[t.jenis] = Number(t.nominal);
  });
  const tarif = (userId, jenis) => {
    const n = (khusus[userId] || {})[jenis];
    return n !== undefined ? n : (umum[jenis] !== undefined ? umum[jenis] : null);
  };

  const belum = [];
  const belumSelesai = [];
  const namaAsing = new Map();
  const periksa = (rec, tanggal, noRm, visit) => visitTindakan_(rec).forEach(t => {
    if (visit && lunas.has(`${visit.id}|${t.jenis}`)) return;
    const users = byName.get(namaKey_(t.terapis)) || [];
    if (users.length !== 1) {
      // Nama tidak dikenal, atau dipakai dua akun yang salah satunya freelance: tidak bisa dipastikan milik siapa
      if (!users.length || users.some(u => u.jenis === 'freelance')) {
        const n = t.terapis || TIDAK_TERCATAT;
        namaAsing.set(n, (namaAsing.get(n) || 0) + 1);
      }
      return;
    }
    const user = users[0];
    if (user.jenis !== 'freelance' || tanggal < user.freelance_sejak) return;
    const item = { user: user, visit_id: visit ? String(visit.id) : '', terapis: t.terapis, tanggal: tanggal, no_rm: noRm, jenis: t.jenis, nominal: tarif(String(user.id), t.jenis) };
    if (!visit || visit.status !== 'selesai') {
      belumSelesai.push(Object.assign(item, { alasan: visit ? 'Antrean belum ditekan Selesai' : 'RM tidak lewat antrean' }));
      return;
    }
    item.jadwal = tglBayar_(tanggal);
    // Baru tercatat setelah hari bayarnya dibayar: masuk pembayaran berikutnya sebagai susulan
    const akhir = terakhir.get(String(user.id));
    item.bayar = akhir && akhir >= item.jadwal ? tglBayar_(akhir) : item.jadwal;
    belum.push(item);
  });
  const tertaut = new Set(semuaVisit.map(v => String(v.record_id || '')));
  visits.forEach(v => {
    const rec = v.record_id ? recById.get(String(v.record_id)) : null;
    if (rec) periksa(rec, v.tanggal, v.no_rm, v);
  });
  records.forEach(r => {
    const tanggal = visitDate_(r.tanggal_kunjungan);
    if (tanggal >= UPAH_MULAI && !tertaut.has(String(r.id))) periksa(r, tanggal, normRm_(r.no_rm), null);
  });

  // Tindakan yang sudah dibayar tetapi RM/antreannya kemudian berubah
  const visitById = new Map(visits.map(v => [String(v.id), v]));
  const berubah = [];
  bayar.forEach(b => b.item.forEach(i => {
    const v = visitById.get(i.visit_id);
    const rec = v && v.status === 'selesai' && v.record_id ? recById.get(String(v.record_id)) : null;
    if (!visitTindakan_(rec).some(t => t.jenis === i.jenis && namaKey_(t.terapis) === namaKey_(i.terapis))) {
      berubah.push(Object.assign({ nama: String(b.nama), bayar: b.bayar }, i));
    }
  }));
  return { belum: belum, belumSelesai: belumSelesai, berubah: berubah, namaAsing: namaAsing, dibayar: bayar, tarif: { umum: umum, khusus: khusus } };
}

// Tindakan seorang terapis yang dibayar pada hari bayar itu (termasuk susulan & yang terlewat)
function upahItem_(d, userId, bayar) {
  return d.belum.filter(t => String(t.user.id) === String(userId) && t.bayar <= bayar)
    .sort((a, b) => `${a.tanggal} ${a.no_rm}`.localeCompare(`${b.tanggal} ${b.no_rm}`));
}

function jumlahUpah_(items) {
  return items.reduce((a, t) => a + (t.nominal || 0), 0);
}

function handleUpah_(p) {
  const d = upahData_();
  const today = todayWib_();
  const pertama = tglBayar_(UPAH_MULAI);
  let batas = isHariBayar_(today) ? today : tglBayar_(today);
  if (batas < pertama) batas = pertama;
  const lewat = Array.from(new Set(d.belum.filter(t => t.bayar < today).map(t => t.bayar))).sort();
  let bayar = String(p.tanggal || '');
  if (!isHariBayar_(bayar) || bayar < pertama || bayar > batas) {
    // Bawaan: hari bayar terakhir yang masih punya tunggakan, atau yang berikutnya
    bayar = batas > today && lewat.length ? lewat[lewat.length - 1] : batas;
  }
  const periode = periodeBayar_(bayar);
  const isi = t => ({ tanggal: t.tanggal, no_rm: t.no_rm, jenis: t.jenis, nominal: t.nominal });
  const freelance = listUsersRaw_().filter(u => u.jenis === 'freelance').sort(urutNoId_);
  const sebulan = addDays_(today, -30);
  return jsonResponse_({ ok: true, data: {
    bayar: bayar, mulai: periode.mulai < UPAH_MULAI ? UPAH_MULAI : periode.mulai, akhir: periode.akhir, hariIni: today,
    sebelum: bayar > pertama ? addDays_(bayar, weekdayOf_(bayar) === 2 ? -4 : -3) : '',
    sesudah: bayar < batas ? tglBayar_(bayar) : '',
    bisaBayar: bayar <= today,
    lewat: lewat,
    belum: freelance.map(u => {
      const items = upahItem_(d, u.id, bayar);
      return {
        user_id: u.id, nama: String(u.nama), no_id: u.no_id, subtotal: jumlahUpah_(items),
        item: items.map(t => Object.assign(isi(t), { susulan: t.jadwal < bayar }))
      };
    }).filter(x => x.item.length),
    dibayar: d.dibayar.filter(b => b.bayar === bayar).map(b => ({
      id: b.id, nama: String(b.nama), no_id: String(b.no_id || ''), bayar: b.bayar, mulai: b.mulai, akhir: b.akhir, subtotal: Number(b.subtotal),
      penyesuaian: Number(b.penyesuaian) || 0, keterangan: String(b.keterangan || ''), total: Number(b.total),
      cara: String(b.cara), dibayar_oleh: String(b.dibayar_oleh), jam_bayar: String(b.jam_bayar), item: b.item.map(isi)
    })),
    // Yang hari ini masih berjalan tidak dianggap masalah
    belumSelesai: d.belumSelesai.filter(t => t.tanggal <= periode.akhir && t.tanggal < today)
      .map(t => Object.assign(isi(t), { nama: String(t.user.nama), alasan: t.alasan })),
    berubah: d.berubah.filter(t => t.bayar >= sebulan).map(t => Object.assign(isi(t), { nama: t.nama, bayar: t.bayar })),
    namaAsing: Array.from(d.namaAsing.entries()),
    tarif: d.tarif,
    freelance: freelance.filter(u => u.aktif).map(u => ({ id: u.id, nama: String(u.nama), no_id: u.no_id }))
  } });
}

// Simpan tarif umum (user_id kosong) atau khusus seorang terapis. Nominal '' = hapus.
function handleSaveTarif_(body, user) {
  const userId = String(body.user_id || '');
  if (userId && !listUsersRaw_().some(u => String(u.id) === userId && u.jenis === 'freelance')) {
    return jsonResponse_({ ok: false, error: 'Terapis freelance tidak ditemukan.' });
  }
  const isi = body.tarif && typeof body.tarif === 'object' ? body.tarif : {};
  const daftar = Object.keys(isi).map(j => ({ jenis: j.trim(), nominal: isi[j] === '' || isi[j] === null ? '' : Number(isi[j]) }));
  if (!daftar.length || daftar.length > 30 || daftar.some(t => !t.jenis || t.jenis.length > 60)) return jsonResponse_({ ok: false, error: 'Jenis tindakan tidak valid.' });
  const salah = daftar.find(t => t.nominal !== '' && !(Number.isInteger(t.nominal) && t.nominal >= 0 && t.nominal <= UPAH_MAKS));
  if (salah) return jsonResponse_({ ok: false, error: `Tarif ${salah.jenis} harus angka bulat 0 sampai 10.000.000.` });
  const lama = readSheetIfExists_('TarifUpah', TARIF_HEADERS).filter(t => String(t.user_id || '') === userId);
  const now = new Date().toISOString();
  const baru = [];
  daftar.forEach(t => {
    const old = lama.find(x => x.jenis === t.jenis);
    if (t.nominal === '') {
      if (old) deleteSheetRowById_('TarifUpah', TARIF_HEADERS, old.id);
    } else if (!old) {
      baru.push({ id: Utilities.getUuid(), created_at: now, user_id: userId, jenis: t.jenis, nominal: t.nominal, diubah_oleh: user.nama, jam_diubah: now });
    } else if (Number(old.nominal) !== t.nominal) {
      updateSheetRowById_('TarifUpah', TARIF_HEADERS, old.id, { nominal: t.nominal, diubah_oleh: user.nama, jam_diubah: now });
    }
  });
  appendObjectsToSheet_('TarifUpah', TARIF_HEADERS, baru);
  return jsonResponse_({ ok: true });
}

// Bayar semua tindakan seorang terapis sampai hari bayar itu. `jumlah` & `subtotal` = yang dilihat petugas;
// bila hitungan server berbeda (ada RM/tarif baru, atau sudah dibayar petugas lain) pembayaran ditolak.
function handleBayarUpah_(body, user) {
  const bayar = String(body.bayar || '');
  if (!isHariBayar_(bayar) || bayar > todayWib_()) return jsonResponse_({ ok: false, error: 'Upah dibayar pada hari Selasa atau Jumat, paling cepat pada hari bayarnya.' });
  if (UPAH_CARA.indexOf(body.cara) < 0) return jsonResponse_({ ok: false, error: 'Pilih cara bayar.' });
  const penyesuaian = Number(body.penyesuaian || 0);
  const keterangan = String(body.keterangan || '').trim().slice(0, 200);
  if (!Number.isInteger(penyesuaian) || Math.abs(penyesuaian) > UPAH_MAKS) return jsonResponse_({ ok: false, error: 'Tambahan/potongan harus angka bulat.' });
  if (penyesuaian && !keterangan) return jsonResponse_({ ok: false, error: 'Isi keterangan tambahan/potongan.' });

  const items = upahItem_(upahData_(), body.user_id, bayar);
  const subtotal = jumlahUpah_(items);
  if (!items.length || items.length !== Number(body.jumlah) || subtotal !== Number(body.subtotal)) {
    return jsonResponse_({ ok: false, code: 'CONFLICT', error: 'Data upah baru saja berubah atau sudah dibayar. Daftar dimuat ulang, periksa lagi sebelum membayar.' });
  }
  const kosong = items.find(t => t.nominal === null);
  if (kosong) return jsonResponse_({ ok: false, error: `Tarif ${kosong.jenis} belum diisi.` });
  if (subtotal + penyesuaian < 0) return jsonResponse_({ ok: false, error: 'Potongan melebihi upahnya.' });

  const now = new Date().toISOString();
  const staf = items[0].user;
  const periode = periodeBayar_(bayar);
  const row = {
    id: Utilities.getUuid(), created_at: now, user_id: staf.id, nama: String(staf.nama), no_id: staf.no_id, bayar: bayar,
    mulai: items[0].tanggal < periode.mulai ? items[0].tanggal : (periode.mulai < UPAH_MULAI ? UPAH_MULAI : periode.mulai), akhir: periode.akhir,
    jumlah: items.length, subtotal: subtotal, penyesuaian: penyesuaian, keterangan: keterangan, total: subtotal + penyesuaian,
    cara: body.cara, dibayar_oleh: user.nama, jam_bayar: now, dibatalkan_oleh: '', jam_batal: '', alasan_batal: ''
  };
  // Rincian dulu: bila terhenti di tengah, tanpa baris Upah rinciannya diabaikan dan bisa dibayar ulang
  appendObjectsToSheet_('UpahRinci', UPAH_RINCI_HEADERS, items.map(t => ({
    id: Utilities.getUuid(), created_at: now, upah_id: row.id, terapis: t.terapis, visit_id: t.visit_id, tanggal: t.tanggal, no_rm: t.no_rm, jenis: t.jenis, nominal: t.nominal
  })), ['tanggal', 'no_rm']);
  appendObjectsToSheet_('Upah', UPAH_HEADERS, [row], ['no_id', 'bayar', 'mulai', 'akhir', 'keterangan', 'alasan_batal']);
  return jsonResponse_({ ok: true, data: { id: row.id, total: row.total } });
}

// Salah bayar: tindakannya kembali menjadi belum dibayar, catatannya tetap tersimpan
function handleBatalUpah_(body, user) {
  const alasan = String(body.alasan || '').trim().slice(0, 200);
  if (!alasan) return jsonResponse_({ ok: false, error: 'Isi alasan pembatalan.' });
  const b = readSheetIfExists_('Upah', UPAH_HEADERS).find(x => String(x.id) === String(body.id));
  if (!body.id || !b) return jsonResponse_({ ok: false, error: 'Pembayaran tidak ditemukan.' });
  if (b.jam_batal) return jsonResponse_({ ok: false, code: 'CONFLICT', error: 'Pembayaran ini sudah dibatalkan.' });
  updateSheetRowById_('Upah', UPAH_HEADERS, b.id, { dibatalkan_oleh: user.nama, jam_batal: new Date().toISOString(), alasan_batal: alasan });
  return jsonResponse_({ ok: true });
}

// ---------------- CRM: Pesan WhatsApp ke Pasien ----------------
const NAMA_BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function hariTanggal_(iso) {
  return `${namaHari_(weekdayOf_(iso))}, ${Number(iso.slice(8))} ${NAMA_BULAN[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
}

// Bapak/Ibu menurut jenis kelamin; '' untuk anak di bawah 17 tahun
function sapaan_(pasien) {
  const lahir = wibText_(pasien.tgl_lahir).slice(0, 10);
  const today = todayWib_();
  if (lahir && lahir > `${Number(today.slice(0, 4)) - 17}${today.slice(4)}`) return '';
  return { L: 'Bapak', P: 'Ibu' }[cleanJk_(pasien.jenis_kelamin)] || 'Bapak/Ibu';
}

// Ganti {kata} dengan datanya. Harus sama dengan app.js (dijaga tests/crm.test.js).
function isiTemplate_(teks, data) {
  return String(teks).split('\n')
    .filter(b => (b.match(/\{\w+\}/g) || []).every(k => k === '{sapaan}' || data[k.slice(1, -1)]))
    .map(b => b.replace(/\{(\w+)\}/g, (_, k) => data[k] || '').replace(/ {2,}/g, ' ').trim())
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function templatePesan_(jenis) {
  const row = readSheetIfExists_('TemplatePesan', TEMPLATE_HEADERS).find(t => t.id === jenis);
  return String((row && row.teks) || '') || PESAN_JENIS[jenis].teks;
}

function listPesan_() {
  return readSheetIfExists_('Pesan', PESAN_HEADERS);
}

// Jenis pesan yang cocok dengan status booking sekarang; yang pertama menjadi pilihan bawaan
function jenisBooking_(b) {
  if (b.status === 'Batal') return ['batal'];
  if (b.status === 'Tidak datang') return ['tidak_datang'];
  if (BOOKING_MENUNGGU.indexOf(b.status) < 0 || b.tanggal < todayWib_()) return [];
  return [b.status === 'Terkonfirmasi' ? 'konfirmasi' : (b.pindah_dari ? 'pindah' : 'terjadwal'), 'pengingat'];
}

// Penerima & isi pesan. Rujukan: booking_id, atau patient_id + tanggal (jadwal dari RM).
// Mengembalikan { error } atau { pasien, jenis: [..], ref, data }.
function rujukanPesan_(p) {
  const pasienById = id => sheetToObjects_('Pasien', PATIENT_HEADERS).find(x => String(x.id) === String(id));
  const isi = (pasien, tanggal) => ({
    sapaan: sapaan_(pasien), nama: pasien.nama, no_rm: pasien.no_rm, hari_tanggal: hariTanggal_(tanggal),
    kode: `${pasien.no_rm}-${tanggal.slice(8)}${tanggal.slice(5, 7)}`
  });
  const orang = (id, cadangan) => {
    const x = pasienById(id) || cadangan;
    return { id: String(id || ''), nama: String(x.nama || x.nama_pasien || '').replace(/\s+/g, ' ').trim(), no_rm: normRm_(x.no_rm), no_wa: normalizePhone_(x.no_wa),
      jenis_kelamin: x.jenis_kelamin, tgl_lahir: x.tgl_lahir };
  };
  if (p.booking_id) {
    const semua = listBookingsRaw_();
    const b = semua.find(x => String(x.id) === String(p.booking_id));
    if (!b) return { error: 'Booking tidak ditemukan.' };
    const jenis = jenisBooking_(b);
    if (!jenis.length) return { error: `Tidak ada pesan untuk booking berstatus ${b.status} ini.` };
    const pasien = orang(b.patient_id, b);
    const lama = b.pindah_dari && semua.find(x => String(x.id) === String(b.pindah_dari));
    return { pasien: pasien, jenis: jenis, ref: String(b.id), tanggal: b.tanggal, jam: b.jam, data: Object.assign(isi(pasien, b.tanggal), {
      jam: jamText_(b.jam), terapis: b.terapis, jadwal_lama: lama ? `${hariTanggal_(lama.tanggal)} pukul ${jamText_(lama.jam)}` : ''
    }) };
  }
  const tanggal = String(p.tanggal || '');
  const sesi = isIsoDate_(tanggal) && withoutTime_(tanggal, listBookingsRaw_()).find(x => x.patient_id === String(p.patient_id));
  if (!sesi) return { error: 'Jadwal ini sudah berubah atau sudah punya booking. Muat ulang daftar.' };
  const pasien = orang(sesi.patient_id, sesi);
  return { pasien: pasien, jenis: ['sesi'], ref: `${sesi.patient_id}@${tanggal}`, data: Object.assign(isi(pasien, tanggal), { sesi: sesi.alasan }) };
}

// Jam pesan dikirim (atau dicatat, untuk pesan manual)
function waktuPesan_(m) {
  return String(m.jam_kirim || m.created_at);
}

function ringkasPesan_(m) {
  return m ? { status: String(m.status), jam: waktuPesan_(m), oleh: m.cara === 'Otomatis' ? 'pengirim otomatis' : String(m.oleh || ''), galat: String(m.galat || '') } : null;
}

// Pratinjau semua jenis pesan yang cocok, untuk diperiksa petugas sebelum dikirim
function handlePesan_(p, user) {
  if (!hasHak_(user, 'lihat_booking')) return noHakError_('lihat_booking');
  const r = rujukanPesan_(p);
  if (r.error) return jsonResponse_({ ok: false, error: r.error });
  const log = listPesan_();
  const mode = pesanAtur_().mode;
  const boleh = r.jenis.filter(j => mode[j] !== 'mati');
  if (!boleh.length) return jsonResponse_({ ok: false, error: `Pesan "${PESAN_JENIS[r.jenis[0]].judul}" dimatikan di pengaturan CRM.` });
  return jsonResponse_({ ok: true, data: {
    nama: r.pasien.nama, no_rm: r.pasien.no_rm, no_wa: r.pasien.no_wa,
    pilihan: boleh.map(j => ({
      jenis: j, judul: PESAN_JENIS[j].judul, teks: isiTemplate_(templatePesan_(j), r.data),
      terkirim: ringkasPesan_(log.filter(m => m.kunci === `${j}|${r.ref}` && m.status === 'Terkirim').pop())
    }))
  } });
}

function catatPesan_(pasien, isi, user) {
  const row = Object.assign({
    id: Utilities.getUuid(), created_at: new Date().toISOString(), patient_id: pasien.id, no_rm: pasien.no_rm,
    nama_pasien: pasien.nama, no_wa: pasien.no_wa, teks: '', galat: '', cara: 'Manual', oleh: user.nama
  }, isi);
  appendObjectsToSheet_('Pesan', PESAN_HEADERS, [row], ['no_rm', 'nama_pasien', 'no_wa', 'teks', 'galat']);
  return row;
}

// Resume RM ikut tercatat di riwayat, tetapi isinya tidak disalin karena memuat data medis.
// Pencatatan yang gagal tidak boleh membuat pesan yang sudah terkirim tampak gagal.
function catatResume_(rec, wa, user) {
  if (!rec || !wa || wa.skipped || getDbMode_() !== 'sheets') return;
  try {
    catatPesan_({ id: String(rec.patient_id || ''), nama: String(rec.nama_pasien || ''), no_rm: normRm_(rec.no_rm), no_wa: normalizePhone_(rec.no_wa) },
      { jenis: 'resume', kunci: `resume|${rec.id}`, status: wa.ok ? 'Terkirim' : 'Gagal', teks: '(Resume terapi)', galat: wa.ok ? '' : String(wa.error || '') }, user);
  } catch (err) {
    console.error(`Riwayat pesan gagal dicatat: ${err.message}`);
  }
}

function handleKirimPesan_(body, user) {
  if (!hasHak_(user, 'lihat_booking')) return noHakError_('lihat_booking');
  const r = rujukanPesan_(body);
  if (r.error) return jsonResponse_({ ok: false, code: 'CONFLICT', error: r.error });
  if (r.jenis.indexOf(body.jenis) < 0) {
    return jsonResponse_({ ok: false, code: 'CONFLICT', error: 'Status booking sudah berubah, pesan ini tidak cocok lagi. Buka ulang pesannya.' });
  }
  if (pesanAtur_().mode[body.jenis] === 'mati') return jsonResponse_({ ok: false, error: 'Pesan ini dimatikan di pengaturan CRM.' });
  const teks = String(body.teks || '').replace(/\r\n?/g, '\n').trim();
  if (!teks || teks.length > PESAN_MAKS) return jsonResponse_({ ok: false, error: `Isi pesan wajib diisi, maksimal ${PESAN_MAKS} karakter.` });
  if (teks.indexOf(r.pasien.nama) < 0 || teks.indexOf(r.pasien.no_rm) < 0) {
    return jsonResponse_({ ok: false, error: `Nama (${r.pasien.nama}) dan No RM (${r.pasien.no_rm}) harus ada di dalam pesan.` });
  }
  if (!r.pasien.no_wa) return jsonResponse_({ ok: false, error: 'Nomor WhatsApp pasien belum diisi.' });
  const kunci = `${body.jenis}|${r.ref}`;
  const log = listPesan_().filter(m => m.kunci === kunci);
  if (log.some(m => m.status === 'Mengirim' && !pesanMacet_(m))) {
    return jsonResponse_({ ok: false, error: 'Pesan ini sedang dikirim otomatis. Cek Riwayat Pesan sebentar lagi.' });
  }
  const sudah = log.filter(m => m.status === 'Terkirim').pop();
  if (sudah && !body.ulang) {
    return jsonResponse_({ ok: false, code: 'SUDAH', data: ringkasPesan_(sudah), error: `Pesan ini sudah dikirim oleh ${ringkasPesan_(sudah).oleh}.` });
  }
  const wa = sendWhatsApp_(r.pasien.no_wa, teks);
  if (wa.skipped) return jsonResponse_({ ok: false, error: 'Pengiriman WhatsApp belum diatur di Script Properties.' });
  let tercatat = true;
  try {
    catatPesan_(r.pasien, { jenis: body.jenis, kunci: kunci, status: wa.ok ? 'Terkirim' : 'Gagal', teks: teks, galat: wa.ok ? '' : String(wa.error || '') }, user);
  } catch (err) {
    tercatat = false;
  }
  return jsonResponse_(wa.ok ? { ok: true, tercatat: tercatat } : { ok: false, code: 'GAGAL', error: wa.error });
}

// Sudah dihubungi dengan cara lain (telepon, bertemu langsung)
function handleTandaiPesan_(body, user) {
  const r = rujukanPesan_(body);
  if (r.error) return jsonResponse_({ ok: false, code: 'CONFLICT', error: r.error });
  if (r.jenis.indexOf(body.jenis) < 0) return jsonResponse_({ ok: false, code: 'CONFLICT', error: 'Status booking sudah berubah. Muat ulang daftar.' });
  catatPesan_(r.pasien, { jenis: body.jenis, kunci: `${body.jenis}|${r.ref}`, status: 'Ditandai' }, user);
  return jsonResponse_({ ok: true });
}

// Booking batal / tidak datang 30 hari terakhir yang pasiennya belum punya jadwal lain dan belum datang lagi
function belumJadwalUlang_(bookings, visits, today) {
  const akhir = new Map();
  bookings.filter(b => !b.pindah_ke).sort((a, b) => `${a.tanggal} ${a.jam} ${a.created_at}`.localeCompare(`${b.tanggal} ${b.jam} ${b.created_at}`))
    .forEach(b => akhir.set(String(b.patient_id), b));
  const menunggu = new Set(bookings.filter(b => b.tanggal >= today && !b.pindah_ke && BOOKING_MENUNGGU.concat('Ubah Jadwal').indexOf(b.status) >= 0).map(b => String(b.patient_id)));
  return Array.from(akhir.values()).filter(b => ['Batal', 'Tidak datang'].indexOf(b.status) >= 0 && b.tanggal >= addDays_(today, -30) &&
    !menunggu.has(String(b.patient_id)) &&
    !visits.some(v => String(v.patient_id) === String(b.patient_id) && (v.tanggal >= b.tanggal || String(v.created_at) > String(b.jam_diubah || b.created_at))));
}

function handleCrm_() {
  const today = todayWib_();
  const besok = addDays_(today, 1);
  const bookings = listBookingsRaw_();
  const byId = new Map(bookings.map(b => [String(b.id), b]));
  const pasien = new Map(sheetToObjects_('Pasien', PATIENT_HEADERS).map(x => [String(x.id), x]));
  const terakhir = new Map();
  const atur = pesanAtur_();
  const semuaPesan = listPesan_();
  const antre = new Set(semuaPesan.filter(m => atur.aktif && ['Menunggu', 'Mengirim'].indexOf(m.status) >= 0).map(m => m.kunci));
  const log = semuaPesan.filter(m => ['Terkirim', 'Gagal', 'Ditandai'].indexOf(m.status) >= 0);
  log.forEach(m => terakhir.set(m.kunci, m));
  // Pesan yang pernah terkirim/ditandai tetap dianggap sudah walau percobaan ulangnya gagal
  const sudah = new Map(log.filter(m => m.status !== 'Gagal').map(m => [m.kunci, m]));
  const item = (jenis, ref, x, info) => {
    const p = pasien.get(String(x.patient_id)) || x;
    const kunci = `${jenis}|${ref}`;
    return Object.assign({
      jenis: jenis, judul: PESAN_JENIS[jenis].judul, nama: String(p.nama || x.nama_pasien || ''), no_rm: normRm_(p.no_rm), no_wa: normalizePhone_(p.no_wa), info: info,
      antre: antre.has(kunci), mati: atur.mode[jenis] === 'mati',
      sudah: ringkasPesan_(sudah.get(kunci)), gagal: terakhir.has(kunci) && terakhir.get(kunci).status === 'Gagal' ? ringkasPesan_(terakhir.get(kunci)) : null
    }, x.id ? { booking_id: String(x.id) } : { patient_id: String(x.patient_id), tanggal: besok });
  };
  const waktu = b => [`${hariTanggal_(b.tanggal)} pukul ${jamText_(b.jam)}`, b.terapis].filter(Boolean).join(' • ');
  const urut = (a, b) => `${a.tanggal} ${a.jam}`.localeCompare(`${b.tanggal} ${b.jam}`);
  const kelompok = [
    { id: 'besok', judul: 'Booking besok belum terkonfirmasi',
      item: bookings.filter(b => b.tanggal === besok && b.status === 'Terjadwal').sort(urut).map(b => item('pengingat', b.id, b, waktu(b))) },
    { id: 'sesi', judul: 'Jadwal sesi/kontrol besok tanpa booking',
      item: listLibur_().some(l => l.tanggal === besok && !l.terapis) ? []
        : withoutTime_(besok, bookings).map(x => item('sesi', `${x.patient_id}@${besok}`, x, `${hariTanggal_(besok)} • ${x.alasan}`)) },
    { id: 'ulang', judul: 'Batal atau tidak datang, belum dijadwalkan ulang',
      item: belumJadwalUlang_(bookings, listVisitsRaw_(), today).sort(urut).reverse().map(b => item(jenisBooking_(b)[0], b.id, b, `${b.status} • ${waktu(b)}`)) }
  ];
  // Pesan lain yang gagal 7 hari terakhir dan masih cocok dengan status bookingnya
  const tampil = new Set(kelompok.reduce((a, k) => a.concat(k.item.map(i => `${i.jenis}|${i.booking_id}`)), []));
  const gagal = Array.from(terakhir.values()).filter(m => m.status === 'Gagal' && !sudah.has(m.kunci) && !tampil.has(m.kunci) &&
    wibText_(m.created_at).slice(0, 10) >= addDays_(today, -7)).map(m => {
    const b = byId.get(String(m.kunci).split('|')[1]);
    return b && jenisBooking_(b).indexOf(m.jenis) >= 0 ? item(m.jenis, b.id, b, `${PESAN_JENIS[m.jenis].judul} • ${waktu(b)}`) : null;
  }).filter(Boolean);
  kelompok.push({ id: 'gagal', judul: 'Pesan lain yang gagal terkirim', item: gagal });
  return jsonResponse_({ ok: true, data: { hariIni: today, dibuat: new Date().toISOString(), kelompok: kelompok, perangkat: waPerangkat_(),
    otomatis: { aktif: atur.aktif, jalan: getProp_('PESAN_DENYUT'), menunggu: antre.size } } });
}

const RIWAYAT_PESAN_MAKS = 100;

function handleRiwayatPesan_(p) {
  const q = String(p.q || '').trim().toLowerCase();
  const cocok = listPesan_().filter(m => !q || String(m.nama_pasien).toLowerCase().includes(q) || normRm_(m.no_rm).toLowerCase().includes(q))
    .sort((a, b) => waktuPesan_(b).localeCompare(waktuPesan_(a)));
  return jsonResponse_({ ok: true, jumlah: cocok.length, data: cocok.slice(0, RIWAYAT_PESAN_MAKS).map(m => ({
    jam: waktuPesan_(m), nama: String(m.nama_pasien), no_rm: normRm_(m.no_rm), no_wa: String(m.no_wa),
    judul: m.jenis === 'resume' ? 'Resume terapi' : (PESAN_JENIS[m.jenis] || { judul: String(m.jenis) }).judul,
    status: String(m.status), teks: String(m.teks || ''), galat: String(m.galat || ''), cara: String(m.cara || ''), oleh: String(m.oleh || '')
  })) });
}

function handleTemplatePesan_() {
  const rows = readSheetIfExists_('TemplatePesan', TEMPLATE_HEADERS);
  return jsonResponse_({ ok: true, data: Object.keys(PESAN_JENIS).map(j => {
    const row = rows.find(t => t.id === j && t.teks);
    return { jenis: j, judul: PESAN_JENIS[j].judul, kata: PESAN_JENIS[j].kata, bawaan: PESAN_JENIS[j].teks,
      teks: row ? String(row.teks) : PESAN_JENIS[j].teks, diubah: row ? { oleh: String(row.diubah_oleh), jam: String(row.jam_diubah) } : null };
  }) });
}

// teks kosong = kembali ke bawaan
function handleSaveTemplate_(body, user) {
  const j = String(body.jenis || '');
  if (!Object.prototype.hasOwnProperty.call(PESAN_JENIS, j)) return jsonResponse_({ ok: false, error: 'Jenis pesan tidak dikenali.' });
  const teks = String(body.teks || '').replace(/\r\n?/g, '\n').trim();
  const ada = readSheetIfExists_('TemplatePesan', TEMPLATE_HEADERS).some(t => t.id === j);
  if (!teks) {
    if (ada) deleteSheetRowById_('TemplatePesan', TEMPLATE_HEADERS, j);
    return jsonResponse_({ ok: true });
  }
  if (teks.length > PESAN_MAKS - 300) return jsonResponse_({ ok: false, error: `Template maksimal ${PESAN_MAKS - 300} karakter.` });
  const kata = (teks.match(/\{[^{}]*\}/g) || []).map(k => k.slice(1, -1));
  const asing = kata.find(k => PESAN_JENIS[j].kata.indexOf(k) < 0);
  if (asing !== undefined) return jsonResponse_({ ok: false, error: `Kata unik {${asing}} tidak tersedia untuk pesan ini.` });
  if (kata.indexOf('nama') < 0 || (kata.indexOf('no_rm') < 0 && kata.indexOf('kode') < 0)) {
    return jsonResponse_({ ok: false, error: 'Template wajib memuat {nama} dan {no_rm} atau {kode}, supaya pesan tiap pasien berbeda.' });
  }
  const now = new Date().toISOString();
  const isi = { teks: teks, diubah_oleh: user.nama, jam_diubah: now };
  if (ada) updateSheetRowById_('TemplatePesan', TEMPLATE_HEADERS, j, isi);
  else appendObjectsToSheet_('TemplatePesan', TEMPLATE_HEADERS, [Object.assign({ id: j, created_at: now }, isi)], ['teks']);
  return jsonResponse_({ ok: true });
}

// ---- Pesan otomatis ----
// Aksi petugas hanya memasukkan pesan ke daftar tunggu (baris Pesan berstatus Menunggu). Yang mengirim adalah
// jalankanPesanOtomatis lewat pemicu waktu tiap 5 menit, setelah memeriksa ulang bahwa pesannya masih cocok.
// Jadi petugas tidak menunggu WooWa, dan salah tekan yang segera dibetulkan tidak sampai ke pasien.
function pesanAtur_() {
  let a = {};
  try { a = JSON.parse(getProp_('PESAN_OTOMATIS') || '{}') || {}; } catch (e) { a = {}; }
  return Object.assign({}, PESAN_OTOMATIS_BAWAAN, a, { mode: Object.assign({}, PESAN_OTOMATIS_BAWAAN.mode, a.mode) });
}

function jamWib_() {
  return Utilities.formatDate(new Date(), 'Asia/Jakarta', 'HH:mm');
}

// Terhenti saat mengirim (mis. Apps Script berhenti di tengah): tidak pasti terkirim atau tidak
function pesanMacet_(m) {
  return m.status === 'Mengirim' && !(Date.now() - Date.parse(m.jam_kirim) < PESAN_MACET_MS);
}

function barisAntre_(pasien, jenis, ref, oleh) {
  return {
    id: Utilities.getUuid(), created_at: new Date().toISOString(), patient_id: pasien.id, no_rm: normRm_(pasien.no_rm),
    nama_pasien: String(pasien.nama || ''), no_wa: normalizePhone_(pasien.no_wa), jenis: jenis, kunci: `${jenis}|${ref}`,
    status: 'Menunggu', teks: '', galat: '', cara: 'Otomatis', oleh: oleh, jam_kirim: ''
  };
}

function tambahAntre_(rows) {
  appendObjectsToSheet_('Pesan', PESAN_HEADERS, rows, ['no_rm', 'nama_pasien', 'no_wa', 'teks', 'galat']);
}

function ubahPesan_(m, fields) {
  updateSheetRowById_('Pesan', PESAN_HEADERS, m.id, fields);
  return Object.assign(m, fields);
}

// Dipanggil setelah booking tersimpan. true = pesan masuk daftar tunggu. Gangguan di sini tidak boleh
// membuat booking tampak gagal disimpan.
function antrePesan_(b, jenis, user, dariBatal) {
  try {
    const atur = pesanAtur_();
    if (!jenis || !atur.aktif || atur.mode[jenis] !== 'otomatis') return false;
    if (jenis === 'tidak_datang' ? b.tanggal < addDays_(todayWib_(), -1) : slotPassed_(b.tanggal, b.jam)) return false;
    const pasien = sheetToObjects_('Pasien', PATIENT_HEADERS).find(p => String(p.id) === String(b.patient_id));
    if (!pasien || !normalizePhone_(pasien.no_wa)) return false;
    const log = listPesan_().filter(m => String(m.kunci).split('|')[1] === String(b.id));
    // Dibatalkan sebelum pasien sempat diberi tahu: tidak perlu pesan apa pun
    const belumTahu = jenis === 'batal' ? log.find(m => m.status === 'Menunggu' && m.jenis === 'terjadwal') : null;
    if (belumTahu) {
      ubahPesan_(belumTahu, { status: 'Dilewati', galat: 'Booking dibatalkan sebelum pesan dikirim.' });
      return false;
    }
    if (log.some(m => m.status === 'Menunggu' && m.jenis === jenis)) return true;
    const terakhir = log.filter(m => m.status === 'Terkirim' && m.jenis !== 'pengingat')
      .sort((x, y) => waktuPesan_(x).localeCompare(waktuPesan_(y))).pop();
    if (terakhir && terakhir.jenis === jenis) return false;
    // Batal yang dikembalikan: hanya perlu pesan bila pasien sudah menerima kabar batal
    if (dariBatal && !(terakhir && terakhir.jenis === 'batal')) return false;
    tambahAntre_([barisAntre_(pasien, jenis, b.id, user.nama)]);
    return true;
  } catch (err) {
    console.error(`Pesan otomatis gagal disiapkan: ${err.message}`);
    return false;
  }
}

// Sekali sehari mulai jam pengingat: booking dan jadwal sesi/kontrol besok
function antrePengingat_(atur) {
  const today = todayWib_();
  if (!atur.aktif || Number(jamWib_().slice(0, 2)) < atur.jam || getProp_('PESAN_PENGINGAT') === today) return;
  const besok = addDays_(today, 1);
  if (bukaKlinik_({ libur: listLibur_(), cfg: jadwalKlinik_() }, besok)) {
    const pasien = new Map(sheetToObjects_('Pasien', PATIENT_HEADERS).map(p => [String(p.id), p]));
    const bookings = listBookingsRaw_();
    const log = listPesan_();
    const sudah = new Set(log.filter(m => ['Menunggu', 'Mengirim', 'Terkirim', 'Ditandai'].indexOf(m.status) >= 0).map(m => m.kunci));
    // Pasien yang hari ini sudah (atau segera) menerima pesan tentang booking itu tidak diingatkan lagi
    const hariIni = new Set(log.filter(m => m.status === 'Menunggu' || (['Mengirim', 'Terkirim'].indexOf(m.status) >= 0 && wibText_(waktuPesan_(m)).slice(0, 10) === today))
      .map(m => String(m.kunci).split('|')[1]));
    const rows = [];
    const tambah = (jenis, id, ref) => {
      const p = pasien.get(String(id));
      if (atur.mode[jenis] === 'otomatis' && p && normalizePhone_(p.no_wa) && !sudah.has(`${jenis}|${ref}`)) rows.push(barisAntre_(p, jenis, ref, 'Sistem'));
    };
    bookings.filter(b => b.tanggal === besok && BOOKING_MENUNGGU.indexOf(b.status) >= 0 && !hariIni.has(String(b.id)) &&
      !(b.status === 'Terkonfirmasi' && wibText_(b.jam_diubah).slice(0, 10) === today)).forEach(b => tambah('pengingat', b.patient_id, b.id));
    if (atur.mode.sesi === 'otomatis') withoutTime_(besok, bookings).forEach(x => tambah('sesi', x.patient_id, `${x.patient_id}@${besok}`));
    tambahAntre_(rows);
  }
  scriptProps_().setProperty('PESAN_PENGINGAT', today);
}

// Periksa ulang satu pesan tunggu. Mengembalikan { alasan } bila tidak perlu dikirim lagi, atau { rujukan }.
function periksaPesan_(m, semua, atur) {
  if (!atur.aktif) return { alasan: 'Pesan otomatis dimatikan.' };
  if (atur.mode[m.jenis] !== 'otomatis') return { alasan: 'Jenis pesan ini tidak lagi otomatis.' };
  if (!(Date.now() - Date.parse(m.created_at) < PESAN_KEDALUWARSA_MS)) return { alasan: 'Tidak terkirim dalam 24 jam.' };
  if (semua.some(x => x !== m && x.kunci === m.kunci && ['Terkirim', 'Ditandai'].indexOf(x.status) >= 0 && waktuPesan_(x) > String(m.created_at))) {
    return { alasan: 'Pasien sudah dihubungi petugas.' };
  }
  const ref = String(m.kunci).split('|')[1];
  const r = rujukanPesan_(m.jenis === 'sesi' ? { patient_id: ref.slice(0, -11), tanggal: ref.slice(-10) } : { booking_id: ref });
  if (r.error || r.jenis.indexOf(m.jenis) < 0) return { alasan: 'Jadwal atau status booking sudah berubah.' };
  if (r.jam && m.jenis !== 'tidak_datang' && slotPassed_(r.tanggal, r.jam)) return { alasan: 'Waktu jadwal sudah lewat.' };
  if (!r.pasien.no_wa) return { alasan: 'Nomor WhatsApp pasien belum diisi.' };
  return { rujukan: r };
}

// Ambil satu pesan yang siap dikirim dan tandai Mengirim, atau null bila tidak ada
function ambilPesan_() {
  const atur = pesanAtur_();
  const semua = listPesan_();
  semua.filter(pesanMacet_).forEach(m => ubahPesan_(m, { status: 'Gagal', galat: 'Tidak bisa dipastikan terkirim. Cek HP klinik sebelum mengirim ulang.' }));
  const tunggu = semua.filter(m => m.status === 'Menunggu');
  for (let i = 0; i < tunggu.length; i++) {
    const m = tunggu[i];
    const cek = periksaPesan_(m, semua, atur);
    if (cek.rujukan) {
      const r = cek.rujukan;
      return ubahPesan_(m, {
        status: 'Mengirim', jam_kirim: new Date().toISOString(), no_wa: r.pasien.no_wa, galat: '',
        teks: isiTemplate_(templatePesan_(m.jenis), r.data)
      });
    }
    ubahPesan_(m, { status: 'Dilewati', galat: cek.alasan });
  }
  return null;
}

function selesaiPesan_(m, wa) {
  // Perangkat terputus / WA belum diatur = pasti belum terkirim, jadi dicoba lagi pada putaran berikutnya
  const tunda = !wa.ok && (wa.perangkatMati || wa.skipped);
  ubahPesan_(m, {
    status: wa.ok ? 'Terkirim' : (tunda ? 'Menunggu' : 'Gagal'), jam_kirim: tunda ? '' : new Date().toISOString(), galat: wa.ok ? '' : String(wa.error || '')
  });
}

function denganKunci_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const hasil = fn();
    SpreadsheetApp.flush();
    return hasil;
  } finally {
    lock.releaseLock();
  }
}

// Dijalankan pemicu waktu Apps Script (Triggers > Time-driven > Every 5 minutes). Kunci dilepas selama
// mengirim dan selama jeda, supaya petugas tetap bisa menyimpan data.
function jalankanPesanOtomatis() {
  if (getDbMode_() !== 'sheets') return;
  const mulai = Date.now();
  scriptProps_().setProperty('PESAN_DENYUT', new Date().toISOString());
  const jam = jamWib_();
  if (jam < PESAN_JAM_KIRIM[0] || jam >= PESAN_JAM_KIRIM[1]) return;
  try {
    denganKunci_(() => antrePengingat_(pesanAtur_()));
    // Berhenti sebelum putaran berikutnya; sisanya dilanjutkan putaran itu
    while (Date.now() - mulai < 3.5 * 60 * 1000) {
      const m = denganKunci_(ambilPesan_);
      if (!m) return;
      const wa = sendWhatsApp_(m.no_wa, m.teks);
      denganKunci_(() => selesaiPesan_(m, wa));
      if (!wa.ok && (wa.perangkatMati || wa.skipped)) return;
      Utilities.sleep(5000 + Math.floor(Math.random() * 5000));
    }
  } catch (err) {
    console.error(`Pesan otomatis terhenti: ${err.message}`);
  }
}

function handlePesanOtomatis_() {
  const atur = pesanAtur_();
  return jsonResponse_({ ok: true, data: Object.assign(atur, {
    jenis: Object.keys(PESAN_JENIS).map(j => ({ jenis: j, judul: PESAN_JENIS[j].judul })),
    jalan: getProp_('PESAN_DENYUT'), menunggu: listPesan_().filter(m => m.status === 'Menunggu').length
  }) });
}

function handleSavePesanOtomatis_(body, user) {
  const d = body.data || {};
  const jam = Number(d.jam);
  if (!Number.isInteger(jam) || jam < 8 || jam > 19) return jsonResponse_({ ok: false, error: 'Jam pengingat harus pukul 08.00 sampai 19.00.' });
  const mode = {};
  const salah = Object.keys(PESAN_JENIS).find(j => {
    mode[j] = String((d.mode || {})[j] || '');
    return PESAN_CARA.indexOf(mode[j]) < 0;
  });
  if (salah) return jsonResponse_({ ok: false, error: `Pilih cara kirim untuk ${PESAN_JENIS[salah].judul}.` });
  scriptProps_().setProperty('PESAN_OTOMATIS', JSON.stringify({
    aktif: d.aktif === true, jam: jam, mode: mode, diubah: { oleh: user.nama, jam: new Date().toISOString() }
  }));
  // Pengaturan baru langsung berlaku untuk pengingat hari ini; yang sudah dikirim tidak terulang
  scriptProps_().deleteProperty('PESAN_PENGINGAT');
  return jsonResponse_({ ok: true });
}

// ---------------- Laporan ----------------
// Hanya membaca. Setiap bagian berisi tabel siap tampil: { judul, kolom: [[nama, tipe]], baris, batang?, catatan? }
// tipe: 'teks' | 'angka' | 'tanggal' | 'bulan'. Nilai null = tidak ada data.
const LAPORAN_MAKS_HARI = 366;
const TIDAK_TERCATAT = 'Tidak tercatat';

// Waktu tersimpan (ISO) sebagai 'yyyy-MM-dd HH:mm' WIB, atau ''. Dihitung sendiri karena
// Utilities.formatDate terlalu lambat untuk ribuan baris.
function wibText_(v) {
  const s = String(v === undefined || v === null ? '' : v).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const t = s ? Date.parse(s) : NaN;
  return isNaN(t) ? '' : new Date(t + 7 * 60 * 60 * 1000).toISOString().slice(0, 16).replace('T', ' ');
}

function persen_(a, b) {
  return b ? Math.round(a * 100 / b) : null;
}

function hitung_(list, fn) {
  const out = new Map();
  list.forEach(x => { const k = fn(x); out.set(k, (out.get(k) || 0) + 1); });
  return out;
}

// Satu baris per kedatangan: kunjungan antrean beserta RM-nya, ditambah RM yang dibuat tanpa antrean
// (termasuk RM sebelum fitur antrean ada). RM tanpa tautan milik pasien yang hari itu ada di antrean
// tanpa RM dianggap kedatangan yang sama.
function gabungKunjungan_(rm, visits) {
  const byId = new Map(rm.map(r => [String(r.id), r]));
  const dipakai = new Set();
  const kunci = x => String(x.patient_id || '') || `rm:${normRm_(x.no_rm)}|${x.nama_pasien}`;
  const baris = (x, tanggal, visit, rec) => ({
    pasien: kunci(x), tanggal: tanggal, nama: String(x.nama_pasien || ''), no_rm: normRm_(x.no_rm), visit: visit, rec: rec
  });
  const out = visits.map(v => {
    const rec = (v.record_id && byId.get(String(v.record_id))) || null;
    if (rec) dipakai.add(String(rec.id));
    return baris(v, v.tanggal, v, rec);
  });
  const tanpaRm = new Map(out.filter(k => !k.rec).map(k => [`${k.pasien}|${k.tanggal}`, k]));
  rm.forEach(r => {
    if (dipakai.has(String(r.id))) return;
    const tanggal = wibText_(r.tanggal_kunjungan).slice(0, 10);
    const k = tanpaRm.get(`${kunci(r)}|${tanggal}`);
    if (k && !k.rec) k.rec = r;
    else out.push(baris(r, tanggal, null, r));
  });
  return out.filter(k => k.tanggal);
}

function laporanData_() {
  const kerja = kerjaData_();
  const kunjungan = gabungKunjungan_(sheetToObjects_('RekamMedis', RECORD_HEADERS), listVisitsRaw_());
  const pertama = new Map();
  kunjungan.forEach(k => { if (!pertama.has(k.pasien) || k.tanggal < pertama.get(k.pasien)) pertama.set(k.pasien, k.tanggal); });
  const steril = new Map();
  const sterilRows = listSteril_();
  sterilRows.forEach(s => steril.set(`${s.visit_id}|${s.tindakan}`, s));
  return {
    kerja: kerja,
    users: listUsersRaw_(),
    pasien: sheetToObjects_('Pasien', PATIENT_HEADERS),
    kunjungan: kunjungan,
    pertama: pertama,
    bookings: listBookingsRaw_(),
    steril: steril,
    sterilRows: sterilRows
  };
}

// Data satu periode; dipakai untuk periode laporan dan periode sebelumnya.
// f = filter { terapis, pasien }, keduanya opsional. Kunjungan milik terapis = ia melakukan konsultasi
// atau salah satu tindakannya; tindakan yang dihitung hanya miliknya.
function laporanPeriode_(d, mulai, akhir, f) {
  const dalam = t => t >= mulai && t <= akhir;
  const oleh = nama => !f.terapis || String(nama || '').trim() === f.terapis;
  const orang = f.pasien && String(f.pasien.id);
  const rmPasien = f.pasien && normRm_(f.pasien.no_rm);
  // Data lama tanpa patient_id dikenali dari No RM dan nama
  const milik = k => !orang || k.pasien === orang || k.pasien === `rm:${rmPasien}|${f.pasien.nama}`;
  const kunjungan = d.kunjungan.filter(k => dalam(k.tanggal) && milik(k)
    && (!f.terapis || (k.rec && (oleh(k.rec.terapis) || visitTindakan_(k.rec).some(t => oleh(t.terapis))))));
  const tindakan = [];
  kunjungan.forEach(k => visitTindakan_(k.rec).filter(t => oleh(t.terapis)).forEach(t => tindakan.push({
    k: k, jenis: t.jenis, terapis: t.terapis,
    wajib: !!k.visit && k.visit.status === 'selesai' && k.visit.wajib_steril === 'ya',
    steril: (k.visit && d.steril.get(`${k.visit.id}|${t.jenis}`)) || null
  })));
  const pasien = new Set(kunjungan.map(k => k.pasien));
  // Booking yang dipindah waktu sudah diwakili baris barunya
  const semuaBooking = d.bookings.filter(b => dalam(b.tanggal) && oleh(b.terapis) && (!orang || String(b.patient_id) === orang));
  const bookings = semuaBooking.filter(b => !b.pindah_ke);
  const status = s => bookings.filter(b => b.status === s).length;
  const visitPasien = orang && new Set(d.kunjungan.filter(k => k.visit && milik(k)).map(k => String(k.visit.id)));
  return {
    sterilRows: d.sterilRows.filter(s => dalam(visitDate_(s.tanggal)) && oleh(s.terapis) && (!orang || visitPasien.has(String(s.visit_id)))),
    kunjungan: kunjungan, tindakan: tindakan, pasien: pasien, bookings: bookings, dipindah: semuaBooking.length - bookings.length,
    pertama: new Set(kunjungan.filter(k => k.tanggal === d.pertama.get(k.pasien)).map(k => k.pasien)).size,
    daftar: d.pasien.filter(p => dalam(wibText_(p.created_at).slice(0, 10))).length,
    status: status,
    hadir: persen_(status('Datang'), status('Datang') + status('Tidak datang')),
    sterilBelum: tindakan.filter(t => t.wajib && !t.steril)
  };
}

// Pembanding: sejak tanggal 1 → tanggal yang sama bulan lalu (sebulan penuh → sebulan penuh);
// sejak 1 Januari → tanggal yang sama tahun lalu; selain itu → sepanjang yang sama tepat sebelumnya
function periodeLalu_(mulai, akhir) {
  const geser = (iso, bulan) => { // tanggal yang tidak ada (mis. 31) memakai hari terakhir bulan itu
    const y = Number(iso.slice(0, 4));
    const m = Number(iso.slice(5, 7)) - 1 - bulan;
    const terakhir = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, m, Math.min(Number(iso.slice(8)), terakhir))).toISOString().slice(0, 10);
  };
  if (mulai.slice(8) === '01' && mulai.slice(0, 7) === akhir.slice(0, 7)) {
    const penuh = addDays_(akhir, 1).slice(8) === '01';
    return { mulai: geser(mulai, 1), akhir: penuh ? addDays_(mulai, -1) : geser(akhir, 1) };
  }
  if (mulai.slice(5) === '01-01' && mulai.slice(0, 4) === akhir.slice(0, 4)) return { mulai: geser(mulai, 12), akhir: geser(akhir, 12) };
  const panjang = Math.round((Date.parse(akhir) - Date.parse(mulai)) / 864e5) + 1;
  return { mulai: addDays_(mulai, -panjang), akhir: addDays_(mulai, -1) };
}

// Terapis aktif urut nomor ID, lalu nama lain yang pernah tercatat (akun nonaktif atau nama lama)
function laporanTerapis_(d) {
  const aktif = d.users.filter(u => u.aktif && u.tampil_terapis).sort(urutNoId_).map(u => String(u.nama || '').trim());
  const lain = new Set();
  const tambah = nama => { const n = String(nama || '').trim(); if (n && aktif.indexOf(n) < 0) lain.add(n); };
  d.kunjungan.forEach(k => {
    if (k.rec) { tambah(k.rec.terapis); visitTindakan_(k.rec).forEach(t => tambah(t.terapis)); }
  });
  d.bookings.forEach(b => tambah(b.terapis));
  return aktif.concat(Array.from(lain).sort((a, b) => a.localeCompare(b)));
}

function laporan_(mulai, akhir, user, saring) {
  const d = laporanData_();
  const lihatNama = hasHak_(user, 'lihat_pasien');
  const f = { terapis: saring.terapis, pasien: null };
  if (saring.pasien) {
    f.pasien = d.pasien.find(x => String(x.id) === saring.pasien);
    if (!f.pasien) return { error: 'Pasien tidak ditemukan. Pilih ulang pasiennya.' };
  }
  const today = todayWib_();
  const lalu = periodeLalu_(mulai, akhir);
  const p = laporanPeriode_(d, mulai, akhir, f);
  const q = laporanPeriode_(d, lalu.mulai, lalu.akhir, f);
  // Kinerja Staf membaca semua pekerjaan (mis. registrasi), lalu hanya baris terapis terpilih yang ditampilkan
  const semuaStaf = f.terapis ? laporanPeriode_(d, mulai, akhir, { terapis: '', pasien: f.pasien }) : p;
  const kartu = (label, a, b, satuan) => ({ label: label, nilai: a, sebelumnya: b, satuan: satuan || '' });
  const bagian = [
    {
      id: 'ringkasan', judul: 'Ringkasan',
      catatan: ['Kunjungan pertama = kedatangan pertama yang tercatat di aplikasi, jadi pasien lama hasil import bisa ikut terhitung.']
        .concat(f.terapis ? ['Kunjungan dihitung untuk terapis ini bila ia melakukan konsultasi atau tindakannya. Tindakan yang dihitung hanya miliknya.'] : []),
      kartu: [
        kartu('Kunjungan', p.kunjungan.length, q.kunjungan.length),
        kartu('Pasien yang datang', p.pasien.size, q.pasien.size),
        kartu('Kunjungan pertama', p.pertama, q.pertama),
        kartu('Pasien lama', p.pasien.size - p.pertama, q.pasien.size - q.pertama)
      ].concat(f.terapis || f.pasien ? [] : [kartu('Pasien baru didaftarkan', p.daftar, q.daftar)], [
        kartu('Tindakan', p.tindakan.length, q.tindakan.length),
        kartu('Kehadiran booking', p.hadir, q.hadir, '%'),
        kartu('Sterilisasi belum diisi', p.sterilBelum.length, q.sterilBelum.length)
      ])
    },
    laporanRincian_(p, lihatNama),
    laporanKunjungan_(d, p, mulai, akhir < today ? akhir : today),
    laporanPasien_(d, p, akhir < today ? akhir : today, lihatNama),
    laporanTindakan_(p),
    laporanStaf_(d, semuaStaf, f),
    laporanBooking_(p, today),
    laporanSteril_(d, p, lihatNama)
  ].concat(f.pasien ? [] : [laporanHadir_(d, mulai, akhir, f.terapis)]); // jadwal kerja tidak terkait pasien
  // Fitur yang baru dipakai setelah awal periode
  const sejak = (id, nama, tanggals) => {
    const awal = tanggals.filter(Boolean).sort()[0];
    const b = bagian.find(x => x.id === id);
    if (!awal) b.catatan.push(`${nama} belum pernah tercatat.`);
    else if (awal > mulai) b.catatan.push(`${nama} baru tercatat sejak ${jamTanggal_(awal)}.`);
  };
  const antrean = d.kunjungan.filter(k => k.visit).map(k => k.tanggal);
  sejak('kunjungan', 'Antrean (jam datang dan lama tiap tahap)', antrean);
  sejak('booking', 'Booking', d.bookings.map(b => b.tanggal));
  sejak('steril', 'Sterilisasi', d.sterilRows.map(s => visitDate_(s.tanggal)));
  return { mulai: mulai, akhir: akhir, lalu: lalu, dibuat: new Date().toISOString(), bagian: bagian,
    terapis: laporanTerapis_(d),
    filter: { terapis: f.terapis, pasien: f.pasien ? `${f.pasien.nama} (${normRm_(f.pasien.no_rm)})` : '' }
  };
}

// Satu baris per kunjungan, terbaru di atas
function laporanRincian_(p, lihatNama) {
  const tahap = { registrasi: 'Registrasi', konsultasi: 'Konsultasi', terapi: 'Tindakan Terapi', selesai: 'Selesai' };
  const jam = k => (k.visit ? wibText_(k.visit.jam_registrasi) : '');
  return {
    id: 'rincian', judul: 'Rincian', catatan: lihatNama ? [] : ['Nama pasien hanya tampil untuk akun yang boleh melihat data pasien.'],
    tabel: [{
      judul: `Daftar kunjungan (${p.kunjungan.length})`,
      kolom: [['Tanggal', 'tanggal'], ['No RM', 'teks']].concat(lihatNama ? [['Pasien', 'teks']] : [],
        [['Konsultasi', 'teks'], ['Tindakan', 'teks'], ['Antrean', 'teks']]),
      baris: p.kunjungan.slice().sort((a, b) => b.tanggal.localeCompare(a.tanggal) || jam(b).localeCompare(jam(a)))
        .map(k => [k.tanggal, k.no_rm].concat(lihatNama ? [k.nama] : [], [
          (k.rec && String(k.rec.terapis || '')) || '',
          visitTindakan_(k.rec).map(t => `${t.jenis} (${t.terapis || TIDAK_TERCATAT})`).join(', '),
          k.visit ? tahap[k.visit.status] || k.visit.status : 'Tanpa antrean'
        ]))
    }]
  };
}

function jamTanggal_(iso) {
  return iso.split('-').reverse().join('/');
}

function namaHari_(h) {
  return HARI_KERJA[h].replace(/^./, c => c.toUpperCase());
}

function laporanKunjungan_(d, p, mulai, sampai) {
  const hari = [];
  for (let t = mulai; t <= sampai; t = addDays_(t, 1)) hari.push(t);
  const bulanan = hari.length > 62;
  const potong = t => (bulanan ? t.slice(0, 7) : t);
  const jumlah = hitung_(p.kunjungan, k => potong(k.tanggal));
  const tindakan = hitung_(p.tindakan, t => potong(t.k.tanggal));
  const waktu = Array.from(new Set(hari.map(potong)));

  // Rata-rata per hari dihitung sejak data pertama ada, supaya tidak terlalu kecil
  const awal = d.kunjungan.reduce((a, k) => (k.tanggal < a ? k.tanggal : a), sampai);
  const perHari = hitung_(p.kunjungan, k => weekdayOf_(k.tanggal));
  const banyakHari = hitung_(hari.filter(t => t >= awal), weekdayOf_);

  const visits = p.kunjungan.filter(k => k.visit).map(k => k.visit);
  const perJam = hitung_(visits.filter(v => wibText_(v.jam_registrasi).length > 10), v => Number(wibText_(v.jam_registrasi).slice(11, 13)));
  const jam = Array.from(perJam.keys()).sort((a, b) => a - b);
  const jamRows = [];
  for (let h = jam[0]; h <= jam[jam.length - 1]; h++) {
    jamRows.push([`${String(h).padStart(2, '0')}.00–${String(h).padStart(2, '0')}.59`, perJam.get(h) || 0]);
  }

  // RM yang disimpan langsung dari Registrasi mengisi jam konsultasi & terapi bersamaan: tahapnya tidak bisa dipisah
  const terpisah = v => v.jam_konsultasi && String(v.jam_konsultasi) !== String(v.jam_terapi);
  // Pasien yang masuk antrean otomatis saat RM disimpan: jam datangnya sama dengan jam RM, bukan jam datang asli
  const datangAsli = v => !v.jam_konsultasi || Math.abs(Date.parse(v.jam_konsultasi) - Date.parse(v.jam_registrasi)) >= 60000;
  // Tahap yang baru ditekan pada hari lain (lupa diselesaikan) tidak menggambarkan lama sebenarnya
  const hariSama = (v, jam) => wibText_(jam).slice(0, 10) === v.tanggal;
  const lama = (judul, a, b, boleh) => {
    const menit = visits.filter(v => v[a] && v[b] && hariSama(v, v[a]) && hariSama(v, v[b]) && (!boleh || boleh(v)))
      .map(v => (Date.parse(v[b]) - Date.parse(v[a])) / 60000).filter(m => m >= 0 && m <= 720);
    if (!menit.length) return [judul, null, null, null, 0];
    return [judul, Math.round(menit.reduce((x, y) => x + y, 0) / menit.length),
      Math.round(Math.min.apply(null, menit)), Math.round(Math.max.apply(null, menit)), menit.length];
  };
  return {
    id: 'kunjungan', judul: 'Kunjungan', catatan: [],
    tabel: [
      {
        judul: bulanan ? 'Kunjungan per bulan' : 'Kunjungan per hari', batang: 1,
        kolom: [bulanan ? ['Bulan', 'bulan'] : ['Tanggal', 'tanggal'], ['Kunjungan', 'angka'], ['Tindakan', 'angka']],
        baris: waktu.map(t => [t, jumlah.get(t) || 0, tindakan.get(t) || 0])
      },
      {
        judul: 'Hari tersibuk', batang: 2, kolom: [['Hari', 'teks'], ['Kunjungan', 'angka'], ['Rata-rata per hari', 'angka']],
        baris: [1, 2, 3, 4, 5, 6, 0].filter(h => banyakHari.get(h) || perHari.get(h))
          .map(h => [namaHari_(h), perHari.get(h) || 0, banyakHari.get(h) ? Math.round((perHari.get(h) || 0) * 10 / banyakHari.get(h)) / 10 : null])
      },
      { judul: 'Jam kedatangan', batang: 1, kolom: [['Jam', 'teks'], ['Pasien datang', 'angka']], baris: jamRows },
      {
        judul: 'Lama tiap tahap (menit)',
        catatan: 'Menurut jam tombol ditekan di antrean. Tahap yang ditekan pada hari lain, atau selisihnya lebih dari 12 jam, tidak dihitung. Menunggu dan Konsultasi hanya dihitung bila tahap Konsultasi ditekan terpisah.',
        kolom: [['Tahap', 'teks'], ['Rata-rata', 'angka'], ['Tercepat', 'angka'], ['Terlama', 'angka'], ['Jumlah kunjungan', 'angka']],
        baris: [
          lama('Menunggu (datang sampai konsultasi)', 'jam_registrasi', 'jam_konsultasi', v => terpisah(v) && datangAsli(v)),
          lama('Konsultasi', 'jam_konsultasi', 'jam_terapi', terpisah),
          lama('Tindakan terapi', 'jam_terapi', 'jam_selesai'),
          lama('Seluruhnya (datang sampai selesai)', 'jam_registrasi', 'jam_selesai', datangAsli)
        ]
      }
    ]
  };
}

const KELOMPOK_UMUR = [[5, '0–5 tahun'], [11, '6–11 tahun'], [17, '12–17 tahun'], [25, '18–25 tahun'], [35, '26–35 tahun'],
  [45, '36–45 tahun'], [55, '46–55 tahun'], [65, '56–65 tahun'], [999, 'Di atas 65 tahun']];

function kelompokUmur_(lahir, pada) {
  const tgl = wibText_(lahir).slice(0, 10);
  if (!tgl || tgl > pada) return TIDAK_TERCATAT;
  const umur = Number(pada.slice(0, 4)) - Number(tgl.slice(0, 4)) - (pada.slice(5) < tgl.slice(5) ? 1 : 0);
  return KELOMPOK_UMUR.find(u => umur <= u[0])[1];
}

function laporanPasien_(d, p, pada, lihatNama) {
  const byId = new Map(d.pasien.map(x => [String(x.id), x]));
  const orang = Array.from(p.pasien).map(id => {
    const milik = p.kunjungan.filter(k => k.pasien === id).sort((a, b) => a.tanggal.localeCompare(b.tanggal));
    const kategori = milik.filter(k => k.rec && k.rec.kategori_pasien).map(k => k.rec.kategori_pasien).pop();
    const akhir = milik[milik.length - 1];
    return { data: byId.get(id) || {}, nama: akhir.nama, no_rm: akhir.no_rm, terakhir: akhir.tanggal, jumlah: milik.length, kategori: kategori };
  });
  const tabel = (judul, kolom, urut, fn) => {
    const n = hitung_(orang, fn);
    return {
      judul: judul, batang: 1, kolom: [[kolom, 'teks'], ['Pasien', 'angka'], ['Persen', 'angka']],
      baris: urut.concat(TIDAK_TERCATAT).filter(u => n.get(u)).map(u => [u, n.get(u), persen_(n.get(u), orang.length)])
    };
  };
  return {
    id: 'pasien', judul: 'Pasien', catatan: ['Setiap pasien dihitung satu kali walau datang beberapa kali.'],
    tabel: [
      tabel('Jenis kelamin', 'Jenis kelamin', ['Laki-laki', 'Perempuan'],
        o => ({ L: 'Laki-laki', P: 'Perempuan' })[cleanJk_(o.data.jenis_kelamin)] || TIDAK_TERCATAT),
      tabel('Kategori pasien', 'Kategori', ['Perawatan', 'Pengobatan'],
        o => ({ perawatan: 'Perawatan', pengobatan: 'Pengobatan' })[o.kategori] || TIDAK_TERCATAT),
      tabel('Kelompok umur', 'Umur', KELOMPOK_UMUR.map(u => u[1]), o => kelompokUmur_(o.data.tgl_lahir, pada)),
      {
        judul: 'Pasien paling sering datang (20 teratas)',
        kolom: [['No RM', 'teks']].concat(lihatNama ? [['Nama', 'teks']] : [], [['Kunjungan', 'angka'], ['Terakhir datang', 'tanggal']]),
        baris: orang.filter(o => o.jumlah > 1).sort((a, b) => b.jumlah - a.jumlah || b.terakhir.localeCompare(a.terakhir)).slice(0, 20)
          .map(o => [o.no_rm].concat(lihatNama ? [o.nama] : [], [o.jumlah, o.terakhir]))
      }
    ]
  };
}

function urutJumlah_(map) {
  return Array.from(map.entries()).sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
}

function laporanTindakan_(p) {
  return {
    id: 'tindakan', judul: 'Tindakan', catatan: ['Satu kunjungan bisa berisi dua tindakan.'],
    tabel: [{
      judul: 'Tindakan per jenis', batang: 1, kolom: [['Jenis tindakan', 'teks'], ['Jumlah', 'angka'], ['Persen', 'angka']],
      baris: urutJumlah_(hitung_(p.tindakan, t => t.jenis)).map(x => [x[0], x[1], persen_(x[1], p.tindakan.length)])
    }]
  };
}

// Riwayat menyimpan nama petugas saat itu, jadi nomor ID dicocokkan lewat nama
function noIdOf_(users, nama) {
  return users.filter(u => String(u.nama || '') === nama && u.no_id).map(u => u.no_id).join(' / ') || '-';
}

function laporanStaf_(d, p, f) {
  const tampil = nama => !f.terapis || nama === f.terapis;
  const kolom = ['registrasi', 'konsultasi', 'tindakan', 'selesai', 'steril'];
  const staf = new Map(f.pasien ? [] : stafKerja_(d.kerja).map(u => [u.nama, {}]));
  const tambah = (nama, apa) => {
    const n = String(nama || '').trim() || TIDAK_TERCATAT;
    if (!staf.has(n)) staf.set(n, {});
    staf.get(n)[apa] = (staf.get(n)[apa] || 0) + 1;
  };
  p.kunjungan.forEach(k => {
    if (k.visit) tambah(k.visit.oleh_registrasi, 'registrasi');
    if (k.visit && k.visit.status === 'selesai') tambah(k.visit.oleh_selesai, 'selesai');
    if (k.rec) tambah(k.rec.terapis, 'konsultasi');
  });
  p.tindakan.forEach(t => tambah(t.terapis, 'tindakan'));
  p.sterilRows.forEach(s => tambah(s.petugas, 'steril'));
  const akhiri = (a, b) => (a === TIDAK_TERCATAT) - (b === TIDAK_TERCATAT);
  const jenis = urutJumlah_(hitung_(p.tindakan.filter(t => tampil(String(t.terapis || '').trim())), t => t.jenis)).map(x => x[0]);
  const per = hitung_(p.tindakan, t => `${String(t.terapis || '').trim() || TIDAK_TERCATAT}|${t.jenis}`);
  const total = hitung_(p.tindakan, t => String(t.terapis || '').trim() || TIDAK_TERCATAT);
  return {
    id: 'staf', judul: 'Kinerja Staf', catatan: ['Nama mengikuti yang tercatat saat itu. Bila nama akun pernah diganti, staf itu tampil sebagai dua baris.'],
    tabel: [
      {
        judul: 'Pekerjaan per staf',
        kolom: [['Nama', 'teks'], ['No. ID', 'teks'], ['Registrasi', 'angka'], ['Konsultasi', 'angka'], ['Tindakan', 'angka'], ['Tekan Selesai', 'angka'], ['Isi sterilisasi', 'angka']],
        baris: Array.from(staf.keys()).filter(tampil).sort(akhiri).map(n => [n, noIdOf_(d.users, n)].concat(kolom.map(c => staf.get(n)[c] || 0)))
      },
      {
        judul: 'Tindakan per terapis',
        kolom: [['Nama', 'teks']].concat(jenis.map(j => [j, 'angka']), [['Jumlah', 'angka']]),
        baris: urutJumlah_(total).filter(x => tampil(x[0])).sort((a, b) => akhiri(a[0], b[0])).map(x => [x[0]].concat(jenis.map(j => per.get(`${x[0]}|${j}`) || 0), [x[1]]))
      }
    ]
  };
}

function laporanBooking_(p, today) {
  const menunggu = b => BOOKING_MENUNGGU.indexOf(b.status) >= 0;
  const nama = b => (menunggu(b) && b.tanggal < today ? 'Lewat, status belum diperbarui' : b.status);
  const n = hitung_(p.bookings, nama);
  const urut = ['Terjadwal', 'Terkonfirmasi', 'Datang', 'Tidak datang', 'Batal', 'Ubah Jadwal', 'Lewat, status belum diperbarui'];
  const terapis = urutJumlah_(hitung_(p.bookings, b => b.terapis || 'Belum ditentukan'));
  const status = (t, s) => p.bookings.filter(b => (b.terapis || 'Belum ditentukan') === t && b.status === s).length;
  return {
    id: 'booking', judul: 'Booking',
    catatan: ['Persentase kehadiran = Datang dibagi (Datang + Tidak datang).',
      `Booking yang dipindah waktu: ${p.dipindah}. Yang dihitung di tabel hanya jadwal barunya. "Ubah Jadwal" berarti belum dapat jadwal baru.`],
    tabel: [
      {
        judul: 'Booking per status', batang: 1, kolom: [['Status', 'teks'], ['Jumlah', 'angka'], ['Persen', 'angka']],
        baris: urut.filter(s => n.get(s)).map(s => [s, n.get(s), persen_(n.get(s), p.bookings.length)])
      },
      {
        judul: 'Booking per terapis',
        kolom: [['Terapis', 'teks'], ['Booking', 'angka'], ['Datang', 'angka'], ['Tidak datang', 'angka'], ['Batal', 'angka'], ['Kehadiran (%)', 'angka']],
        baris: terapis.map(x => {
          const datang = status(x[0], 'Datang');
          const tidak = status(x[0], 'Tidak datang');
          return [x[0], x[1], datang, tidak, status(x[0], 'Batal'), persen_(datang, datang + tidak)];
        })
      }
    ]
  };
}

function laporanSteril_(d, p, lihatNama) {
  const wajib = p.tindakan.filter(t => t.wajib);
  const isi = p.sterilRows;
  const sudah = wajib.length - p.sterilBelum.length;
  return {
    id: 'steril', judul: 'Sterilisasi', catatan: ['Yang wajib diisi: tindakan pada kunjungan yang sudah ditekan Selesai.'],
    tabel: [
      {
        judul: 'Kelengkapan', batang: 1, kolom: [['Keterangan', 'teks'], ['Tindakan', 'angka'], ['Persen', 'angka']],
        baris: wajib.length ? [['Sudah diisi', sudah, persen_(sudah, wajib.length)], ['Belum diisi', p.sterilBelum.length, persen_(p.sterilBelum.length, wajib.length)]] : []
      },
      {
        judul: 'Keterangan alat', batang: 1, kolom: [['Alat', 'teks'], ['Jumlah', 'angka']],
        baris: urutJumlah_(hitung_(isi, s => String(s.alat || TIDAK_TERCATAT)))
      },
      {
        judul: 'Petugas yang mengisi', batang: 2, kolom: [['Nama', 'teks'], ['No. ID', 'teks'], ['Jumlah', 'angka']],
        baris: urutJumlah_(hitung_(isi, s => String(s.petugas || TIDAK_TERCATAT))).map(x => [x[0], noIdOf_(d.users, x[0]), x[1]])
      },
      {
        judul: 'Daftar yang belum diisi',
        kolom: [['Tanggal', 'tanggal'], ['No RM', 'teks']].concat(lihatNama ? [['Pasien', 'teks']] : [], [['Tindakan', 'teks'], ['Terapis', 'teks']]),
        baris: p.sterilBelum.slice().sort((a, b) => a.k.tanggal.localeCompare(b.k.tanggal))
          .map(t => [t.k.tanggal, t.k.no_rm].concat(lihatNama ? [t.k.nama] : [], [t.jenis, t.terapis || TIDAK_TERCATAT]))
      }
    ]
  };
}

function laporanHadir_(d, mulai, akhir, terapis) {
  const kode = ['s1', 's2', 's3', 'masuk', 'libur', 'izin', 'sakit', ''];
  const hari = [];
  for (let t = mulai; t <= akhir; t = addDays_(t, 1)) if (bukaKlinik_(d.kerja, t)) hari.push(t);
  return {
    id: 'hadir', judul: 'Kehadiran Staf',
    catatan: ['Menurut Jadwal Kerja, bukan absensi. Izin dan sakit hanya terhitung bila dicatat di Jadwal Kerja.', `Hari klinik buka pada periode ini: ${hari.length}.`],
    tabel: [{
      judul: 'Jadwal kerja per staf (hari)',
      kolom: [['Nama', 'teks'], ['No. ID', 'teks'], ['Bagian', 'teks'], ['Shift 1', 'angka'], ['Shift 2', 'angka'], ['Shift 3', 'angka'], ['Masuk', 'angka'],
        ['Libur', 'angka'], ['Izin', 'angka'], ['Sakit', 'angka'], ['Belum diisi', 'angka'], ['Total jam', 'angka']],
      baris: stafKerja_(d.kerja).filter(u => !terapis || String(u.nama || '').trim() === terapis).map(u => {
        // Hanya perubahan milik staf ini, supaya pencarian per tanggal tetap cepat
        const milik = Object.assign({}, d.kerja, {
          pola: d.kerja.pola.filter(x => String(x.user_id) === String(u.id)), ubah: d.kerja.ubah.filter(x => String(x.user_id) === String(u.id))
        });
        const jadwal = hari.map(t => kerjaStaf_(milik, u, t));
        const n = hitung_(jadwal, x => x.kode);
        const menit = jadwal.reduce((a, x) => a + (x.jam ? toMinutes_(x.jam[1]) - toMinutes_(x.jam[0]) : 0), 0);
        return [u.nama, u.no_id || '-', LEVEL_BAWAAN[u.kelompok].nama].concat(kode.map(c => n.get(c) || 0), [Math.round(menit / 6) / 10]);
      })
    }]
  };
}

function handleLaporan_(p, user) {
  if (getDbMode_() !== 'sheets') return jsonResponse_({ ok: false, error: 'Laporan hanya tersedia untuk mode Google Sheets.' });
  const mulai = String(p.mulai || '');
  const akhir = String(p.akhir || '');
  if (!isIsoDate_(mulai) || !isIsoDate_(akhir)) return jsonResponse_({ ok: false, error: 'Tanggal laporan tidak valid.' });
  if (akhir < mulai) return jsonResponse_({ ok: false, error: 'Tanggal akhir harus sama atau setelah tanggal mulai.' });
  if (addDays_(mulai, LAPORAN_MAKS_HARI - 1) < akhir) return jsonResponse_({ ok: false, error: `Periode laporan maksimal ${LAPORAN_MAKS_HARI} hari.` });
  const pasien = String(p.pasien || '').trim();
  if (pasien && !hasHak_(user, 'lihat_pasien')) return noHakError_('lihat_pasien');
  const data = laporan_(mulai, akhir, user, { terapis: String(p.terapis || '').trim(), pasien: pasien });
  return jsonResponse_(data.error ? { ok: false, error: data.error } : { ok: true, data: data });
}

// ---------------- Adapter Google Sheets ----------------
function getSpreadsheet_() {
  const id = getProp_('SPREADSHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

function getOrCreateSheet_(name, headers) {
  const ss = getSpreadsheet_();
  if (!ss) throw new Error('SPREADSHEET_ID belum diatur di Script Properties.');
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  return sheet;
}

function rowToObject_(head, row) {
  const obj = {};
  head.forEach((h, i) => {
    let val = row[i];
    if (val instanceof Date) val = val.toISOString();
    if (h === 'wa_terkirim') val = (val === true || String(val).toLowerCase() === 'true');
    obj[h] = val;
  });
  return obj;
}

function sheetToObjects_(name, headers) {
  const sheet = getOrCreateSheet_(name, headers);
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) return [];
  const head = values[0];
  return values.slice(1).map(row => rowToObject_(head, row));
}

// Pastikan semua `headers` ada di baris 1. Header yang belum ada ditambahkan
// HANYA di ujung kanan (kolom lama tidak digeser). Mengembalikan header aktual.
function ensureHeaders_(sheet, headers) {
  const values = sheet.getDataRange().getValues();
  const current = (values[0] || []).map(h => String(h));
  while (current.length && current[current.length - 1] === '') current.pop();
  const missing = headers.filter(h => current.indexOf(h) < 0);
  if (missing.length) {
    sheet.getRange(1, current.length + 1, 1, missing.length).setValues([missing]);
  }
  return current.concat(missing);
}

function appendObjectToSheet_(name, headers, obj) {
  const sheet = getOrCreateSheet_(name, headers);
  const head = ensureHeaders_(sheet, headers);
  // Tulis berdasarkan header aktual sheet, bukan urutan konstanta
  const row = head.map(h => (obj[h] !== undefined && obj[h] !== null ? obj[h] : ''));
  sheet.appendRow(row);
  return obj;
}

// Tambah banyak baris sekaligus (satu kali tulis), berdasarkan header aktual.
// Baris sheet ditambah bila kurang (getRange tidak menambah baris sendiri).
// Kolom di `textCols` diformat teks dulu agar nol di depan (mis. No RM) tidak hilang.
function appendObjectsToSheet_(name, headers, objs, textCols) {
  if (!objs.length) return;
  const sheet = getOrCreateSheet_(name, headers);
  const head = ensureHeaders_(sheet, headers);
  const rows = objs.map(o => head.map(h => (o[h] !== undefined && o[h] !== null ? o[h] : '')));
  const start = sheet.getLastRow() + 1;
  const need = start + rows.length - 1 - sheet.getMaxRows();
  if (need > 0) sheet.insertRowsAfter(sheet.getMaxRows(), need);
  (textCols || []).forEach(c => {
    const idx = head.indexOf(c);
    if (idx >= 0) sheet.getRange(start, idx + 1, rows.length, 1).setNumberFormat('@');
  });
  sheet.getRange(start, 1, rows.length, head.length).setValues(rows);
  if (name === 'Pasien') catatPasien_(objs.map(o => o.id));
}

function updateSheetFieldById_(name, headers, id, field, value) {
  const sheet = getOrCreateSheet_(name, headers);
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) return false;
  const head = values[0];
  const idIdx = head.indexOf('id');
  const colIdx = head.indexOf(field);
  if (idIdx < 0 || colIdx < 0) return false;
  for (let r = values.length - 1; r >= 1; r--) {
    if (String(values[r][idIdx]) === String(id)) {
      sheet.getRange(r + 1, colIdx + 1).setValue(value);
      return true;
    }
  }
  return false;
}

// Menimpa beberapa kolom pada baris dengan `id` tertentu, berdasarkan nama header
// baris 1 (bukan posisi). Field yang tidak ada di header diabaikan; tidak menambah kolom.
function updateSheetRowById_(name, headers, id, fields) {
  const sheet = getOrCreateSheet_(name, headers);
  const head = ensureHeaders_(sheet, headers);
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) return false;
  const idIdx = head.indexOf('id');
  if (idIdx < 0) return false;
  for (let r = values.length - 1; r >= 1; r--) {
    if (String(values[r][idIdx]) === String(id)) {
      Object.keys(fields).forEach(field => {
        const colIdx = head.indexOf(field);
        if (colIdx < 0 || field === 'id') return;
        const val = fields[field];
        sheet.getRange(r + 1, colIdx + 1).setValue(val !== undefined && val !== null ? val : '');
      });
      if (name === 'Pasien') catatPasien_([id]);
      return true;
    }
  }
  return false;
}

function deleteSheetRowById_(name, headers, id) {
  const sheet = getOrCreateSheet_(name, headers);
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) return false;
  const idIdx = values[0].indexOf('id');
  if (idIdx < 0) return false;
  for (let r = values.length - 1; r >= 1; r--) {
    if (String(values[r][idIdx]) === String(id)) {
      sheet.deleteRow(r + 1);
      if (name === 'Pasien') catatPasien_([id]);
      return true;
    }
  }
  return false;
}

// ---------------- Adapter Supabase SQL (REST API) ----------------
function supabaseRequest_(tablePath, method, bodyObj) {
  const baseUrl = getProp_('SUPABASE_URL').replace(/\/$/, '');
  const secretKey = getProp_('SUPABASE_SECRET_KEY');
  if (!baseUrl || !secretKey) {
    throw new Error('SUPABASE_URL atau SUPABASE_SECRET_KEY belum diatur di Script Properties.');
  }
  const options = {
    method: method || 'GET',
    muteHttpExceptions: true,
    headers: {
      // Secret key format baru (sb_secret_...) wajib di header apikey, BUKAN Bearer JWT
      'apikey': secretKey,
      'Content-Type': 'application/json',
      'Prefer': 'return=representation'
    }
  };
  if (bodyObj !== undefined) {
    options.payload = JSON.stringify(bodyObj);
  }
  const res = UrlFetchApp.fetch(`${baseUrl}/rest/v1/${tablePath}`, options);
  const code = res.getResponseCode();
  const text = res.getContentText();
  if (code >= 400) {
    throw new Error(`Supabase HTTP ${code}: ${text}`);
  }
  return text ? JSON.parse(text) : null;
}

// ---------------- Proxy API WhatsApp (Server-side) ----------------
// Device ID WooWa CRM: utama lalu cadangan. Semuanya sambungan WA Web dari nomor klinik yang sama.
function waDevices_() {
  return ['WA_DEVICE_ID', 'WA_DEVICE_ID_2', 'WA_DEVICE_ID_3'].map((k, i) => ({ id: getProp_(k), nama: `Perangkat ${i + 1}`, prop: k }))
    .filter((d, i, semua) => d.id && semua.findIndex(x => x.id === d.id) === i);
}

// WooWa memastikan pesan ditolak karena perangkatnya, jadi aman dicoba lewat perangkat lain.
// Jawaban lain (lambat, HTTP 504) tidak termasuk: pesannya mungkin sudah terkirim.
function waPerangkatMati_(body) {
  return /device(\s*id)?\s+(is\s+)?(not\s+(connected|found)|disconnected)/i.test(String(body || ''));
}

// Perangkat yang terakhir kali ditolak: { deviceId: waktu ISO pertama terputus }
function waPutus_() {
  try {
    return JSON.parse(getProp_('WA_PUTUS') || '{}') || {};
  } catch (e) {
    return {};
  }
}

// Gangguan pencatatan tidak boleh membuat pesan yang sudah terkirim tampak gagal
function catatWaPutus_(id, putus) {
  try {
    const lama = waPutus_();
    if (!!lama[id] === putus) return;
    const baru = {};
    waDevices_().forEach(d => { if (lama[d.id]) baru[d.id] = lama[d.id]; });
    if (putus) baru[id] = new Date().toISOString();
    else delete baru[id];
    scriptProps_().setProperty('WA_PUTUS', JSON.stringify(baru));
  } catch (err) {
    console.error(`Status perangkat WA gagal dicatat: ${err.message}`);
  }
}

// Untuk peringatan di CRM; Device ID tidak ikut dikirim ke halaman
function waPerangkat_() {
  if (getProp_('WA_PROVIDER').toLowerCase() !== 'woowa') return [];
  const putus = waPutus_();
  return waDevices_().map(d => ({ nama: d.nama, putus: putus[d.id] || '' }));
}

function sendWhatsApp_(target, message) {
  const devices = getProp_('WA_PROVIDER').toLowerCase() === 'woowa' ? waDevices_() : [];
  if (!devices.length) return kirimWa_(target, message, getProp_('WA_DEVICE_ID'));
  let result;
  for (let i = 0; i < devices.length; i++) {
    result = kirimWa_(target, message, devices[i].id, devices[i].prop);
    if (result.ok) catatWaPutus_(devices[i].id, false);
    if (!result.perangkatMati) return result;
    catatWaPutus_(devices[i].id, true);
  }
  if (devices.length > 1) result.error = `Semua perangkat WA (${devices.length}) terputus. ${result.error}`;
  return result;
}

// Satu kali kirim lewat satu perangkat
function kirimWa_(target, message, deviceId, propName) {
  const url = getProp_('WA_API_URL');
  const token = getProp_('WA_API_TOKEN');
  const provider = (getProp_('WA_PROVIDER') || 'generic').toLowerCase();

  // WooWa CRM (crm.woo-wa.com/send/message-text) mengenali pengirim dari deviceId, tanpa token
  const isWooWaCrm = provider === 'woowa' && !!deviceId;

  if (!url || (!token && !isWooWaCrm)) {
    return { ok: false, skipped: true, error: 'WA_API_URL atau WA_API_TOKEN belum diatur.' };
  }
  const phone = normalizePhone_(target);
  if (!phone) {
    return { ok: false, error: 'Nomor WhatsApp tujuan kosong/tidak valid.' };
  }

  let headers = { 'Content-Type': 'application/json' };
  let payload = {};

  if (provider === 'bearer') {
    headers['Authorization'] = `Bearer ${token}`;
    payload = { target: phone, message: message };
  } else if (isWooWaCrm) {
    payload = { deviceId: deviceId, number: phone, message: message };
  } else if (provider === 'woowa') {
    // WooWa versi lama (Eco)
    payload = { key: token, phone_no: phone, message: message };
  } else {
    // Format gateway generik
    headers['Authorization'] = token;
    payload = { target: phone, message: message };
  }

  // Gateway multi-perangkat lain wajib tahu nomor/perangkat pengirim
  if (deviceId && !isWooWaCrm) {
    headers['x-device-id'] = deviceId;
    payload.device_id = deviceId;
  }

  let res;
  try {
    res = UrlFetchApp.fetch(url, {
      method: 'POST',
      // Di Apps Script jenis isi diatur lewat contentType (bawaan: form-urlencoded)
      contentType: 'application/json',
      muteHttpExceptions: true,
      headers: headers,
      payload: JSON.stringify(payload)
    });
  } catch (err) {
    // URL salah / gateway tidak bisa dihubungi: jangan gagalkan penyimpanan RM
    return { ok: false, status: 0, error: `Gateway WA tidak bisa dihubungi: ${waSafeText_(err.message, token, deviceId)}` };
  }
  const status = res.getResponseCode();
  const body = res.getContentText();
  const httpOk = status >= 200 && status < 300;
  // WooWa membalas HTTP 200 juga saat gagal; berhasil hanya bila isinya "Success"
  const ok = httpOk && (provider !== 'woowa' || isWooWaSuccess_(body));
  const result = { ok: ok, status: status, body: waSafeText_(body, token, deviceId) };
  if (!ok) {
    if (isWooWaCrm && waPerangkatMati_(body)) result.perangkatMati = true;
    result.error = `Gateway WA menolak (HTTP ${status}): ${waSafeText_(body, token, deviceId) || '(tanpa isi)'}`;
    if (!deviceId && /device.?id/i.test(body)) {
      result.error += ' → Isi WA_DEVICE_ID di Script Properties dengan ID perangkat dari dashboard WooWa.';
    } else if (/device not found/i.test(body)) {
      result.error += ` → ${propName || 'WA_DEVICE_ID'} salah. Salin ulang Device ID dari profil WooWa CRM, menu Whatsapp API.`;
    } else if (result.perangkatMati) {
      result.error += ' → WhatsApp klinik terputus. Sambungkan ulang di dashboard WooWa (pindai kode QR dari HP klinik), lalu kirim lagi.';
    } else if (status >= 500) {
      // Server gateway tidak menjawab tepat waktu; pesan kadang tetap terkirim belakangan
      result.error += ' → Server WA tidak merespons. Pastikan nomor WA klinik masih terhubung di dashboard WooWa. Cek HP pasien dulu sebelum kirim ulang agar tidak dobel.';
    }
  }
  return result;
}

function isWooWaSuccess_(body) {
  const text = String(body || '').trim();
  if (text.toLowerCase() === 'success') return true;
  try {
    const j = JSON.parse(text);
    return !!j && (String(j.status).toLowerCase() === 'success' || j.status === true || j.success === true);
  } catch (e) {
    return false;
  }
}

// Isi jawaban gateway untuk ditampilkan: tanpa token/kunci, maksimal 200 karakter
function waSafeText_(text, token, deviceId) {
  let s = String(text || '').replace(/\s+/g, ' ').trim();
  if (token) s = s.split(token).join('***');
  if (deviceId) s = s.split(deviceId).join('***');
  return s.length > 200 ? s.slice(0, 200) + '…' : s;
}

// ---------------- Operasi Data Terpadu ----------------
// Field rekam medis yang berasal dari input form (dipakai create & update).
// Tidak memuat id, created_at, dan wa_terkirim.
function buildRecordFields_(d) {
  const gula = cleanLabValue_(d.lab_gula_darah);
  return Object.assign({
    patient_id: d.patient_id || null,
    no_rm: String(d.no_rm || ''),
    nama_pasien: String(d.nama_pasien || '').trim(),
    no_wa: normalizePhone_(d.no_wa),
    tanggal_kunjungan: d.tanggal_kunjungan || Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd'),
    terapis: String(d.terapis || '').trim(),
    keluhan_utama: String(d.keluhan_utama || '').trim(),
    tcm_wang_lidah: String(d.tcm_wang_lidah || '').trim(),
    tcm_wen_suara: String(d.tcm_wen_suara || '').trim(),
    tcm_wen_tanya: String(d.tcm_wen_tanya || '').trim(),
    tcm_qie_nadi: String(d.tcm_qie_nadi || '').trim(),
    tcm_diferensiasi_sindrom: String(d.tcm_diferensiasi_sindrom || '').trim(),
    thibun_mizaj: String(d.thibun_mizaj || '').trim(),
    vital_tensi: String(d.vital_tensi || '').trim(),
    vital_nadi_bpm: String(d.vital_nadi_bpm || '').trim(),
    layanan: String(d.layanan || '').trim(),
    titik_terapi: String(d.titik_terapi || '').trim(),
    resep_herbal: String(d.resep_herbal || '').trim(),
    anjuran_edukasi: String(d.anjuran_edukasi || '').trim(),
    jadwal_kontrol: d.jadwal_kontrol || null,
    lab_gula_darah: gula,
    lab_gula_jenis: gula && LAB_GULA_JENIS.indexOf(d.lab_gula_jenis) >= 0 ? d.lab_gula_jenis : '',
    lab_asam_urat: cleanLabValue_(d.lab_asam_urat),
    lab_kolesterol: cleanLabValue_(d.lab_kolesterol),
    lab_hemoglobin: cleanLabValue_(d.lab_hemoglobin)
  }, programFields_(d), diagnosisFields_(d));
}

// Diagnosa dokter & prognosis (opsional). Seperti kategori: tidak dikirim = tidak diubah.
function diagnosisFields_(d) {
  const fields = {};
  if (d.diagnosa_dokter !== undefined) fields.diagnosa_dokter = String(d.diagnosa_dokter || '').trim();
  if (d.prognosis !== undefined) fields.prognosis = PROGNOSIS.indexOf(d.prognosis) >= 0 ? d.prognosis : '';
  return fields;
}

function layananList_(v) {
  return String(v || '').split(',').map(s => s.trim()).filter(Boolean);
}

// Tindakan dalam satu sesi: maksimal 2 jenis berbeda, masing-masing dengan terapis.
// `stored` = RM yang sedang diedit. Mengembalikan { error } atau { fields }.
function checkTindakan_(d, stored) {
  const list = layananList_(d.layanan);
  const names = [d.terapis_tindakan_1, d.terapis_tindakan_2].map(t => String(t || '').trim());
  const sent = d.terapis_tindakan_1 !== undefined || d.terapis_tindakan_2 !== undefined;
  const unchanged = !!stored && layananList_(stored.layanan).join() === list.join();
  const storedHasNames = !!stored && !!(stored.terapis_tindakan_1 || stored.terapis_tindakan_2);
  // RM lama (belum ada terapis per tindakan) tetap bisa disimpan selama tindakannya tidak diubah
  if (unchanged && (!sent || (!storedHasNames && !names.some(Boolean)))) return { fields: {} };
  if (list.length > MAX_TINDAKAN) return { error: `Maksimal ${MAX_TINDAKAN} jenis tindakan dalam satu sesi.` };
  if (new Set(list).size !== list.length) return { error: 'Jenis tindakan 1 dan 2 tidak boleh sama.' };
  // Aplikasi versi lama tidak mengirim terapis tindakan
  const missing = sent ? list.find((jenis, i) => !names[i]) : '';
  if (missing) return { error: `Pilih terapis untuk ${missing}.` };
  return { fields: {
    terapis_tindakan_1: list[0] ? names[0] : '',
    terapis_tindakan_2: list[1] ? names[1] : ''
  } };
}

// RM tersimpan berdasarkan id, atau undefined
function findRecord_(id, mode) {
  return mode === 'supabase'
    ? (supabaseRequest_(`medical_records?id=eq.${encodeURIComponent(id)}&limit=1`, 'GET') || [])[0]
    : sheetToObjects_('RekamMedis', RECORD_HEADERS).find(r => String(r.id) === String(id));
}

// Kategori pasien & jadwal sesi. Field yang tidak dikirim (aplikasi versi lama)
// tidak disertakan, supaya edit RM tidak menghapus jadwal yang sudah tersimpan.
function programFields_(d) {
  if (d.kategori_pasien === undefined) return {};
  const isProgram = d.kategori_pasien === 'pengobatan';
  return {
    kategori_pasien: String(d.kategori_pasien || ''),
    jumlah_sesi: isProgram ? Number(d.jumlah_sesi) : '',
    jadwal_sesi: isProgram ? sessionDates_(d.jadwal_sesi).sort().join(',') : ''
  };
}

function sessionDates_(v) {
  return String(v || '').split(',').map(s => s.trim()).filter(Boolean);
}

function isIsoDate_(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// Pesan error kategori/jadwal sesi, atau '' bila valid
function programError_(d) {
  if (d.kategori_pasien === undefined || ['', 'perawatan'].indexOf(d.kategori_pasien) >= 0) return '';
  if (d.kategori_pasien !== 'pengobatan') return 'Kategori pasien tidak dikenali.';
  const n = Number(d.jumlah_sesi);
  if (!Number.isInteger(n) || n < 3 || n > 21) return 'Jumlah sesi pengobatan harus 3 sampai 21.';
  const dates = sessionDates_(d.jadwal_sesi);
  if (dates.length !== n || !dates.every(isIsoDate_) || new Set(dates).size !== n) {
    return 'Jadwal sesi tidak lengkap, ganda, atau tanggalnya tidak valid.';
  }
  return '';
}

// Nilai cek darah: koma desimal diganti titik ("5,6" → 5.6). Angka dikembalikan
// sebagai Number agar Sheets tidak menafsirkan teks menurut locale (mis. "12.5"
// dibaca sebagai tanggal di locale Indonesia). Selain angka tetap teks; kosong → ''.
function cleanLabValue_(v) {
  const s = String(v === undefined || v === null ? '' : v).trim().replace(',', '.');
  if (!s) return '';
  const n = Number(s);
  return Number.isFinite(n) ? n : s;
}

// Kata kunci berupa nomor telepon ("0812…", "+62 812-…") disamakan dengan format
// tersimpan (62812…); '' bila bukan nomor telepon.
function waKeyword_(keyword) {
  return /^[\d\s+().-]+$/.test(keyword) && keyword.replace(/\D/g, '').length >= 3 ? normalizePhone_(keyword) : '';
}

function listPatients_(q) {
  const mode = getDbMode_();
  let rows = mode === 'supabase'
    ? supabaseRequest_('patients?select=*&order=created_at.desc&limit=200', 'GET')
    : sheetToObjects_('Pasien', PATIENT_HEADERS).reverse();
  rows = rows.map(r => Object.assign(r, { no_rm: normRm_(r.no_rm) }));

  const keyword = String(q || '').trim().toLowerCase();
  if (keyword) {
    const wa = waKeyword_(keyword);
    rows = rows.filter(r =>
      String(r.nama || '').toLowerCase().includes(keyword) ||
      String(r.no_rm || '').toLowerCase().includes(keyword) ||
      String(r.no_wa || '').toLowerCase().includes(keyword) ||
      (wa && String(r.no_wa || '').includes(wa))
    );
  }
  return rows;
}

// Catatan perubahan pasien: [[versi, id], …] lama → baru. Layar mengirim versi terakhirnya dan
// hanya menerima pasien yang berubah sesudahnya. Satu Script Property maksimal 9 KB.
const PASIEN_LOG = 'PASIEN_LOG';
const PASIEN_LOG_MAX = 100;

function pasienLog_() {
  try {
    const log = JSON.parse(getProp_(PASIEN_LOG) || '[]');
    if (Array.isArray(log) && log.length) return log;
  } catch (err) { /* catatan rusak: mulai baru */ }
  return [['0', '']];
}

// Dipanggil setelah sheet Pasien ditulis (sudah di dalam lock). Datanya sudah tersimpan, jadi
// kegagalan mencatat tidak boleh tampak sebagai gagal simpan.
function catatPasien_(ids) {
  try {
    const versi = Utilities.getUuid().slice(0, 8);
    // Terlalu banyak sekaligus (import): kosongkan catatan, semua layar memuat ulang penuh
    const log = ids.length > PASIEN_LOG_MAX / 2 ? [[versi, '']]
      : pasienLog_().concat(ids.map(id => [versi, String(id)])).slice(-PASIEN_LOG_MAX);
    PropertiesService.getScriptProperties().setProperty(PASIEN_LOG, JSON.stringify(log));
  } catch (err) {
    console.error('Gagal mencatat perubahan pasien: ' + err.message);
  }
}

function sinkronPasien_(versi) {
  // Catatan dibaca sebelum sheet: perubahan di sela-sela terkirim lagi, tidak pernah terlewat
  const log = pasienLog_();
  const terbaru = log[log.length - 1][0];
  const posisi = versi ? log.map(x => x[0]).lastIndexOf(versi) : -1;
  if (posisi < 0) return { data: listPatients_(''), versi: terbaru };

  const sheet = getOrCreateSheet_('Pasien', PATIENT_HEADERS);
  const total = Math.max(0, sheet.getLastRow() - 1);
  const ids = Array.from(new Set(log.slice(posisi + 1).map(x => x[1])));
  const data = [];
  const ada = new Set();
  if (ids.length && total) {
    // Cukup baca kolom id, lalu baris yang berubah saja
    const head = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const cari = new Set(ids);
    sheet.getRange(2, head.indexOf('id') + 1, total, 1).getValues().forEach((r, i) => {
      const id = String(r[0]);
      if (!cari.has(id)) return;
      const p = rowToObject_(head, sheet.getRange(i + 2, 1, 1, head.length).getValues()[0]);
      ada.add(id);
      data.unshift(Object.assign(p, { no_rm: normRm_(p.no_rm) }));
    });
  }
  return { sebagian: true, versi: terbaru, total: total, data: data, hapus: ids.filter(id => !ada.has(id)) };
}

function listRecords_(q, patientId) {
  const mode = getDbMode_();
  let rows = mode === 'supabase'
    ? supabaseRequest_('medical_records?select=*&order=tanggal_kunjungan.desc,created_at.desc&limit=200', 'GET')
    : sheetToObjects_('RekamMedis', RECORD_HEADERS).reverse();
  rows = rows.map(r => Object.assign(r, { no_rm: normRm_(r.no_rm) }));

  if (patientId) {
    rows = rows.filter(r => String(r.patient_id) === String(patientId));
  }
  const keyword = String(q || '').trim().toLowerCase();
  if (keyword) {
    rows = rows.filter(r =>
      String(r.nama_pasien || '').toLowerCase().includes(keyword) ||
      String(r.no_rm || '').toLowerCase().includes(keyword) ||
      String(r.keluhan_utama || '').toLowerCase().includes(keyword) ||
      String(r.diagnosa_dokter || '').toLowerCase().includes(keyword) ||
      String(r.tcm_diferensiasi_sindrom || '').toLowerCase().includes(keyword) ||
      String(r.layanan || '').toLowerCase().includes(keyword)
    );
  }
  return rows;
}

function getDashboard_() {
  const mode = getDbMode_();
  // Hanya jumlahnya yang dipakai: jangan membaca isi belasan ribu pasien
  const totalPasien = mode === 'supabase' ? listPatients_('').length
    : Math.max(0, getOrCreateSheet_('Pasien', PATIENT_HEADERS).getLastRow() - 1);
  const records = listRecords_('', '');
  const now = new Date();
  const ymPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const kunjunganBulanIni = records.filter(r => String(r.tanggal_kunjungan || '').startsWith(ymPrefix)).length;

  return {
    totalPasien: totalPasien,
    totalKunjungan: records.length,
    kunjunganBulanIni: kunjunganBulanIni,
    dbMode: mode
  };
}

// ---------------- Handler HTTP GET & POST ----------------
function doGet(e) {
  try {
    levelMemo_ = null;
    const p = (e && e.parameter) || {};
    const action = p.action || 'ping';

    if (action === 'ping') {
      return jsonResponse_({
        ok: true,
        service: 'Rumah Sehat NBC - Rekam Medis TCM & Thibun Nabawi',
        dbMode: getDbMode_(),
        timestamp: new Date().toISOString()
      });
    }

    const user = authenticate_(p.token);
    if (!user) return authError_();

    if (GET_HAK[action] && !hasHak_(user, GET_HAK[action])) return noHakError_(GET_HAK[action]);

    if (action === 'me') {
      return jsonResponse_({ ok: true, data: user });
    }
    if (action === 'list_terapis') {
      const terapis = listUsersRaw_()
        .filter(u => u.aktif && u.tampil_terapis)
        .sort(urutNoId_)
        .map(u => ({ id: u.id, nama: String(u.nama || ''), jenis: String(u.jenis || '') }));
      return jsonResponse_({ ok: true, data: terapis });
    }
    if (action === 'list_users') {
      if (user.role !== 'administrator') return forbiddenError_();
      if (user.id === 'legacy') return legacyForbiddenError_();
      return jsonResponse_({ ok: true, data: listUsersRaw_().map(publicUser_), levels: levels_() });
    }
    if (action === 'dashboard') {
      // dbMode dipakai semua menu; angka ringkasannya hanya untuk yang berhak
      const data = hasHak_(user, 'lihat_antrean') ? getDashboard_() : { dbMode: getDbMode_() };
      if (user.role === 'administrator' && data.dbMode === 'sheets') data.salinan = readSheetIfExists_('Salinan', SALINAN_HEADERS)[0] || null;
      return jsonResponse_({ ok: true, data: data });
    }
    if (action === 'list_patients') {
      if (p.versi !== undefined && getDbMode_() === 'sheets') return jsonResponse_(Object.assign({ ok: true }, sinkronPasien_(p.versi)));
      return jsonResponse_({ ok: true, data: listPatients_(p.q || '') });
    }
    if (action === 'list_records') {
      return jsonResponse_({ ok: true, data: listRecords_(p.q || '', p.patient_id || '') });
    }
    if (action === 'list_visits') {
      if (getDbMode_() !== 'sheets') return visitsOnlySheetsError_();
      return jsonResponse_(Object.assign({ ok: true }, visitsWithSteril_(p.tanggal || '')));
    }

    if (action === 'list_bookings') {
      if (getDbMode_() !== 'sheets') return visitsOnlySheetsError_();
      return jsonResponse_({ ok: true, data: jadwalHarian_(p.tanggal || '') });
    }
    if (action === 'list_jadwal_kerja') {
      if (getDbMode_() !== 'sheets') return visitsOnlySheetsError_();
      return jsonResponse_({ ok: true, data: jadwalKerja_(p.tanggal || '', user) });
    }

    if (action === 'laporan') return handleLaporan_(p, user);
    if (['crm', 'riwayat_pesan', 'pesan', 'template_pesan', 'pesan_otomatis'].indexOf(action) >= 0) {
      if (getDbMode_() !== 'sheets') return visitsOnlySheetsError_();
      if (action === 'crm') return handleCrm_();
      if (action === 'riwayat_pesan') return handleRiwayatPesan_(p);
      if (action === 'pesan_otomatis') return handlePesanOtomatis_();
      return action === 'pesan' ? handlePesan_(p, user) : handleTemplatePesan_();
    }
    if (action === 'upah') return getDbMode_() === 'sheets' ? handleUpah_(p) : visitsOnlySheetsError_();

    return jsonResponse_({ ok: false, error: `Action GET tidak dikenali: ${action}` });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    levelMemo_ = null;
    lock.waitLock(15000);
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');

    const action = body.action || '';
    if (action === 'login') return handleLogin_(body);

    const user = authenticate_(body.token);
    if (!user) return authError_();

    if (action === 'logout') {
      if (user.id !== 'legacy') scriptProps_().deleteProperty(`sess_${String(body.token).trim()}`);
      return jsonResponse_({ ok: true });
    }

    if (USER_ADMIN_ACTIONS.indexOf(action) >= 0 && user.role !== 'administrator') return forbiddenError_();
    if (ACTION_HAK[action] && !hasHak_(user, ACTION_HAK[action])) return noHakError_(ACTION_HAK[action]);
    if (USER_ADMIN_ACTIONS.indexOf(action) >= 0 && user.id === 'legacy') return legacyForbiddenError_();
    if (action === 'create_user') return handleCreateUser_(body);
    if (action === 'update_user') return handleUpdateUser_(body);
    if (action === 'reset_pin') return handleResetPin_(body);
    if (action === 'create_level' || action === 'update_level') return handleSaveLevel_(body, user);
    if (action === 'delete_level') return handleDeleteLevel_(body);
    if (action === 'import_patients') return handleImportPatients_(body);

    const mode = getDbMode_();

    if (['create_visit', 'move_visit', 'delete_visit'].indexOf(action) >= 0) {
      if (mode !== 'sheets') return visitsOnlySheetsError_();
      if (action === 'create_visit') return handleCreateVisit_(body, user);
      if (action === 'move_visit') return handleMoveVisit_(body, user);
      if (!body.id) return jsonResponse_({ ok: false, error: 'Parameter id wajib diisi.' });
      deleteSheetRowById_('Kunjungan', VISIT_HEADERS, body.id);
      return jsonResponse_({ ok: true, id: body.id });
    }

    if (['save_booking', 'set_booking_status', 'set_libur', 'save_jadwal'].indexOf(action) >= 0) {
      if (mode !== 'sheets') return visitsOnlySheetsError_();
      if (action === 'save_booking') return handleSaveBooking_(body, user);
      if (action === 'set_booking_status') return handleSetBookingStatus_(body, user);
      if (action === 'set_libur') return handleSetLibur_(body, user);
      return handleSaveJadwal_(body);
    }

    if (action === 'save_pola_kerja' || action === 'save_hari_kerja') {
      if (mode !== 'sheets') return visitsOnlySheetsError_();
      return action === 'save_pola_kerja' ? handleSavePolaKerja_(body, user) : handleSaveHariKerja_(body, user);
    }

    if (['save_tarif', 'bayar_upah', 'batal_upah'].indexOf(action) >= 0) {
      if (mode !== 'sheets') return visitsOnlySheetsError_();
      if (action === 'save_tarif') return handleSaveTarif_(body, user);
      return action === 'bayar_upah' ? handleBayarUpah_(body, user) : handleBatalUpah_(body, user);
    }

    if (['kirim_pesan', 'tandai_pesan', 'save_template', 'save_pesan_otomatis'].indexOf(action) >= 0) {
      if (mode !== 'sheets') return visitsOnlySheetsError_();
      if (action === 'kirim_pesan') return handleKirimPesan_(body, user);
      if (action === 'save_pesan_otomatis') return handleSavePesanOtomatis_(body, user);
      return action === 'tandai_pesan' ? handleTandaiPesan_(body, user) : handleSaveTemplate_(body, user);
    }

    if (action === 'save_steril') {
      if (mode !== 'sheets') return visitsOnlySheetsError_();
      return handleSaveSteril_(body, user);
    }

    if (action === 'create_patient') {
      const d = body.data || {};
      if (!d.nama || !d.no_wa) {
        return jsonResponse_({ ok: false, error: 'Nama dan nomor WhatsApp wajib diisi.' });
      }
      const manualRm = normRm_(d.no_rm);
      const rmError = manualRm ? manualRmError_(manualRm, mode) : '';
      if (rmError) return jsonResponse_({ ok: false, error: rmError });
      const row = Object.assign({
        id: Utilities.getUuid(),
        no_rm: manualRm || nextNoRm_(mode === 'supabase' ? listPatients_('') : sheetToObjects_('Pasien', PATIENT_HEADERS)),
        created_at: new Date().toISOString(),
        nama: String(d.nama).trim(),
        no_wa: normalizePhone_(d.no_wa),
        jenis_kelamin: d.jenis_kelamin || 'L',
        tgl_lahir: d.tgl_lahir || null,
        alamat: String(d.alamat || '').trim(),
        riwayat_alergi: String(d.riwayat_alergi || '').trim()
      }, patientIntakeFields_(d));
      if (mode === 'supabase') {
        const inserted = supabaseRequest_('patients', 'POST', row);
        return jsonResponse_({ ok: true, data: inserted[0] });
      }
      appendObjectsToSheet_('Pasien', PATIENT_HEADERS, [row], ['no_rm', 'keluhan_utama']);
      return jsonResponse_({ ok: true, data: row });
    }

    if (action === 'delete_patient') return handleDeletePatient_(body, mode);

    if (action === 'create_record') {
      const d = body.data || {};
      if (!d.nama_pasien || !d.keluhan_utama) {
        return jsonResponse_({ ok: false, error: 'Nama pasien dan keluhan utama wajib diisi.' });
      }
      if (!String(d.terapis || '').trim()) return jsonResponse_({ ok: false, error: 'Pilih terapis konsultasi.' });
      const programError = programError_(d);
      if (programError) return jsonResponse_({ ok: false, error: programError });
      // Pasiennya dihapus petugas lain selagi formulir diisi
      if (d.patient_id && mode === 'sheets' &&
        !sheetToObjects_('Pasien', PATIENT_HEADERS).some(p => String(p.id) === String(d.patient_id))) {
        return jsonResponse_({ ok: false, error: 'Data pasien ini sudah dihapus. Daftarkan ulang pasiennya, lalu pilih lagi.' });
      }
      if (body.visit_id && mode === 'sheets') {
        // Dua petugas mengisi pasien yang sama: RM kedua tidak boleh menggantikan yang pertama
        const visit = listVisitsRaw_().find(v => String(v.id) === String(body.visit_id));
        if (visit && visit.record_id && findRecord_(visit.record_id, mode)) {
          return jsonResponse_({ ok: false, error: `RM ${visit.nama_pasien} sudah diisi petugas lain. Buka lewat kartunya di Dashboard.` });
        }
      }
      const tindakan = hasHak_(user, 'rm_tindakan') ? checkTindakan_(d) : { fields: {} };
      if (tindakan.error) return jsonResponse_({ ok: false, error: tindakan.error });
      const row = Object.assign({
        id: Utilities.getUuid(),
        created_at: new Date().toISOString()
      }, allowedRecordFields_(buildRecordFields_(d), user), tindakan.fields, { wa_terkirim: false });
      // Bagian yang tidak boleh diisi pengguna ini disimpan kosong
      Object.keys(RM_SECTIONS).forEach(s => {
        if (!hasHak_(user, s)) RM_SECTIONS[s].forEach(f => { row[f] = f === 'jadwal_kontrol' ? null : ''; });
      });

      let saved = row;
      let antrean = '';
      if (mode === 'supabase') {
        const inserted = supabaseRequest_('medical_records', 'POST', row);
        saved = inserted[0];
      } else {
        appendObjectToSheet_('RekamMedis', RECORD_HEADERS, row);
        // RM sudah tersimpan: gangguan pada antrean tidak boleh membuat petugas menyimpan RM dua kali
        try {
          const linked = body.visit_id && linkVisitRecord_(body.visit_id, row, user);
          antrean = linked ? 'tertaut' : autoVisitRecord_(row, user);
        } catch (err) {
          antrean = 'gagal';
        }
      }

      let waResult = null;
      if (body.sendWa && body.waMessage) {
        waResult = hasHak_(user, 'kirim_wa')
          ? sendWhatsApp_(row.no_wa, body.waMessage)
          : { ok: false, error: 'Akun Anda tidak punya hak mengirim WhatsApp.' };
        if (hasHak_(user, 'kirim_wa')) catatResume_(saved, waResult, user);
        if (waResult && waResult.ok) {
          if (mode === 'supabase') {
            supabaseRequest_(`medical_records?id=eq.${encodeURIComponent(saved.id)}`, 'PATCH', { wa_terkirim: true });
          } else {
            updateSheetFieldById_('RekamMedis', RECORD_HEADERS, saved.id, 'wa_terkirim', true);
          }
          saved.wa_terkirim = true;
        }
      }

      return jsonResponse_({ ok: true, data: saved, waResult: waResult, antrean: antrean });
    }

    if (action === 'update_patient') {
      const d = body.data || {};
      if (!body.id) return jsonResponse_({ ok: false, error: 'Parameter id wajib diisi.' });
      const nama = String(d.nama || '').trim();
      const noWa = normalizePhone_(d.no_wa);
      if (!nama || !noWa) {
        return jsonResponse_({ ok: false, error: 'Nama dan nomor WhatsApp wajib diisi.' });
      }
      // no_rm, id, created_at sengaja tidak ikut diubah
      const fields = Object.assign({
        nama: nama,
        no_wa: noWa,
        jenis_kelamin: d.jenis_kelamin || 'L',
        tgl_lahir: d.tgl_lahir || null,
        alamat: String(d.alamat || '').trim(),
        riwayat_alergi: String(d.riwayat_alergi || '').trim()
      }, patientIntakeFields_(d));
      // Rekam medis menyimpan salinan nama & WA: ikut diperbarui
      const recordFields = { nama_pasien: nama, no_wa: noWa };

      if (mode === 'supabase') {
        const enc = encodeURIComponent(body.id);
        const updated = supabaseRequest_(`patients?id=eq.${enc}`, 'PATCH', fields);
        if (!updated || !updated.length) return jsonResponse_({ ok: false, error: 'Data tidak ditemukan.' });
        const recs = supabaseRequest_(`medical_records?patient_id=eq.${enc}`, 'PATCH', recordFields) || [];
        return jsonResponse_({ ok: true, data: updated[0], recordsUpdated: recs.length });
      }

      if (!updateSheetRowById_('Pasien', PATIENT_HEADERS, body.id, fields)) {
        return jsonResponse_({ ok: false, error: 'Data tidak ditemukan.' });
      }
      const ownRecords = sheetToObjects_('RekamMedis', RECORD_HEADERS)
        .filter(r => String(r.patient_id) === String(body.id));
      ownRecords.forEach(r => updateSheetRowById_('RekamMedis', RECORD_HEADERS, r.id, recordFields));
      listBookingsRaw_().filter(b => String(b.patient_id) === String(body.id) && (b.nama_pasien !== nama || b.no_wa !== noWa))
        .forEach(b => updateSheetRowById_('Booking', BOOKING_HEADERS, b.id, recordFields));
      const patient = sheetToObjects_('Pasien', PATIENT_HEADERS).find(p => String(p.id) === String(body.id));
      return jsonResponse_({ ok: true, data: patient, recordsUpdated: ownRecords.length });
    }

    if (action === 'update_record') {
      const d = body.data || {};
      if (!body.id) return jsonResponse_({ ok: false, error: 'Parameter id wajib diisi.' });
      const canAwal = hasHak_(user, 'rm_awal');
      if (!canAwal && !isClinical_(user)) return noHakError_('rm_awal');
      if (canAwal && (!String(d.nama_pasien || '').trim() || !String(d.keluhan_utama || '').trim())) {
        return jsonResponse_({ ok: false, error: 'Nama pasien dan keluhan utama wajib diisi.' });
      }
      const programError = canAwal ? programError_(d) : '';
      if (programError) return jsonResponse_({ ok: false, error: programError });
      let tindakan = { fields: {} };
      if (hasHak_(user, 'rm_tindakan')) {
        const stored = findRecord_(body.id, mode);
        if (!stored) return jsonResponse_({ ok: false, error: 'Data tidak ditemukan.' });
        tindakan = checkTindakan_(d, stored);
        if (tindakan.error) return jsonResponse_({ ok: false, error: tindakan.error });
      }
      const fields = Object.assign(allowedRecordFields_(buildRecordFields_(d), user), tindakan.fields);
      if (mode === 'supabase') {
        const updated = supabaseRequest_(`medical_records?id=eq.${encodeURIComponent(body.id)}`, 'PATCH', fields);
        if (!updated || !updated.length) return jsonResponse_({ ok: false, error: 'Data tidak ditemukan.' });
        return jsonResponse_({ ok: true, data: updated[0] });
      }
      if (!updateSheetRowById_('RekamMedis', RECORD_HEADERS, body.id, fields)) {
        return jsonResponse_({ ok: false, error: 'Data tidak ditemukan.' });
      }
      // "Lengkapi RM" dari antrean: hanya untuk RM yang memang tertaut ke kunjungan itu
      if (body.visit_id && isClinical_(user)) {
        const visit = listVisitsRaw_().find(v => String(v.id) === String(body.visit_id));
        if (visit && String(visit.record_id) === String(body.id)) linkVisitRecord_(visit.id, Object.assign({}, fields, { id: body.id }), user);
      }
      return jsonResponse_({ ok: true, data: Object.assign({ id: body.id }, fields) });
    }

    if (action === 'notify_wa') {
      const wa = sendWhatsApp_(body.target, body.message);
      if (body.recordId && mode === 'sheets') catatResume_(findRecord_(body.recordId, mode), wa, user);
      if (wa.ok && body.recordId) {
        if (mode === 'supabase') {
          supabaseRequest_(`medical_records?id=eq.${encodeURIComponent(body.recordId)}`, 'PATCH', { wa_terkirim: true });
        } else {
          updateSheetFieldById_('RekamMedis', RECORD_HEADERS, body.recordId, 'wa_terkirim', true);
        }
      }
      return jsonResponse_(wa);
    }

    if (action === 'delete_record') {
      if (!body.id) return jsonResponse_({ ok: false, error: 'Parameter id wajib diisi.' });
      if (mode === 'supabase') {
        supabaseRequest_(`medical_records?id=eq.${encodeURIComponent(body.id)}`, 'DELETE');
      } else {
        deleteSheetRowById_('RekamMedis', RECORD_HEADERS, body.id);
      }
      return jsonResponse_({ ok: true, id: body.id });
    }

    return jsonResponse_({ ok: false, error: `Action POST tidak dikenali: ${action}` });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message });
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}