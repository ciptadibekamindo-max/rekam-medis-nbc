/**
 * Rekam Medis Rumah Sehat NBC (TCM & Thibun Nabawi)
 * Decoupled Frontend - bebas iframe & bebas CORS untuk GitHub Pages
 */

// Opsional: isi default deployment ID Anda di sini (TANPA menaruh token/secret!)
const DEFAULT_API_URL = 'https://script.google.com/macros/s/AKfycbxKs4zwX041sQPvjZsEUqfGqt9GT367BiazzQyQkW1BYhxQIwpOMx1lesF-9WPoEXg-/exec';

const STORAGE_KEYS = {
  apiUrl: 'nbc_rm_api_url',
  session: 'nbc_rm_session',
  user: 'nbc_rm_user',
  sidebar: 'nbc_rm_sidebar', // 'mini' bila sidebar diciutkan di perangkat ini
  legacyToken: 'nbc_rm_api_token' // token lama sebelum ada akun; dihapus saat aplikasi dibuka
};

const state = {
  user: null,
  terapis: [],
  users: [],
  editingUserId: null,
  importItems: [],
  patients: [],
  records: [],
  dashboard: null,
  editingRecordId: null,
  editingRecordPatient: null,
  editingPatientId: null,
  visits: [],
  visitSeq: 0,
  visitDate: '',            // tanggal riwayat antrean yang dibuka ('' = hari ini)
  visitHistory: [],
  visitHistorySeq: 0,
  jadwalDate: '',           // tanggal di menu Jadwal ('' = hari ini)
  jadwal: null,             // jawaban list_bookings untuk tanggal itu
  jadwalSeq: 0,
  jadwalBusy: false,
  jadwalView: 'booking',    // bagian menu Jadwal yang terbuka: 'booking' | 'kerja'
  kerjaDate: '',            // tanggal dalam minggu jadwal kerja yang dibuka ('' = minggu ini)
  kerja: null,              // jawaban list_jadwal_kerja
  kerjaSeq: 0,
  kerjaForm: null,          // { id, tanggal } staf yang dibuka di formulir jadwal kerja
  bookingForm: null,        // { mode: 'baru'|'pindah'|'ubah', booking, patient }
  bookingDay: null,         // jadwal tanggal yang dipilih di formulir booking
  bookingSeq: 0,
  bookingPatients: [],
  bookingAfterPatient: null, // isian booking yang menunggu pasien baru disimpan
  belumSelesai: [],         // kunjungan hari sebelumnya yang belum Selesai
  sterilBelum: [],          // kunjungan (semua tanggal) yang sterilisasinya belum lengkap
  sterilVisit: null,        // salinan kunjungan yang dibuka di formulir sterilisasi
  visitBusy: false,
  pendingVisitMove: null,
  oldLayanan: '',           // layanan RM lama yang belum punya terapis per tindakan
  levels: [],               // level akun beserta haknya (Administrator)
  accessLevelId: 'admin',   // level yang dipilih di Pengaturan > Hak Akses
  accessDraft: null,        // centang yang belum disimpan
  pengaturanBagian: 'pengguna', // bagian menu Pengaturan yang terbuka
  laporan: null,            // jawaban action laporan
  laporanPeriode: 'bulan',  // tombol periode yang dipilih; '' = tanggal bebas
  laporanBagian: 'ringkasan', // bagian yang tampil, atau 'semua'
  laporanPasien: null,      // filter pasien { id, nama, no_rm }
  laporanTerapis: [],       // pilihan filter terapis dari server
  laporanHasil: [],         // hasil pencarian pasien
  laporanSeq: 0,
  laporanBusy: false,
  crm: null,                // jawaban action crm
  crmBagian: 'perlu',       // 'perlu' | 'riwayat' | 'template' | 'otomatis'
  pesanOtomatis: null,      // jawaban action pesan_otomatis
  crmSeq: 0,
  riwayatPesan: null,       // { jumlah, data }
  templatePesan: [],
  pesan: null,              // { ref, data } pesan yang sedang dibuka
  pesanSeq: 0,
  upah: null,               // jawaban action upah
  upahSeq: 0,
  upahForm: null,           // terapis yang sedang dibayar
  recordVisit: null,        // kunjungan antrean yang sedang dibuatkan RM
  visitAfterPatient: false, // pasien baru dari "Pasien Datang" langsung masuk antrean
  arrivePatients: [],
  pasienSiap: false,        // daftar pasien lengkap sudah dimuat
  pasienVersi: '',          // versi daftar terakhir dari server
  pasienSesi: 0,            // naik saat keluar: jawaban lama diabaikan
  recordPatientResults: [], // hasil pencarian pasien di form RM
  recordPatientActive: -1,  // baris hasil yang disorot (tombol panah)
  sessionDates: [],          // jadwal sesi pengobatan di form RM ('yyyy-MM-dd')
  programAutofilled: false,  // jadwal di form berasal dari RM sebelumnya
  programSeq: 0
};

// ---------------- Utilitas Umum ----------------
function $(id) {
  return document.getElementById(id);
}

function getConfig() {
  return {
    apiUrl: (localStorage.getItem(STORAGE_KEYS.apiUrl) || DEFAULT_API_URL).trim(),
    token: (localStorage.getItem(STORAGE_KEYS.session) || '').trim()
  };
}

// ---------------- Sesi Pengguna ----------------
function loadStoredUser() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEYS.user) || 'null');
  } catch {
    return null;
  }
}

function saveSession(token, user) {
  localStorage.setItem(STORAGE_KEYS.session, token);
  localStorage.setItem(STORAGE_KEYS.user, JSON.stringify(user));
  state.user = user;
}

function clearSession() {
  localStorage.removeItem(STORAGE_KEYS.session);
  localStorage.removeItem(STORAGE_KEYS.user);
  state.user = null;
}

// ---------------- Level akun & hak akses ----------------
// Hanya mengatur tampilan; penjagaan sebenarnya ada di server (backend/Code.gs).
const ROLE_LABEL = { administrator: 'Administrator', admin: 'Admin', terapis: 'Terapis' };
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
// Pembagian di Pengaturan > Hak Akses
const HAK_GRUP = [
  ['Dashboard', ['lihat_antrean', 'antrean', 'selesai', 'mundur_antrean', 'hapus_antrean', 'steril', 'steril_lain']],
  ['Pasien', ['lihat_pasien', 'pasien', 'import_pasien', 'hapus_pasien']],
  ['Rekam medis', ['lihat_rm', 'rm_awal', 'rm_tcm', 'rm_tindakan', 'kirim_wa', 'hapus_rm']],
  ['Jadwal', ['lihat_booking', 'booking', 'lihat_kerja', 'atur_kerja', 'atur_klinik']],
  ['Laporan', ['lihat_laporan', 'unduh_laporan']],
  ['Upah terapis', ['upah', 'atur_tarif']],
  ['CRM', ['lihat_crm', 'atur_pesan']]
];
const KELOMPOK_LABEL = { admin: 'Kelompok Admin', terapis: 'Kelompok Terapis', '': 'Tidak dijadwalkan' };

// Centang / lepas satu hak berikut hak yang terkait dengannya
function toggleHak(list, hak, on) {
  if (on) return [...new Set([...list, hak, ...(HAK_SYARAT[hak] || [])])];
  return list.filter(h => h !== hak && !(HAK_SYARAT[h] || []).includes(hak));
}

// Profil dari server versi lama belum punya "hak"; saat itu 'admin' berarti akses penuh
function isAdministrator(u = state.user) {
  return !!u && (u.role === 'administrator' || (u.role === 'admin' && !Array.isArray(u.hak)));
}

function levelName(u) {
  return isAdministrator(u) ? ROLE_LABEL.administrator : (u.level_nama || ROLE_LABEL[u.role] || 'Terapis');
}

function hakList(u) {
  if (!u) return [];
  if (isAdministrator(u)) return Object.keys(HAK);
  return Array.isArray(u.hak) ? u.hak : (HAK_BAWAAN[u.role] || []);
}

function can(hak) {
  return hakList(state.user).includes(hak);
}

// Menu yang boleh dibuka akun ini. Pengaturan (Pengguna, Hak Akses, Koneksi) khusus Administrator.
const TAB_HAK = { dashboard: ['lihat_antrean'], input: ['rm_awal'], jadwal: ['lihat_booking', 'lihat_kerja'], riwayat: ['lihat_rm'], pasien: ['lihat_pasien'], laporan: ['lihat_laporan'], upah: ['upah'], crm: ['lihat_crm'] };

function tabAllowed(tab) {
  if (tab === 'pengaturan') return isAdministrator();
  if (tab === 'input' && state.editingRecordId && canClinical()) return true;
  return (TAB_HAK[tab] || []).some(can);
}

// Menu pertama yang boleh dibuka; 'kosong' bila tidak ada sama sekali
function firstTab() {
  return ['dashboard', 'jadwal', 'pasien', 'riwayat', 'input', 'laporan', 'upah', 'crm'].find(tabAllowed) || 'kosong';
}

function canClinical() {
  return can('rm_tcm') || can('rm_tindakan');
}

function showLogin(message = '') {
  const err = $('login-error');
  err.textContent = message;
  err.classList.toggle('hidden', !message);
  $('btn-login-settings').classList.add('hidden');
  $('login-screen').classList.remove('hidden');
  $('login-screen').classList.add('flex');
  setTimeout(() => $('login-username').focus(), 50);
}

function hideLogin() {
  $('login-screen').classList.add('hidden');
  $('login-screen').classList.remove('flex');
}

// Tampilkan nama pengguna dan sembunyikan menu/tombol yang tidak boleh dipakai akun ini
function applyRole() {
  const u = state.user;
  const badgeText = u ? `${u.nama} • ${levelName(u)}` : '';
  document.querySelectorAll('.user-badge').forEach(el => { el.textContent = badgeText; });
  document.querySelectorAll('.admin-only').forEach(el => el.classList.toggle('hidden', !isAdministrator()));
  document.querySelectorAll('.non-admin-only').forEach(el => el.classList.toggle('hidden', isAdministrator()));
  if (u && !isAdministrator()) closeModal('modal-settings');
  document.querySelectorAll('[data-hak]').forEach(el => el.classList.toggle('hidden', !el.dataset.hak.split('|').some(can)));
  applyRecordAccess();
  if (state.jadwalView === 'booking' ? !can('lihat_booking') : !can('lihat_kerja')) {
    state.jadwalView = can('lihat_booking') ? 'booking' : 'kerja';
  }
  renderKerja();
  // Sedang di menu yang tidak boleh lagi dibuka (mis. setelah ganti akun) → menu pertama yang boleh
  if (u && !tabAllowed(currentTab())) switchTab(firstTab());
}

// Bagian form RM yang tidak boleh diisi akun ini tetap terlihat tapi terkunci
function applyRecordAccess() {
  document.querySelectorAll('[data-rm-section]').forEach(box => {
    const locked = !can(box.dataset.rmSection);
    box.disabled = locked;
    const note = box.querySelector('.rm-lock-note');
    if (note) note.classList.toggle('hidden', !locked);
  });
  // Resume belum lengkap bila TCM & Tindakan belum diisi: kirim WA lewat Riwayat setelah lengkap
  const waAllowed = !state.editingRecordId && can('kirim_wa') && canClinical();
  $('rec-send-wa-label').classList.toggle('hidden', !waAllowed);
  if (!waAllowed) $('rec-send-wa').checked = false;
}

// Dipanggil saat server membalas code AUTH (sesi habis / akun dinonaktifkan)
// Hapus semua data pasien/RM dari memori & layar saat keluar atau sesi berakhir,
// agar tidak terlihat atau ikut tercetak oleh pengguna berikutnya di perangkat yang sama.
function wipeUserData() {
  jawabTanya(false);
  ['modal-settings', 'modal-patient', 'modal-user', 'modal-import', 'print-area', 'modal-visit-arrive', 'modal-visit-terapis', 'modal-steril', 'modal-steril-list', 'modal-visit-late',
    'modal-booking', 'modal-jadwal', 'modal-kerja-hari', 'modal-kerja-pola', 'modal-level', 'modal-upah', 'modal-tarif', 'modal-pesan'].forEach(closeModal);
  resetImportModal();
  $('print-content').innerHTML = '';
  lupakanPasien();
  state.records = [];
  state.users = [];
  state.levels = [];
  state.accessLevelId = 'admin';
  state.accessDraft = null;
  state.pengaturanBagian = 'pengguna';
  state.terapis = [];
  state.dashboard = null;
  state.editingPatientId = null;
  state.editingUserId = null;
  state.visits = [];
  state.visitSeq += 1; // jawaban antrean yang masih di jalan diabaikan
  state.visitAfterPatient = false;
  state.pendingVisitMove = null;
  state.arrivePatients = [];
  state.jadwalDate = '';
  state.jadwal = null;
  state.jadwalSeq += 1;
  state.bookingForm = null;
  state.bookingDay = null;
  state.bookingSeq += 1;
  state.bookingPatients = [];
  state.bookingAfterPatient = null;
  $('booking-results').innerHTML = '';
  state.jadwalView = 'booking';
  state.kerjaDate = '';
  state.kerja = null;
  state.kerjaSeq += 1;
  state.kerjaForm = null;
  renderJadwal();
  renderKerja();
  state.belumSelesai = [];
  renderBelumSelesai();
  state.sterilBelum = [];
  state.sterilVisit = null;
  $('steril-forms').innerHTML = '';
  $('steril-list').innerHTML = '';
  renderSterilBanner();
  showVisitsToday();
  resetRecordForm(); // isian milik pengguna sebelumnya tidak terbawa ke akun berikutnya
  renderDashboard();
  renderPatients();
  renderRecords();
  renderUsers();
  renderAccess();
  resetLaporan();
  state.upah = null;
  state.upahSeq += 1;
  state.upahForm = null;
  $('tarif-isi').innerHTML = '';
  renderUpah();
  resetCrm();
  $('search-records').value = '';
  $('search-patients').value = '';
  switchTab('dashboard');
}

function handleAuthExpired(message) {
  clearSession();
  wipeUserData();
  applyRole();
  showLogin(message || 'Sesi berakhir. Silakan masuk kembali.');
}

function isConfigured() {
  const { apiUrl, token } = getConfig();
  return Boolean(apiUrl && !apiUrl.includes('GANTI_DEPLOYMENT_ID') && token);
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizePhone(phone) {
  let clean = String(phone || '').replace(/\D/g, '');
  if (!clean) return '';
  if (clean.startsWith('0')) clean = '62' + clean.slice(1);
  if (clean.startsWith('8')) clean = '62' + clean;
  return clean;
}

// Cocokkan pasien dengan nama, nomor RM, atau WA ("0812…" = "62812…")
function patientMatches(p, q) {
  const keyword = String(q || '').trim().toLowerCase();
  if (!keyword) return true;
  if ([p.nama, p.no_rm, p.no_wa].some(v => String(v ?? '').toLowerCase().includes(keyword))) return true;
  return /^[\d\s+().-]+$/.test(keyword) && keyword.replace(/\D/g, '').length >= 3 &&
    String(p.no_wa ?? '').includes(normalizePhone(keyword));
}

// Isi menu Pasien: tanpa pencarian hanya pasien terbaru (daftar sudah urut terbaru di atas)
const RECENT_PATIENTS_MAX = 10;
const PATIENT_CARDS_MAX = 50; // kartu terbanyak saat mencari, supaya layar tetap ringan

function visiblePatients(patients, q) {
  return String(q || '').trim()
    ? patients.filter(p => patientMatches(p, q))
    : patients.slice(0, RECENT_PATIENTS_MAX);
}

function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Nilai untuk <input type="date">: 'yyyy-MM-dd' menurut zona waktu perangkat.
// Sheets mengirim tanggal sebagai ISO UTC (mis. 23 Des WIB → '2026-12-22T17:00:00.000Z').
function toInputDate(value) {
  if (!value) return '';
  const s = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// ---------------- Cek Darah ----------------
// Status nilai cek darah: '' (kosong/bukan angka) | 'rendah' | 'normal' | 'batas' | 'tinggi'.
// opts.jenis (gula): 'sewaktu' (default) | 'puasa' | '2jpp'; opts.jk: 'L' | 'P' | ''.
// Batas mengikuti docs/superpowers/specs/2026-12-23-cek-darah-design.md
function labStatus(kind, value, opts = {}) {
  const s = String(value ?? '').trim().replace(',', '.');
  if (!s) return '';
  const v = Number(s);
  if (!Number.isFinite(v)) return '';
  const jk = opts.jk;
  if (kind === 'gula') {
    if (v < 70) return 'rendah';
    if (opts.jenis === 'puasa') return v >= 126 ? 'tinggi' : v >= 100 ? 'batas' : 'normal';
    if (opts.jenis === '2jpp') return v >= 200 ? 'tinggi' : v >= 140 ? 'batas' : 'normal';
    return v >= 200 ? 'tinggi' : 'normal';
  }
  if (kind === 'asam_urat') {
    // jk tidak diketahui → batas laki-laki (paling longgar)
    return v > (jk === 'P' ? 6 : 7) ? 'tinggi' : 'normal';
  }
  if (kind === 'kolesterol') {
    return v >= 240 ? 'tinggi' : v >= 200 ? 'batas' : 'normal';
  }
  if (kind === 'hemoglobin') {
    // jk tidak diketahui → batas bawah perempuan, batas atas laki-laki (paling longgar)
    const low = jk === 'L' ? 13 : 12;
    const high = jk === 'P' ? 15 : 17;
    return v < low ? 'rendah' : v > high ? 'tinggi' : 'normal';
  }
  return '';
}

const LAB_FIELDS = [
  { key: 'lab_gula_darah', kind: 'gula', label: 'Gula darah', unit: 'mg/dL', input: 'rec-gula' },
  { key: 'lab_asam_urat', kind: 'asam_urat', label: 'Asam urat', unit: 'mg/dL', input: 'rec-asam-urat' },
  { key: 'lab_kolesterol', kind: 'kolesterol', label: 'Kolesterol', unit: 'mg/dL', input: 'rec-kolesterol' },
  { key: 'lab_hemoglobin', kind: 'hemoglobin', label: 'Hb', unit: 'g/dL', input: 'rec-hb' }
];
const GULA_JENIS_LABEL = { sewaktu: 'sewaktu', puasa: 'puasa', '2jpp': '2 jam PP' };
const LAB_STATUS_LABEL = { rendah: 'Rendah', normal: 'Normal', batas: 'Batas', tinggi: 'Tinggi' };

function labLabel(field, rec) {
  if (field.kind !== 'gula') return field.label;
  const jenis = GULA_JENIS_LABEL[rec.lab_gula_jenis];
  return jenis ? `${field.label} ${jenis}` : field.label;
}

// Ringkasan teks cek darah, mis. "Gula darah puasa 130 mg/dL (Tinggi); Hb 11.5 g/dL (Rendah)".
// '' bila tidak ada nilai. Teks mentah: wajib escapeHtml() bila dimasukkan ke HTML.
function formatLabSummary(rec, jk) {
  return LAB_FIELDS.map(f => {
    const raw = String(rec[f.key] ?? '').trim();
    if (!raw) return '';
    const st = labStatus(f.kind, raw, { jenis: rec.lab_gula_jenis, jk });
    return `${labLabel(f, rec)} ${raw} ${f.unit}${st ? ` (${LAB_STATUS_LABEL[st]})` : ''}`;
  }).filter(Boolean).join('; ');
}

// ---------------- Import Pasien (fungsi murni) ----------------
// Judul kolom dinormalkan: huruf kecil tanpa spasi/tanda baca ("No. RM" → "norm")
const IMPORT_HEADER_ALIASES = {
  no_rm: ['norm', 'nomorrm', 'rm', 'norekammedis', 'nomorrekammedis', 'nomedrec', 'nomr'],
  nama: ['nama', 'namapasien', 'namalengkap'],
  no_wa: ['nowa', 'wa', 'nomorwa', 'nowhatsapp', 'nomorwhatsapp', 'whatsapp', 'nohp', 'hp', 'nomorhp',
    'notelp', 'notelepon', 'telp', 'telepon', 'nomortelepon', 'kontak'],
  jenis_kelamin: ['jeniskelamin', 'jk', 'lp', 'kelamin', 'gender'],
  tgl_lahir: ['tanggallahir', 'tgllahir', 'lahir'],
  alamat: ['alamat', 'domisili'],
  riwayat_alergi: ['riwayatalergi', 'alergi', 'riwayatalergikontraindikasi', 'kontraindikasi']
};

function normHeader(v) {
  return String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Mengembalikan { field: indeksKolom } untuk kolom yang dikenali
function mapImportHeaders(row) {
  const map = {};
  (row || []).forEach((cell, i) => {
    const h = normHeader(cell);
    Object.entries(IMPORT_HEADER_ALIASES).forEach(([field, aliases]) => {
      if (map[field] === undefined && aliases.includes(h)) map[field] = i;
    });
  });
  return map;
}

const isDateValue = (v) => Object.prototype.toString.call(v) === '[object Date]' && !Number.isNaN(v.getTime());
const pad2 = (n) => String(n).padStart(2, '0');

// Tanggal valid → 'yyyy-mm-dd'; selain itu ''
function toIsoDate(y, m, d) {
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return '';
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

function normalizeImportDate(v) {
  if (isDateValue(v)) return toIsoDate(v.getFullYear(), v.getMonth() + 1, v.getDate());
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return toIsoDate(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/); // format Indonesia: hari/bulan/tahun
  if (m) return toIsoDate(+m[3], +m[2], +m[1]);
  return '';
}

function normalizeImportJk(v) {
  const s = String(v ?? '').trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (['L', 'LK', 'LAKILAKI', 'LAKI', 'PRIA'].includes(s)) return 'L';
  if (['P', 'PR', 'PEREMPUAN', 'WANITA'].includes(s)) return 'P';
  return '';
}

function normalizeImportRm(v) {
  if (typeof v === 'number' && Number.isFinite(v)) v = String(Math.trunc(v));
  const s = String(v ?? '').trim();
  return /^\d{1,6}$/.test(s) ? s.padStart(6, '0') : s;
}

function normalizeImportRow(cells, map) {
  const get = (field) => (map[field] === undefined ? '' : cells[map[field]]);
  const text = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
  const wa = get('no_wa');
  return {
    no_rm: normalizeImportRm(get('no_rm')),
    nama: text(get('nama')),
    no_wa: typeof wa === 'number' ? String(Math.trunc(wa)) : text(wa),
    jenis_kelamin: normalizeImportJk(get('jenis_kelamin')),
    tgl_lahir: normalizeImportDate(get('tgl_lahir')),
    alamat: text(get('alamat')),
    riwayat_alergi: text(get('riwayat_alergi'))
  };
}

// aoa = isi sheet sebagai array baris. Judul kolom dicari di 10 baris pertama.
// Hasil: { items: [{ line (nomor baris Excel), data }] } atau { error }
function parseImportSheet(aoa) {
  const rows = aoa || [];
  let headerIdx = -1;
  let map = {};
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const m = mapImportHeaders(rows[i]);
    if (m.nama !== undefined) { headerIdx = i; map = m; break; }
  }
  if (headerIdx < 0) return { error: 'Kolom "Nama" tidak ditemukan. Gunakan template atau beri judul kolom "Nama".' };
  const items = [];
  rows.slice(headerIdx + 1).forEach((cells, k) => {
    const filled = (cells || []).some(c => String(c ?? '').trim() !== '');
    if (filled) items.push({ line: headerIdx + 2 + k, data: normalizeImportRow(cells || [], map) });
  });
  if (!items.length) return { error: 'Tidak ada baris data pasien di file.' };
  return { items };
}

// Baris ber-No RM dikirim lebih dulu agar nomor baru tidak bentrok dengan nomor lama
function buildImportBatches(items, size = 200) {
  const ordered = items.filter(x => x.data.no_rm).concat(items.filter(x => !x.data.no_rm));
  const batches = [];
  for (let i = 0; i < ordered.length; i += size) batches.push(ordered.slice(i, i + size));
  return batches;
}

// ---------------- Antrean Kunjungan (fungsi murni) ----------------
// `var` agar terlihat oleh uji (vm); urutan sama dengan VISIT_STEPS di Code.gs
var VISIT_STEPS = ['registrasi', 'konsultasi', 'terapi', 'selesai'];
var VISIT_LABEL = { registrasi: 'Registrasi', konsultasi: 'Konsultasi', terapi: 'Tindakan Terapi', selesai: 'Selesai' };
const VISIT_POLL_MS = 30000;

function visitNeighbors(status) {
  const i = VISIT_STEPS.indexOf(status);
  if (i < 0) return { prev: null, next: null };
  return { prev: VISIT_STEPS[i - 1] || null, next: VISIT_STEPS[i + 1] || null };
}

// Pasien di Registrasi baru boleh ke Konsultasi setelah data awal RM diisi (server ikut menolak)
function needsDataAwal(v) {
  return v.status === 'registrasi' && !v.record_id;
}

// RM lengkap = jenis tindakan sudah diisi; syarat pindah ke Tindakan Terapi (server ikut menolak)
function rmLengkap(v) {
  return !!v.record_id && (v.tindakan || []).length > 0;
}

function groupVisits(visits) {
  const groups = {};
  VISIT_STEPS.forEach(s => { groups[s] = []; });
  (visits || []).forEach(v => {
    groups[VISIT_STEPS.indexOf(v.status) >= 0 ? v.status : 'registrasi'].push(v);
  });
  return groups;
}

function formatTimeId(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Jakarta' });
}

// Baris petugas per tahap untuk riwayat antrean. Hanya tahap yang sudah dilalui;
// kunjungan sebelum fitur ini ada tidak menyimpan petugas registrasi & selesai.
function visitTimeline(v) {
  const unknown = 'tidak tercatat';
  const lines = [{ jam: formatTimeId(v.jam_registrasi || v.created_at), tahap: 'Registrasi', oleh: v.oleh_registrasi || unknown }];
  if (v.jam_konsultasi) lines.push({ jam: formatTimeId(v.jam_konsultasi), tahap: 'Konsultasi', oleh: v.terapis || 'belum ditentukan' });
  if (v.jam_terapi) {
    const tindakan = (v.tindakan || []).map(t => (t.terapis ? `${t.jenis} (${t.terapis})` : t.jenis)).join(', ');
    lines.push({ jam: formatTimeId(v.jam_terapi), tahap: 'Tindakan', oleh: tindakan || 'belum diisi' });
  }
  if (v.status === 'selesai') lines.push({ jam: formatTimeId(v.jam_selesai), tahap: 'Selesai', oleh: v.oleh_selesai || unknown });
  const s = sterilInfo(v);
  s.items.filter(x => x.note).forEach(x => lines.push({
    jam: formatTimeId(x.note.jam), tahap: 'Sterilisasi', oleh: `${x.jenis}: ${sterilSummary(x.note)} (${sterilBy(x.note, v)})`
  }));
  if (s.wajib) s.belum.forEach(jenis => lines.push({ jam: '', tahap: 'Sterilisasi', oleh: `${jenis}: belum diisi` }));
  return lines;
}

// ---------------- Sterilisasi (fungsi murni) ----------------
// Pilihan harus sama dengan Code.gs
var STERIL_ALAT = ['Alat disterilkan, jarum sekali pakai & dibuang', 'Jarum sekali pakai & dibuang', 'Tidak memakai alat'];
var STERIL_PAKAIAN = ['Diganti bersih', 'Tidak dipakai'];
var STERIL_TEMPAT = 'Sudah dibersihkan';

// Tindakan kunjungan beserta catatan sterilisasinya. Catatan untuk tindakan yang
// kemudian dihapus dari RM tetap ditampilkan.
function sterilInfo(v) {
  const notes = v.steril || [];
  const items = (v.tindakan || []).map(t => ({ jenis: t.jenis, terapis: t.terapis, note: notes.find(n => n.tindakan === t.jenis) || null }));
  const belum = items.filter(x => !x.note).map(x => x.jenis);
  notes.filter(n => !items.some(x => x.jenis === n.tindakan)).forEach(n => items.push({ jenis: n.tindakan, terapis: n.terapis, note: n }));
  return { items, belum, wajib: v.status === 'selesai' && v.wajib_steril === 'ya' };
}

function sterilSummary(n) {
  const alat = String(n.alat || '').toLowerCase();
  return [
    n.alat === 'Tidak memakai alat' ? 'tanpa alat' : (STERIL_ALAT.includes(n.alat) ? alat : `alat ${alat}`), // nama lama tanpa kata "alat"
    n.pakaian === 'Tidak dipakai' ? 'tanpa kain' : `kain ${String(n.pakaian || '').toLowerCase()}`,
    'tempat dibersihkan',
    n.catatan ? `catatan: ${n.catatan}` : ''
  ].filter(Boolean).join(', ');
}

// Nama petugas; tanggal ditambahkan bila diisi bukan pada hari kunjungan
function sterilBy(n, v) {
  const d = new Date(n.jam);
  const day = Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  return `${n.petugas}${day && v.tanggal && day !== v.tanggal ? `, ${formatDateId(day)}` : ''}`;
}

function sterilPendingCount(visits) {
  return (visits || []).reduce((sum, v) => sum + sterilInfo(v).belum.length, 0);
}

// Antrean disegarkan otomatis hanya bila ada yang melihatnya dan tidak ada aksi berjalan
function shouldPollVisits({ loggedIn, visible, tab, busy }) {
  return !!(loggedIn && visible && tab === 'dashboard' && !busy);
}

function formatDateId(value) {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

// ---------------- Booking (fungsi murni) ----------------
var BOOKING_MENUNGGU = ['Terjadwal', 'Terkonfirmasi'];
var BOOKING_MENGISI = ['Terjadwal', 'Terkonfirmasi', 'Datang'];

function jamText(jam) {
  return String(jam || '').replace(':', '.');
}

function jamMinutes(jam) {
  const [h, m] = String(jam || '').split(':').map(Number);
  return h * 60 + m;
}

// Keterisian satu jam. `day` = jawaban list_bookings; `ignoreId` = booking yang sedang dipindah/diubah
function slotInfo(day, jam, ignoreId = '') {
  const isi = day.bookings.filter(b => b.jam === jam && BOOKING_MENGISI.includes(b.status) && String(b.id) !== String(ignoreId));
  return {
    isi,
    sisa: Math.max(0, day.ruangan - isi.length),
    sibuk: isi.map(b => b.terapis).filter(Boolean),
    lewat: day.tanggal < day.hariIni || (day.tanggal === day.hariIni && jamMinutes(jam) + 60 <= jamMinutes(day.jamSekarang))
  };
}

// ---- Jadwal kerja staf (fungsi murni). SHIFT_KERJA harus sama dengan Code.gs. ----
var SHIFT_KERJA = { s1: ['09:00', '17:00'], s2: ['11:00', '19:00'], s3: ['13:00', '21:00'] };
var KERJA_LABEL = { s1: 'Shift 1', s2: 'Shift 2', s3: 'Shift 3', masuk: 'Masuk', libur: 'Libur', izin: 'Izin', sakit: 'Sakit', tutup: 'Tutup', '': 'Belum diisi' };

function jamRange(r) {
  return r ? `${jamText(r[0])}–${jamText(r[1])}` : '';
}

// Alasan terapis tidak bisa menerima pasien pada jam itu, atau ''. Tanpa `jam`: hanya libur/izin/sakit.
function terapisOffReason(day, nama, jam = '') {
  const k = (day.terapisKerja || {})[nama];
  if (day.terapisLibur.includes(nama)) return ((k && KERJA_LABEL[k.kode]) || 'Libur').toLowerCase();
  if (!k || !k.jam || !jam) return '';
  return jamMinutes(jam) >= jamMinutes(k.jam[0]) && jamMinutes(jam) + 60 <= jamMinutes(k.jam[1]) ? '' : `bekerja ${jamRange(k.jam)}`;
}

// Pilihan shift dengan bawaan terapis di urutan pertama
function shiftOptions(hari, role) {
  const utama = role === 'terapis' ? hari.bawaan : [];
  return [...utama, ...hari.pilihan.filter(s => !utama.includes(s))]
    .map(s => ({ kode: s, label: `${KERJA_LABEL[s]} (${jamRange(SHIFT_KERJA[s] || hari.buka)})` }));
}

// Jam yang ditampilkan: jam buka + jam booking yang kini di luar jam buka (mis. jam buka diubah)
function jadwalSlots(day) {
  const extra = day.bookings.filter(b => BOOKING_MENGISI.includes(b.status)).map(b => b.jam);
  return [...new Set([...day.slots, ...extra])].sort();
}

// ---------------- Kategori Pasien & Jadwal Sesi ----------------
const KATEGORI_LABEL = { perawatan: 'Perawatan', pengobatan: 'Pengobatan' };

function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function weekday(iso) {
  return new Date(`${iso}T00:00:00Z`).getUTCDay(); // 0 = Minggu
}

// Tanggal sesi mulai `startISO` yang jatuh pada `days` (0 = Minggu … 6 = Sabtu)
function generateSessions(startISO, count, days) {
  const dates = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startISO || '') || !days.length) return dates;
  for (let iso = startISO; dates.length < count; iso = addDays(iso, 1)) {
    if (days.includes(weekday(iso))) dates.push(iso);
  }
  return dates;
}

// Ubah jumlah sesi tanpa mengubah tanggal yang sudah ada
function resizeSessions(dates, count, days) {
  if (!dates.length || count <= dates.length) return dates.slice(0, count);
  return dates.concat(generateSessions(addDays(dates[dates.length - 1], 1), count - dates.length, days));
}

// Ganti satu tanggal lalu urutkan; null bila kosong atau sama dengan sesi lain
function replaceSession(dates, index, value) {
  if (!value || dates.some((d, i) => d === value && i !== index)) return null;
  return dates.map((d, i) => (i === index ? value : d)).sort();
}

function parseSessions(value) {
  return String(value || '').match(/\d{4}-\d{2}-\d{2}/g) || [];
}

function formatSessionDate(iso) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('id-ID', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
  });
}

// "Perawatan" / "Pengobatan (10 sesi)"; '' untuk RM lama tanpa kategori
function kategoriSummary(rec) {
  const label = KATEGORI_LABEL[rec.kategori_pasien] || '';
  const n = parseSessions(rec.jadwal_sesi).length;
  return label && n ? `${label} (${n} sesi)` : label;
}

// RM Pengobatan terbaru yang sesi terakhirnya belum lewat, atau null
function findActiveProgram(records, today) {
  return records
    .filter(r => r.kategori_pasien === 'pengobatan' && (parseSessions(r.jadwal_sesi).pop() || '') >= today)
    .sort((a, b) => toInputDate(b.tanggal_kunjungan).localeCompare(toInputDate(a.tanggal_kunjungan)) ||
      String(b.created_at || '').localeCompare(String(a.created_at || '')))[0] || null;
}

let toastTimer = null;
function showToast(msg, type = 'success') {
  const el = $('toast');
  clearTimeout(toastTimer);
  el.classList.add('hidden');
  void el.offsetWidth; // ulangi animasi bila pesan sebelumnya masih tampil
  el.textContent = msg;
  el.className = 'toast fixed top-16 right-4 left-4 sm:left-auto z-50 sm:max-w-sm rounded-xl px-4 py-3 text-xs sm:text-sm font-semibold shadow-lg text-white no-print ' + (
    type === 'error' ? 'toast-seru bg-nbc-red' :
    type === 'warning' ? 'toast-seru bg-amber-600' : 'bg-nbc-green'
  );
  // Pesan galat/peringatan (mis. alasan WA gagal) ditampilkan lebih lama agar sempat dibaca
  toastTimer = setTimeout(() => {
    el.classList.add('keluar');
    toastTimer = setTimeout(() => el.classList.add('hidden'), ANIMASI_KELUAR_MS);
  }, type === 'success' ? 3800 : 8000);
}

// ---- Jendela pertanyaan (pengganti confirm/prompt bawaan browser) ----
const ANIMASI_KELUAR_MS = 140; // sama dengan animasi .keluar di index.html
const TANYA_JENIS = {
  tanya: { tanda: '?', ikon: 'bg-green-50 text-nbc-green', ya: 'bg-nbc-green hover:bg-nbc-dark' },
  peringatan: { tanda: '!', ikon: 'bg-yellow-50 text-amber-800', ya: 'bg-nbc-green hover:bg-nbc-dark' },
  bahaya: { tanda: '!', ikon: 'bg-red-50 text-nbc-red', ya: 'bg-nbc-red hover:bg-red-700' }
};
let tanyaAktif = null;

// WAJIB dipanggil dengan `await`. Mengembalikan true/false; dengan `input` mengembalikan teksnya,
// atau null bila dibatalkan. input = { label, angka?, maks?, periksa(nilai) => pesan galat atau '' }.
function tanyaUser({ judul, isi = '', ya = 'Ya', tidak = 'Batal', jenis = 'tanya', input = null }) {
  if (tanyaAktif) return Promise.resolve(input ? null : false);
  const gaya = TANYA_JENIS[jenis];
  $('tanya-ikon').textContent = gaya.tanda;
  $('tanya-ikon').className = `tanya-ikon h-12 w-12 mx-auto rounded-full flex items-center justify-center text-2xl font-bold ${gaya.ikon}`;
  $('tanya-judul').textContent = judul;
  $('tanya-isi').textContent = isi;
  $('tanya-isi').classList.toggle('hidden', !isi);
  $('tanya-ya').textContent = ya;
  $('tanya-ya').className = `flex-1 px-4 py-2.5 rounded-lg text-white text-sm font-bold transition ${gaya.ya}`;
  $('tanya-tidak').textContent = tidak;
  $('tanya-input-wrap').classList.toggle('hidden', !input);
  $('tanya-galat').textContent = '';
  if (input) {
    $('tanya-label').textContent = input.label;
    $('tanya-input').value = '';
    $('tanya-input').inputMode = input.angka ? 'numeric' : 'text';
    $('tanya-input').maxLength = input.maks || 200;
  }
  const d = $('dialog-tanya');
  d.classList.remove('keluar');
  return new Promise(resolve => {
    tanyaAktif = { resolve, input, menutup: false };
    if (d.showModal) d.showModal();
    else d.setAttribute('open', ''); // browser lama
    // Pertanyaan berisiko: Enter tidak langsung menyetujui
    $(input ? 'tanya-input' : jenis === 'tanya' ? 'tanya-ya' : 'tanya-tidak').focus();
  });
}

function jawabTanya(setuju) {
  const t = tanyaAktif;
  if (!t || t.menutup) return;
  const nilai = $('tanya-input').value.trim();
  const galat = setuju && t.input ? t.input.periksa(nilai) : '';
  if (galat) {
    $('tanya-galat').textContent = galat;
    $('tanya-input').focus();
    return;
  }
  t.menutup = true;
  $('dialog-tanya').classList.add('keluar');
  setTimeout(() => selesaiTanya(t.input ? (setuju ? nilai : null) : setuju), ANIMASI_KELUAR_MS);
}

function selesaiTanya(hasil) {
  const t = tanyaAktif;
  if (!t) return;
  tanyaAktif = null;
  $('tanya-input').value = ''; // PIN tidak ditinggalkan di halaman
  const d = $('dialog-tanya');
  if (d.close) d.close();
  else d.removeAttribute('open');
  t.resolve(hasil);
}

function setLoadingButton(btn, isLoading, loadingText = 'Memproses...') {
  if (!btn) return;
  if (isLoading) {
    btn.dataset.origText = btn.textContent.trim();
    btn.disabled = true;
    btn.textContent = loadingText;
  } else {
    btn.disabled = false;
    btn.textContent = btn.dataset.origText || 'Simpan';
  }
}

// ---------------- Helper Fetch Bebas CORS ----------------
// Server tidak menjawab semestinya (internet putus atau alamat salah), bukan penolakan dari server
function connectionError(message) {
  return Object.assign(new Error(message), { koneksi: true });
}

async function fetchServer(url, options) {
  try {
    return await fetch(url, options);
  } catch {
    throw connectionError('Server tidak bisa dihubungi. Periksa koneksi internet, lalu coba lagi.');
  }
}

async function apiGet(params = {}) {
  const { apiUrl, token } = getConfig();
  if (!apiUrl || apiUrl.includes('GANTI_DEPLOYMENT_ID')) {
    throw connectionError('URL Web App GAS belum diatur.');
  }
  const merged = { ...params };
  if (params.action !== 'ping' && token) {
    merged.token = token;
  }
  const query = new URLSearchParams(merged).toString();
  const res = await fetchServer(`${apiUrl}?${query}`, {
    method: 'GET',
    redirect: 'follow'
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw connectionError('Respons server bukan JSON. Pastikan akses Web App GAS diset "Anyone" dan tidak ada error runtime.');
  }
  return checkAuth(data);
}

// Respons code AUTH → kembali ke layar Masuk dan hentikan alur pemanggil
function checkAuth(data) {
  if (data && data.code === 'AUTH') {
    handleAuthExpired(data.error);
    throw new Error(data.error || 'Sesi berakhir.');
  }
  return data;
}

async function apiPost(payload) {
  const { apiUrl, token } = getConfig();
  if (!apiUrl || apiUrl.includes('GANTI_DEPLOYMENT_ID')) {
    throw connectionError('URL Web App GAS belum diatur.');
  }
  const res = await fetchServer(apiUrl, {
    method: 'POST',
    redirect: 'follow',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ ...payload, token })
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw connectionError('Respons POST bukan JSON. Periksa Code.gs atau deployment versi terbaru.');
  }
  return checkAuth(data);
}

// ---------------- Navigasi & Modal ----------------
const TAB_TITLES = {
  kosong: 'Belum ada akses', dashboard: 'Dashboard', input: 'Input Rekam Medis', jadwal: 'Jadwal', riwayat: 'Riwayat Rekam Medis', pasien: 'Data Pasien', laporan: 'Laporan', upah: 'Upah Terapis', crm: 'CRM', pengaturan: 'Pengaturan'
};

// Sidebar lebar / ringkas (laptop & tablet); pilihan diingat di perangkat ini
function setSidebarMini(mini) {
  document.documentElement.classList.toggle('nav-mini', mini);
  const btn = $('btn-toggle-sidebar');
  btn.setAttribute('aria-expanded', String(!mini));
  btn.title = mini ? 'Lebarkan menu' : 'Ciutkan menu';
  btn.setAttribute('aria-label', btn.title);
}

function toggleMoreMenu(open) {
  $('more-menu').classList.toggle('hidden', !open);
  $('btn-more-menu').setAttribute('aria-expanded', String(open));
}

function switchTab(tabName) {
  if (state.user && !tabAllowed(tabName)) tabName = firstTab();
  if (tabName !== currentTab()) window.scrollTo(0, 0);
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
  document.querySelectorAll('.tab-btn').forEach(b => {
    b.classList.remove('tab-active');
    b.removeAttribute('aria-current');
  });
  const targetPanel = $(`tab-${tabName}`);
  if (targetPanel) targetPanel.classList.remove('hidden');
  // Pengaturan punya dua tombol: di menu samping dan di menu ⋮ pada HP
  document.querySelectorAll(`.tab-btn[data-tab="${tabName}"]`).forEach(b => {
    b.classList.add('tab-active');
    b.setAttribute('aria-current', 'page');
  });
  $('page-title').textContent = TAB_TITLES[tabName] || '';
  if (tabName === 'pengaturan' && isAdministrator()) setPengaturanBagian(state.pengaturanBagian);
  if (tabName === 'dashboard' && state.user) loadVisits({ silent: true });
  if (tabName === 'jadwal' && state.user) loadJadwalView({ silent: true });
  if (tabName === 'laporan' && state.user && !state.laporan && !state.laporanBusy) {
    if (state.laporanPeriode) setLaporanPeriode(state.laporanPeriode);
    else loadLaporan();
  }
  if (tabName === 'upah' && state.user) loadUpah();
  if (tabName === 'crm' && state.user) loadCrm();
}

function openModal(id) {
  const el = $(id);
  if (!el) return;
  el.classList.remove('hidden');
  el.classList.add('flex');
}

const PENGATURAN_BAGIAN = [['pengguna', 'Pengguna'], ['hak', 'Hak Akses'], ['koneksi', 'Koneksi']];

function setPengaturanBagian(bagian) {
  state.pengaturanBagian = bagian;
  $('pengaturan-bagian').innerHTML = PENGATURAN_BAGIAN.map(([id, label]) => {
    const on = id === bagian;
    return `<button type="button" data-action="pengaturan-bagian" data-id="${id}" aria-pressed="${on}" class="px-3 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap ${on ? 'bg-nbc-green text-white' : 'text-slate-600 bg-white hover:bg-slate-50 border border-slate-200'}">${label}</button>`;
  }).join('');
  PENGATURAN_BAGIAN.forEach(([id]) => $(`pengaturan-${id}`).classList.toggle('hidden', id !== bagian));
  $('koneksi-url').textContent = getConfig().apiUrl || 'Belum diisi';
  if (bagian !== 'koneksi') loadUsers();
}

// Alamat server hanya untuk Administrator; dari halaman Masuk hanya bila server tidak bisa dihubungi
function openSettings() {
  if (state.user && !isAdministrator()) {
    showToast('Aplikasi belum terhubung ke server. Hubungi Administrator.', 'warning');
    return;
  }
  $('set-api-url').value = getConfig().apiUrl;
  $('ping-result').classList.add('hidden');
  openModal('modal-settings');
}

function closeModal(id) {
  const el = $(id);
  if (!el) return;
  el.classList.add('hidden');
  el.classList.remove('flex');
}

function updateConnectionBadge(connected, dbMode = '') {
  const text = connected ? `Terhubung${dbMode ? ` (${dbMode})` : ''}` : 'Belum Terhubung';
  document.querySelectorAll('.conn-badge').forEach(el => {
    el.className = `conn-badge inline-flex items-center gap-1.5 text-xs font-medium ${connected ? 'text-nbc-green' : 'text-nbc-red'}`;
    el.title = text;
    el.innerHTML = `<span class="w-2 h-2 shrink-0 rounded-full ${connected ? 'bg-nbc-green' : 'bg-nbc-red'}"></span><span class="nav-label">${escapeHtml(text)}</span>`;
  });
  $('setup-alert').classList.toggle('hidden', connected);
}

// ---------------- Daftar Pasien di Perangkat ----------------
// Seluruh pasien dimuat sekali ke memori (tidak disimpan permanen), sehingga semua kotak pencarian
// langsung menampilkan hasil. Sesudahnya server hanya mengirim pasien yang berubah.
let pasienJalan = null; // permintaan yang sedang berjalan, dipakai bersama

function lupakanPasien() {
  state.patients = [];
  state.pasienSiap = false;
  state.pasienVersi = '';
  state.pasienSesi += 1;
  pasienJalan = null;
  Object.keys(cariAntre).forEach(batalCariPasien);
}

// Pasien lama diganti di tempatnya, yang baru di atas (atau di akhir)
function gabungPasien(semua, ubah, hapus = [], diAkhir = false) {
  const baru = new Map(ubah.map(p => [String(p.id), p]));
  const buang = new Set(hapus.map(String));
  const lama = semua.filter(p => !buang.has(String(p.id))).map(p => {
    const ganti = baru.get(String(p.id));
    baru.delete(String(p.id));
    return ganti || p;
  });
  const tambahan = [...baru.values()];
  return diAkhir ? lama.concat(tambahan) : tambahan.concat(lama);
}

async function ambilPasien(q, penuh) {
  const sesi = state.pasienSesi;
  const lanjut = state.pasienSiap && !penuh;
  // Server tanpa versi (mode Supabase / Code.gs lama): cari di server seperti dulu
  const diServer = lanjut && !state.pasienVersi && !!q;
  const res = await apiGet(diServer ? { action: 'list_patients', q } : { action: 'list_patients', versi: lanjut ? state.pasienVersi : '' });
  if (sesi !== state.pasienSesi) return;
  if (!res.ok) throw new Error(res.error || 'Gagal memuat pasien.');
  const data = res.data || [];
  if (diServer) {
    state.patients = gabungPasien(state.patients, data, [], true);
  } else if (res.sebagian) {
    state.patients = gabungPasien(state.patients, data, res.hapus || []);
    // Jumlah berbeda: sheet diubah langsung di luar aplikasi
    if (state.patients.length !== res.total) return ambilPasien('', true);
  } else {
    state.patients = data;
  }
  state.pasienSiap = true;
  if (!diServer) state.pasienVersi = res.versi || '';
  renderPatients();
}

function segarkanPasien(q = '', penuh = false) {
  const bersama = !penuh && (!state.pasienSiap || state.pasienVersi);
  if (pasienJalan && bersama) return pasienJalan;
  const mulai = pasienJalan ? pasienJalan.catch(() => {}).then(() => ambilPasien(q, penuh)) : ambilPasien(q, penuh);
  const jalan = mulai.finally(() => { if (pasienJalan === jalan) pasienJalan = null; });
  pasienJalan = jalan;
  return jalan;
}

// Dipakai semua kotak pencarian pasien. tampil(hasil, menunggu, galat) dipanggil langsung dengan
// data di perangkat, lalu sekali lagi setelah dicocokkan dengan server.
const cariAntre = {};

function batalCariPasien(kotak) {
  const antre = cariAntre[kotak] || (cariAntre[kotak] = { seq: 0, timer: null });
  clearTimeout(antre.timer);
  antre.seq += 1;
  return antre;
}

function cariPasien(kotak, q, tampil, sumber = () => state.patients) {
  const antre = batalCariPasien(kotak);
  const seq = antre.seq;
  const cocok = () => sumber().filter(p => patientMatches(p, q));
  tampil(cocok(), true, '');
  antre.timer = setTimeout(async () => {
    let galat = '';
    try {
      await segarkanPasien(q);
    } catch (err) {
      galat = err.message;
    }
    if (seq !== antre.seq) return;
    const hasil = cocok();
    tampil(hasil, false, hasil.length ? '' : galat);
  }, 350);
}

// ---------------- Muat Data dari API ----------------
// penuhPasien: muat ulang semua pasien (tombol Refresh), termasuk yang diubah langsung di Sheets
async function refreshAll(searchRec = '', penuhPasien = false) {
  if (!isConfigured()) {
    updateConnectionBadge(false);
    return;
  }
  try {
    const skip = { ok: true, data: [] };
    // Daftar pasien paling besar: dashboard dan antrean tidak menunggunya
    const sesi = state.pasienSesi;
    const pasien = can('lihat_pasien') ? segarkanPasien('', penuhPasien).then(() => null, err => err) : null;
    if (!state.pasienSiap) renderPatients();
    const [dashRes, recRes, terRes, meRes] = await Promise.all([
      apiGet({ action: 'dashboard' }),
      can('lihat_rm') ? apiGet({ action: 'list_records', q: searchRec }) : skip,
      apiGet({ action: 'list_terapis' }),
      apiGet({ action: 'me' })
    ]);

    // Level/hak bisa baru saja diubah Administrator: pakai hak terbaru, lalu muat ulang datanya
    if (meRes.ok && meRes.data && state.user && JSON.stringify(meRes.data) !== JSON.stringify(state.user)) {
      const hakLama = hakList(state.user).join();
      saveSession(getConfig().token, meRes.data);
      applyRole();
      if (!can('lihat_pasien')) lupakanPasien();
      if (hakList(state.user).join() !== hakLama) return refreshAll(searchRec);
    }
    if (!dashRes.ok) throw new Error(dashRes.error || 'Gagal memuat dashboard.');
    if (!recRes.ok) throw new Error(recRes.error || 'Gagal memuat rekam medis.');

    state.dashboard = dashRes.data;
    state.records = recRes.data || [];
    state.terapis = terRes.ok ? (terRes.data || []) : [];

    updateConnectionBadge(true, state.dashboard.dbMode);
    renderDashboard();
    syncTerapisOptions();
    renderRecords();
    $('visit-section').classList.toggle('hidden', !visitsEnabled());
    renderVisitMode();
    await loadVisits();
    const galatPasien = await pasien;
    if (sesi !== state.pasienSesi) return;
    renderPatients();
    if (galatPasien) throw galatPasien;
    renderPatientOptions();
  } catch (err) {
    updateConnectionBadge(false);
    showToast(err.message, 'error');
  }
}

// ---------------- Render UI ----------------
const SALINAN_TELAT_MS = 36 * 60 * 60 * 1000;

// Masalah pada salinan malam untuk ditampilkan ke Administrator, atau '' bila baik / belum dipasang
function salinanMasalah(s, kini = Date.now()) {
  if (!s) return '';
  const terakhir = s.jam_berhasil ? ` Salinan terakhir yang berhasil: ${pesanWaktu(s.jam_berhasil)}.` : ' Belum ada salinan yang berhasil.';
  if (s.status === 'Gagal') return `Salinan data otomatis gagal: ${s.galat || 'sebab tidak diketahui'}.${terakhir}`;
  if (s.status === 'Peringatan') return `Periksa data pasien. ${s.galat || ''} Salinan lama tidak dihapus sampai Anda memeriksanya.`;
  if (!(kini - Date.parse(s.jam_berhasil) < SALINAN_TELAT_MS)) return `Salinan data otomatis tidak berjalan.${terakhir} Periksa menu Triggers di proyek Apps Script "Salinan NBC".`;
  return '';
}

function renderSalinan() {
  const s = (state.dashboard || {}).salinan;
  const masalah = salinanMasalah(s);
  $('salinan-alert').textContent = masalah;
  $('salinan-alert').classList.toggle('hidden', !masalah);
  $('salinan-info').textContent = s === undefined ? ''
    : s && s.jam_berhasil ? `Salinan data terakhir: ${pesanWaktu(s.jam_berhasil)}.` : 'Salinan data otomatis belum dipasang.';
}

function renderDashboard() {
  const d = state.dashboard || {};
  renderSalinan();
  $('stat-patients').textContent = d.totalPasien ?? 0;
  $('stat-records').textContent = d.totalKunjungan ?? 0;
  $('stat-month').textContent = d.kunjunganBulanIni ?? 0;
  $('stat-dbmode').textContent = d.dbMode || '-';

  const recentBox = $('dashboard-recent');
  const recent = state.records.slice(0, 5);
  if (!recent.length) {
    recentBox.innerHTML = '<p class="p-4 text-slate-400 text-center text-xs sm:text-sm">Belum ada kunjungan tercatat.</p>';
    return;
  }
  recentBox.innerHTML = recent.map(r => `
    <div class="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50">
      <div class="min-w-0">
        <p class="font-semibold text-slate-900 truncate">${escapeHtml(r.nama_pasien)} <span class="text-xs font-normal text-slate-500">(${escapeHtml(r.no_rm)})</span></p>
        <p class="text-xs text-slate-500 truncate">${escapeHtml(r.keluhan_utama)} • ${escapeHtml(r.layanan || '-')}</p>
      </div>
      <div class="text-right shrink-0">
        <p class="text-xs font-medium text-slate-600">${formatDateId(r.tanggal_kunjungan)}</p>
        <button type="button" data-action="detail-record" data-id="${escapeHtml(r.id)}" class="text-xs font-bold text-nbc-green hover:underline">Detail</button>
      </div>
    </div>
  `).join('');
}

// Pasien yang bisa dipilih di form RM: daftar pasien (bisa terfilter pencarian)
// ditambah pasien dari rekam medis yang sedang diedit bila tidak ada di daftar.
function recordFormPatients() {
  const extra = state.editingRecordPatient;
  if (extra && !state.patients.some(p => String(p.id) === String(extra.id))) {
    return [extra, ...state.patients];
  }
  return state.patients;
}

function findRecordFormPatient(id) {
  return recordFormPatients().find(p => String(p.id) === String(id));
}

function renderPatientOptions(selectedId = '') {
  const id = selectedId || $('rec-patient-select').value;
  const pat = id ? findRecordFormPatient(id) : null;
  $('rec-patient-select').value = pat ? id : '';
  if (id) $('rec-patient-search').value = pat ? `${pat.nama} — ${pat.no_rm} (${pat.no_wa || '-'})` : '';
  // Simpan pasien terpilih agar tidak hilang saat daftar pasien terfilter / dimuat ulang
  if (pat) state.editingRecordPatient = pat;
  updateAllergyNotice();
}

// ---- Pencarian pasien di form RM ----
const PATIENT_RESULT_MAX = 30;

function closePatientResults() {
  batalCariPasien('rm'); // jawaban pencarian yang masih di jalan diabaikan
  $('rec-patient-results').classList.add('hidden');
  $('rec-patient-search').setAttribute('aria-expanded', 'false');
  $('rec-patient-search').removeAttribute('aria-activedescendant');
}

function renderPatientResults(patients, loading, galat = '') {
  const box = $('rec-patient-results');
  const list = patients.slice(0, PATIENT_RESULT_MAX);
  state.recordPatientResults = list;
  state.recordPatientActive = Math.min(state.recordPatientActive, list.length - 1);
  const note = (text) => `<p class="px-3 py-2 text-xs text-slate-500">${text}</p>`;
  box.innerHTML = list.map((p, i) => `
    <div id="rec-patient-opt-${i}" role="option" aria-selected="${i === state.recordPatientActive}" data-action="pick-patient" data-id="${escapeHtml(p.id)}" class="px-3 py-2 cursor-pointer hover:bg-green-50 ${i === state.recordPatientActive ? 'bg-green-50' : ''}">
      <p class="text-sm font-semibold text-slate-900">${escapeHtml(p.nama)}</p>
      <p class="text-xs text-slate-500">RM ${escapeHtml(p.no_rm)} • WA ${escapeHtml(p.no_wa || '-')}</p>
    </div>`).join('') +
    (loading ? note('Mencari...') : '') +
    (!loading && !list.length ? note(galat ? escapeHtml(galat) : 'Pasien tidak ditemukan. Periksa ejaan, atau daftarkan lewat tombol + Pasien Baru.') : '') +
    (patients.length > PATIENT_RESULT_MAX ? note(`Menampilkan ${PATIENT_RESULT_MAX} dari ${patients.length} pasien. Ketik lebih lengkap.`) : '');
  box.classList.remove('hidden');
  const input = $('rec-patient-search');
  input.setAttribute('aria-expanded', 'true');
  if (state.recordPatientActive >= 0) {
    input.setAttribute('aria-activedescendant', `rec-patient-opt-${state.recordPatientActive}`);
    $(`rec-patient-opt-${state.recordPatientActive}`).scrollIntoView({ block: 'nearest' });
  } else {
    input.removeAttribute('aria-activedescendant');
  }
}

function searchRecordPatients() {
  state.recordPatientActive = -1;
  cariPasien('rm', $('rec-patient-search').value.trim(), renderPatientResults, recordFormPatients);
}

function handlePatientSearchInput() {
  // Teks berubah: pasien sebelumnya batal terpilih sampai petugas memilih lagi
  if ($('rec-patient-select').value) {
    $('rec-patient-select').value = '';
    updateAllergyNotice();
    loadActiveProgram('');
  }
  searchRecordPatients();
}

function pickRecordPatient(id) {
  const pat = state.recordPatientResults.find(p => String(p.id) === String(id));
  if (!pat) return;
  state.editingRecordPatient = pat;
  renderPatientOptions(pat.id);
  closePatientResults();
  $('rec-patient-search').select();
  loadActiveProgram(pat.id);
}

function handlePatientSearchKey(e) {
  const open = !$('rec-patient-results').classList.contains('hidden');
  const list = state.recordPatientResults;
  if (e.key === 'Escape') {
    closePatientResults();
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (!open) return searchRecordPatients();
    if (!list.length) return;
    const step = e.key === 'ArrowDown' ? 1 : -1;
    state.recordPatientActive = (Math.max(state.recordPatientActive, step > 0 ? -1 : 0) + step + list.length) % list.length;
    highlightPatientResult();
  } else if (e.key === 'Enter') {
    e.preventDefault(); // Enter di kolom ini memilih pasien, bukan menyimpan RM
    const target = list[state.recordPatientActive] || (list.length === 1 ? list[0] : null);
    if (open && target) pickRecordPatient(target.id);
  }
}

function highlightPatientResult() {
  document.querySelectorAll('#rec-patient-results [role="option"]').forEach((el, i) => {
    const on = i === state.recordPatientActive;
    el.classList.toggle('bg-green-50', on);
    el.setAttribute('aria-selected', String(on));
    if (on) {
      $('rec-patient-search').setAttribute('aria-activedescendant', el.id);
      el.scrollIntoView({ block: 'nearest' });
    }
  });
}

// Jenis kelamin pasien terpilih di form RM ('' bila tidak diketahui)
function currentFormJk() {
  const pat = findRecordFormPatient($('rec-patient-select').value);
  return (pat && pat.jenis_kelamin) || '';
}

// Jenis kelamin pasien pemilik rekam medis ('' bila tidak diketahui)
function recordJk(rec) {
  const pat = findRecordFormPatient(rec.patient_id);
  return (pat && pat.jenis_kelamin) || '';
}

const LAB_STATUS_CLASS = {
  normal: 'text-nbc-green',
  batas: 'text-amber-700',
  rendah: 'text-amber-700',
  tinggi: 'text-nbc-red'
};

// Perbarui penanda status di bawah tiap input cek darah
function updateLabStatuses() {
  const jk = currentFormJk();
  const jenis = $('rec-gula-jenis').value;
  LAB_FIELDS.forEach(f => {
    const st = labStatus(f.kind, $(f.input).value, { jenis, jk });
    const el = $(`${f.input}-status`);
    el.textContent = st ? LAB_STATUS_LABEL[st] : '';
    el.className = `lab-status mt-1 text-mini font-semibold ${LAB_STATUS_CLASS[st] || ''}`;
  });
}

// ---- Form kategori & jadwal sesi ----
function selectedKategori() {
  const el = document.querySelector('input[name="rec-kategori"]:checked');
  return el ? el.value : '';
}

function selectedDays() {
  return [...document.querySelectorAll('input[name="rec-hari"]:checked')].map(cb => Number(cb.value));
}

function renderSessionForm() {
  $('rec-program').classList.toggle('hidden', selectedKategori() !== 'pengobatan');
  $('rec-program-note').classList.toggle('hidden', !state.programAutofilled);
  const dates = state.sessionDates;
  $('rec-sesi-list').innerHTML = !dates.length
    ? '<p class="text-xs text-slate-500">Pilih jumlah sesi, tanggal mulai, dan hari terapi. Jadwal akan terisi otomatis.</p>'
    : `<p class="text-xs font-semibold text-slate-700 mb-2">Jadwal ${dates.length} sesi (tanggal bisa diubah satu per satu)</p>
      <ol class="grid grid-cols-1 lg:grid-cols-2 gap-2">${dates.map((d, i) => `
        <li class="flex flex-wrap items-center justify-between gap-2 border border-slate-200 rounded-lg px-3 py-1.5 text-xs">
          <span><strong>Sesi ${i + 1}</strong> • <span class="session-label">${escapeHtml(formatSessionDate(d))}</span></span>
          <input type="date" data-session-index="${i}" value="${escapeHtml(d)}" aria-label="Ubah tanggal sesi ${i + 1}" class="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm">
        </li>`).join('')}</ol>`;
}

// Isi form dari data RM (mode edit atau program yang masih berjalan)
function fillProgramForm(rec) {
  const dates = parseSessions(rec.jadwal_sesi);
  const days = new Set(dates.map(weekday));
  document.querySelectorAll('input[name="rec-kategori"]').forEach(el => { el.checked = el.value === rec.kategori_pasien; });
  document.querySelectorAll('input[name="rec-hari"]').forEach(cb => { cb.checked = days.has(Number(cb.value)); });
  $('rec-jumlah-sesi').value = dates.length ? String(dates.length) : '';
  $('rec-mulai-sesi').value = dates[0] || '';
  state.sessionDates = dates;
  renderSessionForm();
}

function clearProgramForm() {
  state.programSeq += 1; // jawaban pencarian program yang masih di jalan diabaikan
  state.programAutofilled = false;
  fillProgramForm({});
}

function handleKategoriChange() {
  if (selectedKategori() === 'pengobatan' && !$('rec-mulai-sesi').value) {
    $('rec-mulai-sesi').value = $('rec-tanggal').value || todayISO();
  }
  renderSessionForm();
}

function rebuildSessions() {
  state.sessionDates = generateSessions($('rec-mulai-sesi').value, Number($('rec-jumlah-sesi').value), selectedDays());
  renderSessionForm();
}

function handleSessionCountChange() {
  if (!state.sessionDates.length) return rebuildSessions();
  // Hari terapi bisa kosong bila semua centangnya dilepas; pakai hari dari jadwal yang ada
  const days = selectedDays().length ? selectedDays() : state.sessionDates.map(weekday);
  state.sessionDates = resizeSessions(state.sessionDates, Number($('rec-jumlah-sesi').value), days);
  renderSessionForm();
}

// Diterapkan saat kolom ditinggalkan, bukan tiap ketikan ("2" sebelum "28").
// Mengembalikan false bila tanggalnya ditolak.
function commitSessionDate(input) {
  const i = Number(input.dataset.sessionIndex);
  if (input.value === state.sessionDates[i]) return true;
  const next = replaceSession(state.sessionDates, i, input.value);
  if (next) state.sessionDates = next;
  else showToast(input.value ? 'Tanggal itu sudah dipakai sesi lain.' : 'Tanggal sesi tidak boleh kosong.', 'warning');
  renderSessionForm();
  return !!next;
}

// Pasien dengan program pengobatan yang masih berjalan: isi jadwal dari RM sebelumnya
async function loadActiveProgram(patientId) {
  if (state.editingRecordId) return;
  if (state.programAutofilled) clearProgramForm(); // milik pasien yang dipilih sebelumnya
  const seq = ++state.programSeq;
  if (!patientId) return;
  try {
    const res = await apiGet({ action: 'list_records', patient_id: patientId });
    if (!res.ok || seq !== state.programSeq || state.editingRecordId) return;
    const rec = findActiveProgram(res.data || [], todayISO());
    // Jangan menimpa pilihan yang sudah dibuat petugas
    if (!rec || selectedKategori() === 'perawatan' || state.sessionDates.length) return;
    state.programAutofilled = true;
    $('rec-program-note').textContent = `Program pengobatan masih berjalan. Jadwal diisi dari rekam medis ${formatDateId(rec.tanggal_kunjungan)}.`;
    fillProgramForm(rec);
  } catch (err) {
    if (seq === state.programSeq) showToast('Jadwal sesi sebelumnya gagal dimuat. Periksa di Riwayat.', 'warning');
  }
}

// Layanan yang sudah dihapus dari pilihan tetap ditampilkan saat RM lama diedit
// ---------------- Tindakan terapi (maksimal 2 per sesi) ----------------
const LAYANAN = ['Akupunktur', 'Bekam Basah', 'Bekam Kering', 'Totok Punggung', 'Gurah', 'Akupresure', 'Ruqyah', 'Herbal & Thibun Nabawi'];
const TINDAKAN_KONSULTASI = 'Sesuai Hasil Konsultasi / Arahan Terapis';

// Isi <select> jenis tindakan; nilai lama yang sudah tidak ada di daftar tetap ditampilkan
function tindakanOptions(jenis, nilai = '') {
  const list = nilai && !jenis.includes(nilai) ? [nilai, ...jenis] : jenis;
  return '<option value="">-- Belum ditentukan --</option>' +
    list.map(o => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join('');
}

// Jenis tindakan disimpan berurutan di `layanan`; terapisnya di terapis_tindakan_1/2
function tindakanList(rec) {
  return String(rec.layanan || '').split(',').map(s => s.trim()).filter(Boolean)
    .map((jenis, i) => ({ jenis, terapis: String(rec[`terapis_tindakan_${i + 1}`] || '') }));
}

function tindakanText(rec) {
  return tindakanList(rec).map(t => (t.terapis ? `${t.jenis} (${t.terapis})` : t.jenis)).join(', ');
}

// RM lama hanya punya satu terapis untuk semuanya
function terapisLabel(rec) {
  return tindakanList(rec).some(t => t.terapis) ? 'Terapis Konsultasi' : 'Terapis';
}

function renderTindakanForm(list) {
  const tooMany = list.length > 2; // RM lama: ditampilkan sebagai catatan, dua baris dikosongkan
  [1, 2].forEach(n => {
    const t = (!tooMany && list[n - 1]) || { jenis: '', terapis: '' };
    const options = t.jenis && !LAYANAN.includes(t.jenis) ? [t.jenis, ...LAYANAN] : LAYANAN;
    $(`rec-tindakan-${n}`).innerHTML = `<option value="">${n === 1 ? '-- Pilih tindakan --' : '-- Tidak ada --'}</option>` + options.map(o =>
      `<option value="${escapeHtml(o)}">${escapeHtml(o)}${LAYANAN.includes(o) ? '' : ' (data lama)'}</option>`).join('');
    $(`rec-tindakan-${n}`).value = t.jenis;
    renderTerapisOptions(t.terapis, $(`rec-tindakan-terapis-${n}`));
  });
  $('rec-tindakan-lama').textContent = tooMany
    ? `Data lama: ${list.map(t => t.jenis).join(', ')}. Tetap tersimpan selama baris di atas dikosongkan.` : '';
  $('rec-tindakan-lama').classList.toggle('hidden', !tooMany);
}

// Baris form → field RM, atau { error }. `oldLayanan` = layanan RM lama tanpa terapis per tindakan.
function collectTindakan(rows, oldLayanan = '') {
  const filled = rows.filter(r => r.jenis || r.terapis);
  const layanan = filled.map(r => r.jenis).join(', ');
  const asIs = { layanan: oldLayanan, terapis_tindakan_1: '', terapis_tindakan_2: '' };
  if (oldLayanan && !filled.some(r => r.terapis)
    && (layanan === oldLayanan || (!filled.length && oldLayanan.split(',').length > 2))) return asIs;
  if (filled.some(r => !r.jenis)) return { error: 'Pilih jenis tindakan untuk terapis yang sudah dipilih.' };
  if (filled.length === 2 && filled[0].jenis === filled[1].jenis) return { error: 'Jenis tindakan 1 dan 2 tidak boleh sama.' };
  const missing = filled.find(r => !r.terapis);
  if (missing) return { error: `Pilih terapis untuk ${missing.jenis}.` };
  return {
    layanan,
    terapis_tindakan_1: filled[0] ? filled[0].terapis : '',
    terapis_tindakan_2: filled[1] ? filled[1].terapis : ''
  };
}

function updateAllergyNotice() {
  updateLabStatuses();
  const id = $('rec-patient-select').value;
  const note = $('rec-allergy-note');
  const pat = findRecordFormPatient(id);
  if (pat && pat.riwayat_alergi) {
    note.textContent = `Perhatian Alergi / Kontraindikasi: ${pat.riwayat_alergi}`;
    note.classList.remove('hidden');
  } else {
    note.textContent = '';
    note.classList.add('hidden');
  }
}

function renderPatients(mencari = false, galat = '') {
  const list = $('patients-list');
  const q = $('search-patients').value.trim();
  const cocok = visiblePatients(state.patients, q);
  const patients = cocok.slice(0, PATIENT_CARDS_MAX);
  $('patients-note').textContent = q
    ? (cocok.length > patients.length ? `Menampilkan ${patients.length} dari ${cocok.length} pasien yang cocok. Ketik lebih lengkap.` : `${cocok.length} pasien cocok dengan pencarian.`)
    : `Menampilkan ${patients.length} pasien baru terakhir dari ${state.patients.length} pasien. Gunakan pencarian untuk pasien lainnya.`;
  $('patients-note').classList.toggle('hidden', !patients.length);
  if (!patients.length) {
    const pesan = galat || (!state.pasienSiap ? (pasienJalan ? 'Memuat data pasien...' : 'Data pasien belum termuat. Tekan Refresh.')
      : mencari ? 'Mencari...' : 'Belum ada pasien ditemukan.');
    list.innerHTML = `<p class="md:col-span-2 bg-white rounded-xl border border-slate-200 p-6 text-center text-sm text-slate-500">${escapeHtml(pesan)}</p>`;
    return;
  }
  list.innerHTML = patients.map(p => `
    <div class="bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between gap-3">
      <div>
        <div class="flex items-start justify-between gap-2">
          <h3 class="font-bold text-slate-900 text-sm">${escapeHtml(p.nama)}</h3>
          <span class="text-mini font-semibold bg-green-50 text-nbc-green border border-green-200 rounded px-2 py-0.5">${escapeHtml(p.no_rm)}</span>
        </div>
        <p class="text-xs text-slate-500 mt-1">WA: ${escapeHtml(p.no_wa)} • ${p.jenis_kelamin === 'P' ? 'Perempuan' : 'Laki-laki'}</p>
        ${p.alamat ? `<p class="text-xs text-slate-500 mt-0.5">${escapeHtml(p.alamat)}</p>` : ''}
        ${p.keluhan_utama ? `<p class="text-xs text-slate-600 mt-1 break-words">Keluhan: ${escapeHtml(p.keluhan_utama)}</p>` : ''}
        ${p.tindakan_diinginkan ? `<p class="text-xs text-slate-600 mt-0.5 break-words">Tindakan diinginkan: ${escapeHtml(p.tindakan_diinginkan)}</p>` : ''}
        ${p.riwayat_alergi ? `<p class="text-xs font-semibold text-nbc-red bg-red-50 border border-red-200 rounded px-2 py-1 mt-2">Alergi: ${escapeHtml(p.riwayat_alergi)}</p>` : ''}
      </div>
      <div class="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
        ${can('hapus_pasien') ? `<button type="button" data-action="delete-patient" data-id="${escapeHtml(p.id)}" class="px-3 py-1.5 rounded-lg border border-red-200 text-nbc-red text-xs font-semibold hover:bg-red-50 transition">Hapus</button>` : ''}
        <button type="button" data-action="print-ldp" data-id="${escapeHtml(p.id)}" class="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-600 text-xs font-semibold hover:bg-slate-50 transition">Cetak LDP</button>
        ${can('pasien') ? `<button type="button" data-action="edit-patient" data-id="${escapeHtml(p.id)}" class="px-3 py-1.5 rounded-lg border border-nbc-green text-nbc-green text-xs font-semibold hover:bg-green-50 transition">Edit</button>` : ''}
        ${can('rm_awal') ? `<button type="button" data-action="new-rm-for-patient" data-id="${escapeHtml(p.id)}" class="px-3 py-1.5 rounded-lg bg-nbc-green text-white text-xs font-bold hover:bg-nbc-dark transition">Buat RM</button>` : ''}
      </div>
    </div>
  `).join('');
}

function renderRecords() {
  const list = $('records-list');
  if (!state.records.length) {
    list.innerHTML = '<p class="bg-white rounded-xl border border-slate-200 p-6 text-center text-sm text-slate-400">Belum ada rekam medis ditemukan.</p>';
    return;
  }
  list.innerHTML = state.records.map(r => {
    const waBadge = r.wa_terkirim
      ? '<span class="text-mini font-semibold bg-green-50 text-nbc-green border border-green-200 px-2 py-0.5 rounded-full">WA Terkirim</span>'
      : '<span class="text-mini font-medium bg-slate-100 text-slate-500 border border-slate-200 px-2 py-0.5 rounded-full">WA Belum</span>';
    const kontrolBadge = r.jadwal_kontrol
      ? `<span class="text-mini font-semibold bg-yellow-50 text-amber-800 border border-yellow-300 px-2 py-0.5 rounded-full">Kontrol: ${formatDateId(r.jadwal_kontrol)}</span>`
      : '';
    const labLine = formatLabSummary(r, recordJk(r));
    const kategori = kategoriSummary(r);
    const kategoriBadge = kategori
      ? `<span class="text-mini font-semibold bg-white text-slate-700 border border-slate-300 px-2 py-0.5 rounded-full">${escapeHtml(kategori)}</span>`
      : '';
    const sesi = parseSessions(r.jadwal_sesi);
    return `
      <article class="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 class="font-bold text-slate-900 text-sm">${escapeHtml(r.nama_pasien)} <span class="text-xs font-normal text-slate-500">• ${escapeHtml(r.no_rm)}</span></h3>
            <p class="text-xs text-slate-500">${formatDateId(r.tanggal_kunjungan)} • ${terapisLabel(r)}: ${escapeHtml(r.terapis || '-')}</p>
          </div>
          <div class="flex flex-wrap gap-1.5">${kategoriBadge}${waBadge}${kontrolBadge}</div>
        </div>
        <div class="text-xs sm:text-sm text-slate-700 space-y-1">
          ${r.diagnosa_dokter ? `<p><strong>Diagnosa Dokter:</strong> ${escapeHtml(r.diagnosa_dokter)}</p>` : ''}
          <p><strong>Keluhan:</strong> ${escapeHtml(r.keluhan_utama)}</p>
          ${r.tcm_diferensiasi_sindrom ? `<p><strong>Sindrom TCM:</strong> ${escapeHtml(r.tcm_diferensiasi_sindrom)}</p>` : ''}
          ${r.prognosis ? `<p><strong>Prognosis:</strong> ${escapeHtml(r.prognosis)}</p>` : ''}
          ${r.layanan ? `<p><strong>Tindakan:</strong> ${escapeHtml(tindakanText(r))}</p>` : ''}
          ${labLine ? `<p><strong>Cek darah:</strong> ${escapeHtml(labLine)}</p>` : ''}
          ${sesi.length ? `<details><summary class="cursor-pointer font-semibold text-nbc-green">Lihat jadwal ${sesi.length} sesi</summary>
            <ol class="mt-1 grid grid-cols-1 sm:grid-cols-2 gap-x-4">${sesi.map((d, i) => `<li>${i + 1}. ${escapeHtml(formatSessionDate(d))}</li>`).join('')}</ol></details>` : ''}
        </div>
        <div class="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button type="button" data-action="detail-record" data-id="${escapeHtml(r.id)}" class="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50">Detail / Cetak</button>
          ${can('kirim_wa') ? `<button type="button" data-action="send-wa" data-id="${escapeHtml(r.id)}" class="px-3 py-1.5 rounded-lg bg-nbc-yellow text-slate-900 text-xs font-bold hover:bg-yellow-300">Kirim WA</button>` : ''}
          ${can('rm_awal') || canClinical() ? `<button type="button" data-action="edit-record" data-id="${escapeHtml(r.id)}" class="px-3 py-1.5 rounded-lg border border-nbc-green text-nbc-green text-xs font-semibold hover:bg-green-50">Edit</button>` : ''}
          ${can('hapus_rm') ? `<button type="button" data-action="delete-record" data-id="${escapeHtml(r.id)}" class="px-3 py-1.5 rounded-lg border border-red-200 text-nbc-red text-xs font-semibold hover:bg-red-50">Hapus</button>` : ''}
        </div>
      </article>
    `;
  }).join('');
}

function buildWaMessage(rec) {
  const sesi = parseSessions(rec.jadwal_sesi);
  const lines = [
    `*Resume Terapi — Rumah Sehat NBC*`,
    `Jl. Raya Serang Cibarusah, Serang Baru, Bekasi`,
    ``,
    `Assalamu'alaikum Bapak/Ibu *${rec.nama_pasien}*,`,
    `No. RM: ${rec.no_rm}`,
    `Tanggal: ${formatDateId(rec.tanggal_kunjungan)}`,
    kategoriSummary(rec) ? `Kategori: ${kategoriSummary(rec)}` : '',
    `Layanan: ${rec.layanan || '-'}`,
    formatLabSummary(rec, recordJk(rec)) ? `Cek darah: ${formatLabSummary(rec, recordJk(rec))}` : '',
    rec.tcm_diferensiasi_sindrom ? `Catatan TCM: ${rec.tcm_diferensiasi_sindrom}` : '',
    rec.resep_herbal ? `Herbal / Thibun Nabawi: ${rec.resep_herbal}` : '',
    rec.anjuran_edukasi ? `Anjuran: ${rec.anjuran_edukasi}` : '',
    rec.jadwal_kontrol ? `Jadwal Kontrol: ${formatDateId(rec.jadwal_kontrol)}` : '',
    sesi.length ? 'Jadwal sesi pengobatan:' : '',
    ...sesi.map((d, i) => `${i + 1}. ${formatSessionDate(d)}`),
    ``,
    `Semoga Allah memberikan kesembuhan yang sempurna (Syafakallah/Syafakillah).`
  ];
  return lines.filter(Boolean).join('\n');
}

function openRecordPrint(recId) {
  const rec = state.records.find(r => String(r.id) === String(recId));
  if (!rec) return;
  const labLine = formatLabSummary(rec, recordJk(rec));
  const kategori = kategoriSummary(rec);
  const sesi = parseSessions(rec.jadwal_sesi);
  const html = `
    <div style="border-bottom: 2px solid #000; padding-bottom: 8px; margin-bottom: 12px; display:flex; justify-content:space-between; align-items:flex-end;">
      <div>
        <h2 style="font-size:18px; font-weight:700; margin:0;">RUMAH SEHAT NBC</h2>
        <p style="font-size:11px; margin:2px 0 0;">Klinik Akupunktur, Bekam, Totok Punggung, Akupresure, Gurah, Ruqyah &amp; Herbal</p>
        <p style="font-size:11px; margin:0;">Jl. Raya Serang Cibarusah, Serang Baru, Bekasi</p>
      </div>
      <div style="text-align:right; font-size:11px;">
        <strong>RESUME REKAM MEDIS</strong><br>
        No. RM: ${escapeHtml(rec.no_rm)}<br>
        Tanggal: ${formatDateId(rec.tanggal_kunjungan)}
      </div>
    </div>

    <table style="width:100%; border-collapse:collapse; font-size:12px; margin-bottom:12px;">
      <tr><td style="width:28%; padding:3px 0;"><strong>Nama Pasien</strong></td><td>: ${escapeHtml(rec.nama_pasien)}</td><td style="width:20%;"><strong>Tensi / Nadi</strong></td><td>: ${escapeHtml(rec.vital_tensi || '-')} mmHg / ${escapeHtml(rec.vital_nadi_bpm || '-')} BPM</td></tr>
      <tr><td style="padding:3px 0;"><strong>No. WhatsApp</strong></td><td>: ${escapeHtml(rec.no_wa || '-')}</td><td><strong>${terapisLabel(rec)}</strong></td><td>: ${escapeHtml(rec.terapis || '-')}</td></tr>
      ${rec.diagnosa_dokter ? `<tr><td style="padding:3px 0;"><strong>Diagnosa Dokter</strong></td><td colspan="3">: ${escapeHtml(rec.diagnosa_dokter)}</td></tr>` : ''}
      <tr><td style="padding:3px 0;"><strong>Keluhan Utama</strong></td><td colspan="3">: ${escapeHtml(rec.keluhan_utama)}</td></tr>
      ${labLine ? `<tr><td style="padding:3px 0;"><strong>Cek Darah</strong></td><td colspan="3">: ${escapeHtml(labLine)}</td></tr>` : ''}
      ${kategori ? `<tr><td style="padding:3px 0;"><strong>Kategori Pasien</strong></td><td colspan="3">: ${escapeHtml(kategori)}</td></tr>` : ''}
    </table>

    <div style="border:1px solid #000; padding:10px; margin-bottom:10px; font-size:12px;">
      <p style="margin:0 0 6px; font-weight:700; text-transform:uppercase; font-size:11px;">Pemeriksaan TCM &amp; Thibun Nabawi</p>
      <p style="margin:2px 0;"><strong>Wang (Lidah/Raut):</strong> ${escapeHtml(rec.tcm_wang_lidah || '-')}</p>
      <p style="margin:2px 0;"><strong>Wen (Suara/Aroma):</strong> ${escapeHtml(rec.tcm_wen_suara || '-')}</p>
      <p style="margin:2px 0;"><strong>Wen (Anamnesis):</strong> ${escapeHtml(rec.tcm_wen_tanya || '-')}</p>
      <p style="margin:2px 0;"><strong>Qie (Nadi/Palpasi):</strong> ${escapeHtml(rec.tcm_qie_nadi || '-')}</p>
      <p style="margin:2px 0;"><strong>Diferensiasi Sindrom:</strong> ${escapeHtml(rec.tcm_diferensiasi_sindrom || '-')}</p>
      <p style="margin:2px 0;"><strong>Mizaj:</strong> ${escapeHtml(rec.thibun_mizaj || '-')}</p>
      ${rec.prognosis ? `<p style="margin:2px 0;"><strong>Prognosis:</strong> ${escapeHtml(rec.prognosis)}</p>` : ''}
    </div>

    <div style="border:1px solid #000; padding:10px; margin-bottom:14px; font-size:12px;">
      <p style="margin:0 0 6px; font-weight:700; text-transform:uppercase; font-size:11px;">Tindakan Terapi &amp; Resep</p>
      <p style="margin:2px 0;"><strong>Tindakan:</strong> ${escapeHtml(tindakanText(rec) || '-')}</p>
      <p style="margin:2px 0;"><strong>Titik Terapi / Sunnah:</strong> ${escapeHtml(rec.titik_terapi || '-')}</p>
      <p style="margin:2px 0;"><strong>Resep Herbal / Thibun Nabawi:</strong> ${escapeHtml(rec.resep_herbal || '-')}</p>
      <p style="margin:2px 0;"><strong>Anjuran / Edukasi:</strong> ${escapeHtml(rec.anjuran_edukasi || '-')}</p>
      <p style="margin:6px 0 0;"><strong>Jadwal Kontrol Berikutnya:</strong> ${rec.jadwal_kontrol ? formatDateId(rec.jadwal_kontrol) : '-'}</p>
    </div>
    ${sesi.length ? `
    <div style="border:1px solid #000; padding:10px; margin-bottom:14px; font-size:11px; break-inside:avoid;">
      <p style="margin:0 0 6px; font-weight:700; text-transform:uppercase;">Jadwal ${sesi.length} Sesi Pengobatan</p>
      <div style="display:grid; grid-template-columns:repeat(2, 1fr); gap:2px 16px;">
        ${sesi.map((d, i) => `<span>${i + 1}. ${escapeHtml(formatSessionDate(d))}</span>`).join('')}
      </div>
    </div>` : ''}

    <div style="display:flex; justify-content:space-between; font-size:11px; margin-top:24px;">
      <div style="text-align:center; width:160px;">Pasien,<br><br><br>( ${escapeHtml(rec.nama_pasien)} )</div>
      <div style="text-align:center; width:160px;">Terapis / Sinshe,<br><br><br>( ${escapeHtml(rec.terapis || 'Rumah Sehat NBC')} )</div>
    </div>
  `;
  $('print-title').textContent = 'Detail & Cetak Resume Medis';
  $('print-content').innerHTML = html;
  openModal('print-area');
}

// ---------------- Lembar Data Pasien (LDP): versi kertas RM, A5 bolak-balik ----------------
// Isi & urutannya mengikuti formulir RM. Mizaj dan prognosis harus sama dengan index.html (dijaga tests/ldp.test.js).
const LDP_MIZAJ = ['Panas - Kering', 'Panas - Lembap', 'Dingin - Lembap', 'Dingin - Kering', 'Seimbang'];
const LDP_PROGNOSIS = ['Baik', 'Cenderung Baik', 'Meragukan', 'Cenderung Buruk'];

function umurTahun(lahir, pada) {
  const a = toInputDate(lahir);
  const b = pada || todayISO();
  if (!a || a > b) return '';
  return String(Number(b.slice(0, 4)) - Number(a.slice(0, 4)) - (b.slice(5) < a.slice(5) ? 1 : 0));
}

// d = {} → lembar kosong untuk cadangan
function ldpHtml(d = {}) {
  const isi = (label, nilai, grow = 1) => `<div class="f" style="flex:${grow}"><b>${label}</b><span class="g">${escapeHtml(nilai || '')}</span></div>`;
  const baris = (...x) => `<div class="r">${x.join('')}</div>`;
  const kotak = list => list.map(x => `<span class="k"><i></i>${escapeHtml(x)}</span>`).join('');
  // Ruang tulis tangan: isi cetakan (bila ada) lalu garis-garis kosong
  const tulis = (label, garis, nilai = '') => `<div class="t" style="flex:${garis} 1 auto"><b>${label}</b>${nilai ? `<p>${escapeHtml(nilai)}</p>` : ''}${'<div class="l"></div>'.repeat(garis)}</div>`;
  const tanggal = d.tanggal ? formatDateId(d.tanggal) : '';
  const jk = d.jk === 'L' ? 'Laki-laki' : d.jk === 'P' ? 'Perempuan' : '';
  return `<style>
    .ldp { margin:0 !important; overflow-x:auto; color:#000; font-size:8.5pt; line-height:1.25; }
    .ldp .hal { width:132mm; height:192mm; margin:0 auto 6mm; display:flex; flex-direction:column; gap:1.6mm; }
    .ldp .kop { display:flex; justify-content:space-between; align-items:flex-end; border-bottom:.5mm solid #000; padding-bottom:1mm; }
    .ldp .kop h2 { font-size:12pt; font-weight:700; margin:0; } .ldp .kop p { font-size:7pt; margin:0; }
    .ldp .r { display:flex; gap:3mm; } .ldp .f { display:flex; gap:1.5mm; align-items:flex-end; min-height:5.6mm; min-width:0; }
    .ldp .f b { white-space:nowrap; } .ldp .g { flex:1; min-width:0; min-height:4mm; border-bottom:.2mm solid #000; overflow-wrap:anywhere; font-size:var(--isi, 8.5pt); }
    .ldp .s { font-size:8pt; font-weight:700; text-transform:uppercase; border-top:.3mm solid #000; padding-top:1mm; }
    .ldp .t { display:flex; flex-direction:column; } .ldp .t p { margin:0; font-size:var(--isi, 8pt); overflow-wrap:anywhere; }
    .ldp .l { flex:1 1 0; min-height:4.5mm; border-bottom:.2mm dotted #000; }
    .ldp .p { display:flex; flex-wrap:wrap; gap:1.2mm 2.6mm; align-items:center; font-size:8pt; } .ldp .k { white-space:nowrap; }
    .ldp .k i { display:inline-block; width:3mm; height:3mm; border:.3mm solid #000; margin-right:1.2mm; vertical-align:-.4mm; }
    .ldp .tin { display:grid; grid-template-columns:repeat(3, auto); gap:2mm 3mm; }
    .ldp table { width:100%; border-collapse:collapse; table-layout:fixed; font-size:7.5pt; text-align:center; } .ldp td { border:.3mm solid #000; padding:.6mm; } .ldp .paraf td { height:15mm; }
    @media print { @page { size:A5 portrait; margin:8mm; }
      #print-area > div { max-width:none !important; margin:0 !important; padding:0 !important; border:none !important; box-shadow:none !important; border-radius:0 !important; }
      .ldp { overflow:visible; } .ldp .hal { margin:0; break-inside:avoid; } .ldp .hal + .hal { break-before:page; } }
  </style>
  <div class="ldp">
    <div class="hal">
      <div class="kop"><div><h2>RUMAH SEHAT NBC</h2><p>Jl. Raya Serang Cibarusah, Serang Baru, Bekasi</p></div><strong>LEMBAR DATA PASIEN (LDP)</strong></div>
      ${baris(isi('No. RM', d.no_rm, 1.2), isi('Tanggal', tanggal, 1.4), isi('No. Urut', d.urut))}
      ${isi('Nama', d.nama, 'none')}
      ${baris(jk ? isi('JK', jk, 1.2) : `<div class="f" style="flex:1.2"><b>JK</b><span>L / P</span></div>`, isi('Umur', d.umur ? `${d.umur} tahun` : ''), isi('WA', d.no_wa, 1.8))}
      ${isi('Alergi / Kontraindikasi', d.alergi, 'none')}
      <div class="p"><b>Kategori</b>${kotak(['Perawatan', 'Pengobatan'])}<span>Sesi ke ______ dari ______</span></div>
      ${isi('Tindakan yang diinginkan', d.tindakan, 'none')}
      <div class="s">Pemeriksaan Awal</div>
      ${baris(isi('Tensi', ''), isi('Nadi', ''), isi('Hb', ''))}
      ${baris(isi('Gula', ''), '<span style="align-self:flex-end">Sewaktu / Puasa / 2 jam PP</span>', isi('As. Urat', ''), isi('Kolest.', ''))}
      ${isi('Diagnosa dokter', '', 'none')}
      ${tulis('Keluhan utama &amp; lama keluhan', d.keluhan ? 1 : 2, d.keluhan)}
      <div class="s">Pemeriksaan TCM</div>
      ${tulis('Wang (lidah &amp; raut muka)', 2)}
      ${tulis('Wen (suara &amp; aroma)', 1)}
      ${tulis('Wen (anamnesis: panas/dingin, tidur, BAB/BAK)', 2)}
      ${tulis('Qie (nadi &amp; palpasi)', 1)}
      ${tulis('Diferensiasi sindrom', 1)}
      <div class="p"><b>Mizaj</b>${kotak(LDP_MIZAJ)}</div>
      <div class="p"><b>Prognosis</b>${kotak(LDP_PROGNOSIS)}</div>
    </div>
    <div class="hal">
      ${baris(isi('No. RM', d.no_rm), isi('Nama', d.nama, 2.6), isi('Tanggal', tanggal, 1.1))}
      <div class="s">Tindakan Terapi (maksimal 2)</div>
      <div class="tin">${kotak(LAYANAN)}</div>
      ${tulis('Titik terapi (tulis kodenya)', 5)}
      ${tulis('Resep herbal / Thibun Nabawi', 5)}
      ${tulis('Anjuran pola makan, istirahat &amp; edukasi', 4)}
      ${isi('Kontrol berikutnya', '', 'none')}
      <table>
        <tr><td rowspan="2">Paraf Terapis Konsultasi</td><td colspan="2">Paraf Terapis Tindakan</td><td rowspan="2">Steril</td><td colspan="2">Paraf Admin</td></tr>
        <tr><td>1</td><td>2</td><td>Daftar</td><td>Selesai</td></tr>
        <tr class="paraf">${'<td></td>'.repeat(6)}</tr>
      </table>
    </div>
  </div>`;
}

// Data yang dicetak di LDP. records = semua RM pasien, atau null bila akun tidak boleh melihat RM.
// Keluhan & tindakan dari registrasi hanya untuk kunjungan pertama; sesudah itu sudah tidak berlaku.
function ldpData(p, visit, urut, records) {
  const rec = records && visit && visit.record_id ? records.find(r => String(r.id) === String(visit.record_id)) : null;
  const pertama = !!records && !records.some(r => r !== rec);
  const tanggal = visit ? visit.tanggal : '';
  return {
    no_rm: p.no_rm, nama: p.nama, jk: p.jenis_kelamin, umur: umurTahun(p.tgl_lahir, tanggal), no_wa: p.no_wa,
    alergi: p.riwayat_alergi, tanggal, urut: urut ? String(urut) : '',
    keluhan: (rec && rec.keluhan_utama) || (pertama ? p.keluhan_utama : ''),
    tindakan: pertama ? p.tindakan_diinginkan : ''
  };
}

function showLdp(data) {
  $('print-title').textContent = 'Cetak LDP (A5 bolak-balik)';
  $('print-content').innerHTML = ldpHtml(data);
  openModal('print-area');
  // Isian sangat panjang (alergi, keluhan): hurufnya dikecilkan sampai muat, tidak pernah dipotong
  $('print-content').querySelectorAll('.hal').forEach(hal => {
    for (let pt = 8; pt >= 5 && hal.scrollHeight > hal.clientHeight; pt -= 0.5) hal.style.setProperty('--isi', `${pt}pt`);
  });
}

// Dari kartu antrean (visitId) atau kartu pasien; kartu pasien memakai kunjungan hari ini bila ada
async function openLdp(patientId, visitId, btn) {
  const user = state.user;
  const visit = visitId ? findVisit(visitId)
    : state.visits.filter(v => String(v.patient_id) === String(patientId) && v.tanggal === todayISO()).pop();
  // Dihitung sekarang: papan dimuat ulang berkala, daftarnya bisa berganti selama menunggu
  const urut = Math.max(state.visits.indexOf(visit), state.visitHistory.indexOf(visit)) + 1;
  const pid = String(visit ? visit.patient_id : patientId);
  setLoadingButton(btn, true, 'Membuka...');
  try {
    let p = state.patients.find(x => String(x.id) === pid);
    const [recRes, patRes] = await Promise.all([
      can('lihat_rm') ? apiGet({ action: 'list_records', patient_id: pid }) : null,
      p ? null : apiGet({ action: 'list_patients', q: visit ? visit.no_rm : '' })
    ]);
    if (state.user !== user) return; // sudah keluar / ganti akun
    [recRes, patRes].forEach(r => { if (r && !r.ok) throw new Error(r.error || 'Gagal memuat data pasien.'); });
    if (!p) p = (patRes.data || []).find(x => String(x.id) === pid);
    if (!p) throw new Error('Data pasien tidak ditemukan.');
    showLdp(ldpData(p, visit, urut, recRes && recRes.data));
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoadingButton(btn, false);
  }
}

// ---------------- Mode Edit Rekam Medis ----------------
const RECORD_FIELD_INPUTS = {
  tanggal_kunjungan: 'rec-tanggal',
  terapis: 'rec-terapis',
  vital_tensi: 'rec-tensi',
  vital_nadi_bpm: 'rec-bpm',
  diagnosa_dokter: 'rec-diagnosa-dokter',
  keluhan_utama: 'rec-keluhan',
  tcm_wang_lidah: 'rec-wang-lidah',
  tcm_wen_suara: 'rec-wen-suara',
  tcm_wen_tanya: 'rec-wen-tanya',
  tcm_qie_nadi: 'rec-qie-nadi',
  tcm_diferensiasi_sindrom: 'rec-sindrom',
  thibun_mizaj: 'rec-mizaj',
  prognosis: 'rec-prognosis',
  titik_terapi: 'rec-titik',
  resep_herbal: 'rec-herbal',
  anjuran_edukasi: 'rec-anjuran',
  jadwal_kontrol: 'rec-kontrol',
  lab_gula_darah: 'rec-gula',
  lab_gula_jenis: 'rec-gula-jenis',
  lab_asam_urat: 'rec-asam-urat',
  lab_kolesterol: 'rec-kolesterol',
  lab_hemoglobin: 'rec-hb'
};
const DATE_FIELDS = ['tanggal_kunjungan', 'jadwal_kontrol'];
const LEGACY_PATIENT_OPTION = '__tanpa_id__';

function setRecordFormMode(isEdit) {
  $('rec-form-title').textContent = isEdit ? 'Edit Rekam Medis Pasien' : 'Input Rekam Medis Pasien';
  const submitText = isEdit ? 'Simpan Perubahan' : 'Simpan Rekam Medis';
  // origText juga diubah karena setLoadingButton() memulihkan teks dari sana
  $('btn-submit-record').textContent = submitText;
  $('btn-submit-record').dataset.origText = submitText;
  $('btn-cancel-edit-record').textContent = 'Batal Edit';
  $('btn-cancel-edit-record').classList.toggle('hidden', !isEdit);
  applyRecordAccess();
  // RM lama tanpa kategori tetap boleh diedit
  document.querySelectorAll('input[name="rec-kategori"]').forEach(el => { el.required = !isEdit; });
}

function startEditRecord(recId) {
  const rec = state.records.find(r => String(r.id) === String(recId));
  if (!rec) return;
  const form = $('form-record');
  form.reset();
  renderTerapisOptions(String(rec.terapis ?? ''));
  $('rec-terapis').required = !!rec.terapis; // RM lama tanpa terapis tetap bisa diperbaiki
  Object.entries(RECORD_FIELD_INPUTS).forEach(([field, inputId]) => {
    const val = rec[field];
    $(inputId).value = DATE_FIELDS.includes(field) ? toInputDate(val) : String(val ?? '');
  });
  if (!$('rec-gula-jenis').value) $('rec-gula-jenis').value = 'sewaktu';
  clearProgramForm();
  fillProgramForm(rec);
  const tindakan = tindakanList(rec);
  state.oldLayanan = tindakan.some(t => t.terapis) ? '' : tindakan.map(t => t.jenis).join(', ');
  renderTindakanForm(tindakan);
  // Pasien rekam medis ini mungkin tidak ada di daftar (terfilter pencarian,
  // batas 200, atau data lama tanpa patient_id): sediakan opsi dari data rekam medis.
  const inList = rec.patient_id && state.patients.some(p => String(p.id) === String(rec.patient_id));
  state.editingRecordPatient = inList ? null : {
    id: rec.patient_id || LEGACY_PATIENT_OPTION,
    legacy: !rec.patient_id,
    nama: rec.nama_pasien,
    no_rm: rec.no_rm,
    no_wa: rec.no_wa,
    riwayat_alergi: ''
  };
  renderPatientOptions(rec.patient_id || LEGACY_PATIENT_OPTION);
  state.editingRecordId = rec.id;
  state.recordVisit = null;
  setRecordFormMode(true);
  switchTab('input');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetRecordForm() {
  $('form-record').reset();
  $('rec-terapis').required = true;
  $('rec-patient-select').value = ''; // input tersembunyi tidak ikut form.reset()
  closePatientResults();
  clearProgramForm();
  state.oldLayanan = '';
  renderTindakanForm([]);
  $('rec-tanggal').value = todayISO();
  state.editingRecordId = null;
  state.editingRecordPatient = null;
  state.recordVisit = null;
  setRecordFormMode(false);
  renderPatientOptions();
  renderTerapisOptions(defaultTerapisName());
}

// ---------------- Mode Edit Pasien ----------------
function setPatientFormMode(isEdit) {
  $('modal-patient-title').textContent = isEdit ? 'Edit Data Pasien' : 'Registrasi Pasien Baru';
  const submitText = isEdit ? 'Simpan Perubahan' : 'Simpan Pasien';
  $('btn-submit-patient').textContent = submitText;
  $('btn-submit-patient').dataset.origText = submitText;
  $('pat-rm').disabled = isEdit;
  $('pat-rm-hint').textContent = isEdit
    ? 'Nomor RM tidak bisa diubah.'
    : 'Kosongkan bila ingin nomor otomatis (nomor terbesar + 1).';
}

function fillPatientTindakan(nilai = '') {
  $('pat-tindakan').innerHTML = tindakanOptions([TINDAKAN_KONSULTASI, ...LAYANAN], nilai);
  $('pat-tindakan').value = nilai;
}

// Buka modal pasien dalam mode tambah (form bersih)
// fromVisit === true hanya dari modal "Pasien Datang" (listener lain mengirim objek event)
function openNewPatientModal(fromVisit) {
  $('form-patient').reset();
  fillPatientTindakan();
  state.editingPatientId = null;
  state.visitAfterPatient = fromVisit === true;
  state.bookingAfterPatient = null;
  setPatientFormMode(false);
  openModal('modal-patient');
}

function startEditPatient(patId) {
  const p = state.patients.find(x => String(x.id) === String(patId));
  if (!p) return;
  state.visitAfterPatient = false;
  state.bookingAfterPatient = null;
  $('form-patient').reset();
  $('pat-rm').value = p.no_rm || '';
  $('pat-nama').value = p.nama || '';
  $('pat-wa').value = p.no_wa || '';
  $('pat-jk').value = p.jenis_kelamin === 'P' ? 'P' : 'L';
  $('pat-lahir').value = toInputDate(p.tgl_lahir);
  $('pat-alamat').value = p.alamat || '';
  $('pat-keluhan').value = p.keluhan_utama || '';
  fillPatientTindakan(p.tindakan_diinginkan || '');
  $('pat-alergi').value = p.riwayat_alergi || '';
  state.editingPatientId = p.id;
  setPatientFormMode(true);
  openModal('modal-patient');
}

// ---------------- Kelola Pengguna (khusus admin) ----------------
async function loadUsers() {
  try {
    const res = await apiGet({ action: 'list_users' });
    if (!res.ok) throw new Error(res.error || 'Gagal memuat pengguna.');
    state.users = res.data || [];
    state.levels = res.levels || [];
    renderUsers();
    renderAccess();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderUsers() {
  const list = $('users-list');
  if (!state.users.length) {
    list.innerHTML = '<p class="md:col-span-2 bg-white rounded-xl border border-slate-200 p-6 text-center text-sm text-slate-400">Belum ada pengguna.</p>';
    return;
  }
  list.innerHTML = state.users.map(u => {
    const isSelf = state.user && String(state.user.id) === String(u.id);
    const roleBadge = u.role !== 'terapis'
      ? `<span class="text-mini font-semibold bg-yellow-50 text-amber-800 border border-yellow-300 rounded px-2 py-0.5">${escapeHtml(levelName(u))}</span>`
      : '<span class="text-mini font-semibold bg-green-50 text-nbc-green border border-green-200 rounded px-2 py-0.5">Terapis</span>';
    const statusBadge = u.aktif
      ? ''
      : '<span class="text-mini font-semibold bg-red-50 text-nbc-red border border-red-200 rounded px-2 py-0.5">Nonaktif</span>';
    return `
      <div class="bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between gap-3 ${u.aktif ? '' : 'opacity-70'}">
        <div>
          <div class="flex items-start justify-between gap-2">
            <h3 class="font-bold text-slate-900 text-sm">${escapeHtml(u.nama)}${isSelf ? ' <span class="text-xs font-normal text-slate-500">(Anda)</span>' : ''}</h3>
            <div class="flex gap-1.5">${roleBadge}${statusBadge}</div>
          </div>
          ${u.role === 'administrator' ? '' : `<p class="text-xs text-slate-700 mt-1">No. ID: ${u.no_id ? `<span class="font-semibold">${escapeHtml(u.no_id)}</span>` : '<span class="text-slate-400">belum diisi</span>'}</p>`}
          <p class="text-xs text-slate-500 mt-1">@${escapeHtml(u.username)} • ${u.jenis === 'freelance' ? 'Freelance' : 'Tetap'}${u.no_wa ? ` • WA: ${escapeHtml(u.no_wa)}` : ''}</p>
          <p class="text-xs text-slate-500 mt-0.5">${u.tampil_terapis ? 'Muncul di daftar terapis' : 'Tidak muncul di daftar terapis'}</p>
        </div>
        <div class="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button type="button" data-action="edit-user" data-id="${escapeHtml(u.id)}" class="px-3 py-1.5 rounded-lg border border-nbc-green text-nbc-green text-xs font-semibold hover:bg-green-50">Edit</button>
          <button type="button" data-action="user-access" data-id="${escapeHtml(u.role)}" class="px-3 py-1.5 rounded-lg border border-nbc-green text-nbc-green text-xs font-semibold hover:bg-green-50">Hak Akses</button>
          <button type="button" data-action="reset-pin" data-id="${escapeHtml(u.id)}" class="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50">Reset PIN</button>
          <button type="button" data-action="toggle-user" data-id="${escapeHtml(u.id)}" class="px-3 py-1.5 rounded-lg border ${u.aktif ? 'border-red-200 text-nbc-red hover:bg-red-50' : 'border-green-200 text-nbc-green hover:bg-green-50'} text-xs font-semibold">${u.aktif ? 'Nonaktifkan' : 'Aktifkan'}</button>
        </div>
      </div>`;
  }).join('');
}

// ---------------- Hak Akses (per level) ----------------
function accessLevel() {
  return state.levels.find(l => l.id === state.accessLevelId) || null;
}

function levelMembers(id) {
  return state.users.filter(u => u.role === id);
}

function levelOptions(selected) {
  return state.levels.map(l => `<option value="${escapeHtml(l.id)}" ${l.id === selected ? 'selected' : ''}>${escapeHtml(l.nama)}</option>`).join('');
}

function renderAccess() {
  if (!accessLevel() && state.levels.length) {
    state.accessLevelId = 'admin';
    state.accessDraft = null;
  }
  const l = accessLevel();
  $('level-list').innerHTML = state.levels.map(x => `
    <button type="button" data-action="level-pick" data-id="${escapeHtml(x.id)}" aria-pressed="${x === l}" class="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm text-left transition ${x === l ? 'bg-nbc-green text-white font-bold' : 'text-slate-700 hover:bg-slate-50'}">
      <span class="min-w-0 break-words">${escapeHtml(x.nama)}</span><span class="shrink-0 text-xs font-normal">${levelMembers(x.id).length} orang</span>
    </button>`).join('') || '<p class="p-3 text-xs text-slate-400">Memuat level...</p>';
  $('form-access').classList.toggle('hidden', !l);
  $('level-members-box').classList.toggle('hidden', !l);
  if (!l) return;
  const full = l.id === 'administrator';
  $('access-title').textContent = `Hak akses: ${l.nama}`;
  $('access-note').textContent = full
    ? 'Administrator selalu punya semua hak, termasuk menu Pengaturan. Level ini tidak bisa diubah.'
    : `Berlaku untuk semua anggota level ini.${l.bawaan ? ` Jadwal kerja: ${KELOMPOK_LABEL[l.kelompok]}.` : ''}`;
  $('access-custom').classList.toggle('hidden', l.bawaan);
  const d = state.accessDraft || { hak: l.hak, nama: l.nama, kelompok: l.kelompok };
  $('access-nama').value = d.nama;
  $('access-nama').required = !l.bawaan;
  $('access-kelompok').value = d.kelompok;
  $('access-list').innerHTML = HAK_GRUP.map(([judul, keys]) => `
    <fieldset class="space-y-2"><legend class="text-xs font-bold text-slate-700 mb-2">${judul}</legend>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">${keys.map(k => `
        <label class="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-800 ${full ? 'bg-slate-50' : 'hover:border-nbc-green cursor-pointer'}">
          <input type="checkbox" name="hak" value="${k}" class="h-4 w-4 shrink-0 accent-nbc-green" ${full || d.hak.includes(k) ? 'checked' : ''} ${full ? 'disabled' : ''}>
          <span>${escapeHtml(HAK[k])}</span></label>`).join('')}</div>
    </fieldset>`).join('');
  $('access-actions').classList.toggle('hidden', full);
  $('btn-access-default').classList.toggle('hidden', !l.bawaan);
  $('btn-level-delete').classList.toggle('hidden', l.bawaan);
  $('access-unsaved').classList.toggle('hidden', !state.accessDraft);

  const members = levelMembers(l.id);
  $('level-members').innerHTML = members.map(u =>
    `<span class="px-2.5 py-1 rounded-full border border-slate-200 bg-slate-50 text-xs text-slate-700">${escapeHtml(u.nama)}${u.aktif ? '' : ' (nonaktif)'}</span>`).join('') ||
    '<p class="text-xs text-slate-400">Belum ada anggota.</p>';
  const others = state.users.filter(u => u.role !== l.id);
  $('level-add-user').innerHTML = '<option value="">-- Pilih user --</option>' + others.map(u =>
    `<option value="${escapeHtml(u.id)}">${escapeHtml(u.nama)} (sekarang ${escapeHtml(levelName(u))})</option>`).join('');
}

// Simpan isian yang belum disimpan agar tidak hilang saat layar digambar ulang
function captureAccessDraft(hak) {
  const l = accessLevel();
  if (!l || l.id === 'administrator') return;
  state.accessDraft = {
    hak: hak || [...document.querySelectorAll('input[name="hak"]:checked')].map(el => el.value),
    nama: $('access-nama').value,
    kelompok: $('access-kelompok').value
  };
  $('access-unsaved').classList.remove('hidden');
}

function handleAccessChange(e) {
  if (e.target.name !== 'hak') return captureAccessDraft();
  const before = [...document.querySelectorAll('input[name="hak"]:checked')].map(el => el.value).filter(k => k !== e.target.value);
  const hak = toggleHak(e.target.checked ? before : [...before, e.target.value], e.target.value, e.target.checked);
  document.querySelectorAll('input[name="hak"]').forEach(el => { el.checked = hak.includes(el.value); });
  captureAccessDraft(hak);
}

async function pickLevel(id) {
  if (id !== state.accessLevelId && state.accessDraft && !await tanyaUser({
    jenis: 'peringatan', judul: 'Perubahan belum disimpan', isi: 'Perubahan hak akses akan hilang bila ditinggalkan.', ya: 'Tinggalkan', tidak: 'Kembali'
  })) return false;
  if (id !== state.accessLevelId) state.accessDraft = null;
  state.accessLevelId = id;
  renderAccess();
  return true;
}

async function runLevelAction(btn, loadingText, fn) {
  setLoadingButton(btn, true, loadingText);
  try {
    await fn();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoadingButton(btn, false);
  }
}

function handleAccessSubmit(e) {
  e.preventDefault();
  const l = accessLevel();
  if (!l) return;
  captureAccessDraft();
  runLevelAction($('btn-access-save'), 'Menyimpan...', async () => {
    const res = await apiPost({ action: 'update_level', id: l.id, data: state.accessDraft });
    if (!res.ok) throw new Error(res.error || 'Gagal menyimpan hak akses.');
    state.accessDraft = null;
    showToast(`Hak akses level ${res.data.nama} disimpan.`);
    await loadUsers();
  });
}

function openLevelModal() {
  $('form-level').reset();
  $('level-salin').innerHTML = levelOptions(state.accessLevelId === 'administrator' ? 'admin' : state.accessLevelId);
  openModal('modal-level');
  $('level-nama').focus();
}

function handleLevelSubmit(e) {
  e.preventDefault();
  const from = state.levels.find(l => l.id === $('level-salin').value);
  runLevelAction($('btn-level-save'), 'Menyimpan...', async () => {
    const res = await apiPost({ action: 'create_level', data: {
      nama: $('level-nama').value.trim(), kelompok: $('level-kelompok').value, hak: from ? from.hak : []
    } });
    if (!res.ok) throw new Error(res.error || 'Gagal menambah level.');
    closeModal('modal-level');
    state.accessDraft = null;
    state.accessLevelId = res.data.id;
    showToast(`Level ${res.data.nama} ditambahkan. Atur centangnya, lalu masukkan user.`);
    await loadUsers();
  });
}

async function handleLevelDelete() {
  const l = accessLevel();
  if (!l || !await tanyaUser({ jenis: 'bahaya', judul: `Hapus level ${l.nama}?`, ya: 'Ya, hapus' })) return;
  runLevelAction($('btn-level-delete'), 'Menghapus...', async () => {
    const res = await apiPost({ action: 'delete_level', id: l.id });
    if (!res.ok) throw new Error(res.error || 'Gagal menghapus level.');
    state.accessDraft = null;
    state.accessLevelId = 'admin';
    showToast(`Level ${l.nama} dihapus.`);
    await loadUsers();
  });
}

async function handleLevelAddUser() {
  const l = accessLevel();
  const u = state.users.find(x => String(x.id) === $('level-add-user').value);
  if (!l) return;
  if (!u) return showToast('Pilih user terlebih dahulu.', 'warning');
  const jadiAdministrator = l.id === 'administrator';
  if (!await tanyaUser({
    jenis: jadiAdministrator ? 'peringatan' : 'tanya', judul: `Pindahkan ${u.nama}?`, ya: 'Ya, pindahkan',
    isi: `Dari level ${levelName(u)} ke ${l.nama}.${jadiAdministrator ? ' Ia akan bisa mengatur semuanya, termasuk akun lain.' : ''}`
  })) return;
  runLevelAction($('btn-level-add-user'), 'Memindahkan...', async () => {
    const res = await apiPost({ action: 'update_user', id: u.id, data: { role: l.id } });
    if (!res.ok) throw new Error(res.error || 'Gagal memindahkan user.');
    showToast(`${u.nama} kini di level ${l.nama}.`);
    if (applyOwnProfile(res.data)) return refreshAll();
    await loadUsers();
  });
}

// Akun yang diubah adalah akun sendiri: perbarui sesi. true = kini bukan Administrator lagi.
function applyOwnProfile(profile) {
  if (!state.user || String(state.user.id) !== String(profile.id)) return false;
  saveSession(getConfig().token, profile);
  applyRole();
  return !isAdministrator();
}

// Administrator tidak memakai nomor ID
function syncUserNoId() {
  $('user-noid-wrap').classList.toggle('hidden', $('user-role').value === 'administrator');
}

// Tanggal mulai dihitung upahnya, hanya untuk freelance
function syncUserSejak() {
  $('user-sejak-wrap').classList.toggle('hidden', $('user-jenis').value !== 'freelance');
}

function openUserModal(userId = null) {
  const u = userId ? state.users.find(x => String(x.id) === String(userId)) : null;
  $('form-user').reset();
  state.editingUserId = u ? u.id : null;
  $('modal-user-title').textContent = u ? 'Edit Pengguna' : 'Pengguna Baru';
  const submitText = u ? 'Simpan Perubahan' : 'Simpan Pengguna';
  $('btn-submit-user').textContent = submitText;
  $('btn-submit-user').dataset.origText = submitText;
  // PIN hanya diisi saat membuat akun; perubahan PIN lewat tombol Reset PIN
  $('user-pin-wrap').classList.toggle('hidden', !!u);
  $('user-pin').required = !u;
  $('user-nama').value = u ? u.nama : '';
  $('user-username').value = u ? u.username : '';
  $('user-role').innerHTML = levelOptions(u ? u.role : 'terapis');
  $('user-role').value = u ? u.role : 'terapis';
  $('user-noid').value = u ? u.no_id || '' : '';
  syncUserNoId();
  $('user-jenis').value = u ? (u.jenis === 'freelance' ? 'freelance' : 'tetap') : 'tetap';
  $('user-sejak').value = u ? toInputDate(u.freelance_sejak) : '';
  syncUserSejak();
  $('user-wa').value = u ? u.no_wa : '';
  $('user-tampil').checked = u ? !!u.tampil_terapis : true;
  openModal('modal-user');
}

async function handleUserSubmit(e) {
  e.preventDefault();
  const btn = $('btn-submit-user');
  setLoadingButton(btn, true, 'Menyimpan...');
  try {
    const data = {
      nama: $('user-nama').value.trim(),
      username: $('user-username').value.trim().toLowerCase(),
      role: $('user-role').value,
      no_id: $('user-role').value === 'administrator' ? '' : $('user-noid').value.trim(),
      jenis: $('user-jenis').value,
      freelance_sejak: $('user-jenis').value === 'freelance' ? $('user-sejak').value : '',
      no_wa: $('user-wa').value.trim(),
      tampil_terapis: $('user-tampil').checked
    };
    const editingId = state.editingUserId;
    let res;
    if (editingId) {
      res = await apiPost({ action: 'update_user', id: editingId, data });
    } else {
      data.pin = $('user-pin').value.trim();
      res = await apiPost({ action: 'create_user', data });
    }
    if (!res.ok) throw new Error(res.error || 'Gagal menyimpan pengguna.');
    const turun = !!editingId && applyOwnProfile(res.data);
    closeModal('modal-user');
    showToast(editingId ? 'Data pengguna diperbarui.' : `Pengguna ${res.data.nama} ditambahkan.`);
    if (turun) { // menurunkan level akunnya sendiri
      await refreshAll();
      return;
    }
    await loadUsers();
    await loadTerapis();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoadingButton(btn, false);
  }
}

async function handleResetPin(userId) {
  const u = state.users.find(x => String(x.id) === String(userId));
  if (!u) return;
  const pin = await tanyaUser({
    judul: `Ganti PIN ${u.nama}`, ya: 'Simpan PIN',
    input: { label: 'PIN baru (6 digit angka)', angka: true, maks: 6, periksa: v => (/^\d{6}$/.test(v) ? '' : 'PIN harus 6 digit angka.') }
  });
  if (pin === null) return;
  try {
    const res = await apiPost({ action: 'reset_pin', id: u.id, pin });
    if (!res.ok) throw new Error(res.error || 'Gagal mereset PIN.');
    showToast(`PIN ${u.nama} sudah diganti. Beritahukan PIN baru secara langsung.`);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleToggleUser(userId) {
  const u = state.users.find(x => String(x.id) === String(userId));
  if (!u) return;
  const next = !u.aktif;
  if (!await tanyaUser(next
    ? { judul: `Aktifkan kembali akun ${u.nama}?`, ya: 'Ya, aktifkan' }
    : { jenis: 'bahaya', judul: `Nonaktifkan akun ${u.nama}?`, isi: 'Ia tidak bisa masuk lagi dan langsung keluar dari semua perangkat.', ya: 'Ya, nonaktifkan' }
  )) return;
  try {
    const res = await apiPost({ action: 'update_user', id: u.id, data: { aktif: next } });
    if (!res.ok) throw new Error(res.error || 'Gagal mengubah status akun.');
    showToast(next ? 'Akun diaktifkan.' : 'Akun dinonaktifkan.');
    await loadUsers();
    await loadTerapis();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ---------------- Dropdown Terapis ----------------
async function loadTerapis() {
  try {
    const res = await apiGet({ action: 'list_terapis' });
    if (!res.ok) throw new Error(res.error || 'Gagal memuat daftar terapis.');
    state.terapis = res.data || [];
    syncTerapisOptions();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// Nama terapis untuk pengguna yang sedang masuk ('' bila ia tidak ada di daftar terapis)
function defaultTerapisName() {
  const u = state.user;
  const t = u && state.terapis.find(x => String(x.id) === String(u.id));
  return t ? t.nama : '';
}

// Isi ulang dropdown. Nama yang tidak ada di daftar (mis. RM lama, terapis
// nonaktif) tetap ditampilkan sebagai opsi agar tidak hilang saat edit.
function renderTerapisOptions(selected, sel = $('rec-terapis')) {
  const want = String(selected ?? sel.value ?? '');
  const options = state.terapis.map(t => ({ nama: t.nama, note: t.jenis === 'freelance' ? ' (Freelance)' : '' }));
  if (want && !options.some(o => o.nama === want)) {
    options.unshift({ nama: want, note: ' (di luar daftar terapis)' });
  }
  sel.innerHTML = '<option value="">-- Pilih terapis --</option>' + options.map(o =>
    `<option value="${escapeHtml(o.nama)}">${escapeHtml(o.nama)}${escapeHtml(o.note)}</option>`
  ).join('');
  sel.value = want;
}

// Setelah daftar dimuat: pertahankan pilihan saat edit, isi otomatis saat form baru kosong
function syncTerapisOptions() {
  const current = $('rec-terapis').value;
  renderTerapisOptions(state.editingRecordId ? current : (current || defaultTerapisName()));
  [1, 2].forEach(n => renderTerapisOptions(undefined, $(`rec-tindakan-terapis-${n}`)));
}

// ---------------- Antrean Hari Ini (tampilan) ----------------
const VISIT_COLUMN_CLASS = {
  registrasi: 'border-t-nbc-yellow',
  konsultasi: 'border-t-nbc-green',
  terapi: 'border-t-nbc-dark',
  selesai: 'border-t-slate-400'
};

function currentTab() {
  const btn = document.querySelector('.tab-btn.tab-active');
  return btn ? btn.dataset.tab : '';
}

function findVisit(id) {
  return [...(state.visitDate ? state.visitHistory : state.visits), ...state.belumSelesai].find(v => String(v.id) === String(id));
}

function setVisitMessage(msg) {
  const box = $('visit-message');
  box.textContent = msg || '';
  box.classList.toggle('hidden', !msg);
}

// Untuk kunjungan yang belum punya RM
function isiRmButton(v) {
  const dulu = needsDataAwal(v);
  if (!can('rm_awal')) return dulu ? '<span class="px-2 py-1 rounded-md text-mini font-semibold text-yellow-900 bg-yellow-50">Menunggu data awal RM</span>' : '';
  const style = dulu ? 'bg-nbc-green text-white hover:bg-nbc-dark' : 'border border-nbc-green text-nbc-green hover:bg-green-50';
  return `<button type="button" data-action="visit-record" data-id="${escapeHtml(v.id)}" class="px-2 py-1 rounded-md text-mini font-semibold transition ${style}">${canClinical() ? 'Isi RM' : 'Isi data awal RM'}</button>`;
}

// Tombol ke tahap berikutnya, atau keterangan apa yang ditunggu
function lanjutButton(v) {
  const { next } = visitNeighbors(v.status);
  if (!next || needsDataAwal(v)) return '';
  if (next === 'terapi' && (!can('rm_tindakan') || !rmLengkap(v))) {
    return can('rm_tindakan') ? '' : `<span class="px-2 py-1 rounded-md text-mini font-semibold text-yellow-900 bg-yellow-50">Menunggu ${rmLengkap(v) ? 'Terapis' : 'Terapis melengkapi RM'}</span>`;
  }
  if (!can(next === 'selesai' ? 'selesai' : 'antrean')) return '';
  return `<button type="button" data-action="visit-move" data-id="${escapeHtml(v.id)}" data-to="${next}" class="px-2 py-1 rounded-md text-mini font-semibold transition bg-nbc-green text-white hover:bg-nbc-dark">${escapeHtml(VISIT_LABEL[next])} →</button>`;
}

function renderVisitCard(v) {
  const { prev } = visitNeighbors(v.status);
  const id = escapeHtml(v.id);
  const info = [v.no_rm, `datang ${formatTimeId(v.jam_registrasi || v.created_at)}`].filter(Boolean);
  const petugas = [v.oleh_registrasi ? `Registrasi: ${v.oleh_registrasi}` : '',
    v.terapis ? `Konsultasi: ${v.terapis}` : '',
    ...(v.tindakan || []).map(t => `${t.jenis}${t.terapis ? `: ${t.terapis}` : ''}`),
    v.status === 'selesai' && v.oleh_selesai ? `Selesai: ${[v.oleh_selesai, formatTimeId(v.jam_selesai)].filter(Boolean).join(', ')}` : ''
  ].filter(Boolean);
  const btnBase = 'px-2 py-1 rounded-md text-mini font-semibold transition';
  const buttons = [];
  const steril = sterilInfo(v);
  if (steril.items.length && !steril.belum.length) {
    const last = steril.items.map(x => x.note.jam).sort().pop();
    petugas.push(`Steril: ${[...new Set(steril.items.map(x => x.note.petugas))].join(' & ')}, ${formatTimeId(last)}`);
  }
  if (prev && can('mundur_antrean')) buttons.push(`<button type="button" data-action="visit-move" data-id="${id}" data-to="${prev}" class="${btnBase} border border-slate-300 text-slate-600 hover:bg-slate-50">← Kembali</button>`);
  buttons.push(lanjutButton(v));
  if (v.record_id) {
    if (canClinical() && v.status !== 'selesai') {
      const style = v.status === 'terapi' ? 'border border-nbc-green text-nbc-green hover:bg-green-50' : 'bg-nbc-yellow text-slate-900 hover:bg-yellow-300';
      buttons.push(`<button type="button" data-action="visit-complete" data-id="${id}" class="${btnBase} ${style}">${v.status === 'terapi' ? 'Edit RM' : 'Lengkapi RM'}</button>`);
    }
    if (can('lihat_rm')) buttons.push(`<button type="button" data-action="visit-view-record" data-id="${id}" class="${btnBase} border border-nbc-green text-nbc-green hover:bg-green-50">Lihat RM</button>`);
  } else if (v.status !== 'selesai') {
    buttons.push(isiRmButton(v));
  }
  if (v.status !== 'selesai' && can('lihat_pasien')) buttons.push(`<button type="button" data-action="visit-ldp" data-id="${id}" class="${btnBase} border border-slate-300 text-slate-600 hover:bg-slate-50">Cetak LDP</button>`);
  buttons.push(sterilButton(v));
  if (can('hapus_antrean')) buttons.push(`<button type="button" data-action="visit-delete" data-id="${id}" class="${btnBase} text-nbc-red hover:bg-red-50">Hapus</button>`);
  return `
    <div class="rounded-lg border border-slate-200 bg-white p-2.5 space-y-1.5">
      <p class="font-semibold text-sm text-slate-900 truncate">${escapeHtml(v.nama_pasien)}</p>
      <p class="text-mini text-slate-500">${info.map(escapeHtml).join(' • ')}</p>
      ${petugas.map(p => `<p class="text-mini text-slate-600">${escapeHtml(p)}</p>`).join('')}
      ${steril.wajib && steril.belum.length ? `<p class="text-mini font-semibold text-nbc-red bg-red-50 rounded px-1.5 py-1">Belum steril: ${escapeHtml(steril.belum.join(', '))}</p>` : ''}
      <div class="flex flex-wrap gap-1">${buttons.join('')}</div>
    </div>`;
}

// Mulai tahap Tindakan Terapi. Kunjungan lama (sebelum fitur ini) tidak diberi tombol.
function sterilButton(v) {
  const s = sterilInfo(v);
  if (!can('steril') || !s.items.length || !(v.status === 'terapi' || s.wajib || (v.steril || []).length)) return '';
  const style = s.wajib && s.belum.length ? 'bg-nbc-red text-white hover:bg-red-700' : 'border border-slate-300 text-slate-600 hover:bg-slate-50';
  return `<button type="button" data-action="steril-open" data-id="${escapeHtml(v.id)}" class="px-2 py-1 rounded-md text-mini font-semibold transition ${style}">Sterilisasi</button>`;
}

function renderVisits() {
  const groups = groupVisits(state.visits);
  $('visit-board').innerHTML = VISIT_STEPS.map(step => `
    <div class="rounded-lg bg-white border border-slate-200 border-t-4 ${VISIT_COLUMN_CLASS[step]} p-2 space-y-2 min-h-[6rem]">
      <p class="text-xs font-bold text-slate-700 flex items-center justify-between">
        <span>${escapeHtml(VISIT_LABEL[step])}</span>
        <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${groups[step].length}</span>
      </p>
      ${groups[step].length ? groups[step].map(renderVisitCard).join('') : '<p class="text-mini text-slate-400 text-center py-3">Kosong</p>'}
    </div>`).join('');
}

// ---- Riwayat antrean per tanggal (hanya untuk dilihat) ----
function renderVisitHistoryItem(v) {
  return `
    <div class="rounded-lg border border-slate-200 bg-white p-3 space-y-1.5">
      <div class="flex items-start justify-between gap-2">
        <p class="font-semibold text-sm text-slate-900 min-w-0 break-words">${escapeHtml(v.nama_pasien)} <span class="font-normal text-slate-500">• ${escapeHtml(v.no_rm)}</span></p>
        <span class="shrink-0 px-2 py-0.5 rounded-full text-mini font-semibold ${v.status === 'selesai' ? 'bg-green-50 text-nbc-green' : 'bg-yellow-50 text-yellow-900'}">${escapeHtml(VISIT_LABEL[v.status] || v.status)}</span>
      </div>
      ${visitTimeline(v).map(l => `<p class="text-xs text-slate-600 flex gap-2"><span class="w-10 shrink-0 text-slate-400">${escapeHtml(l.jam || '-')}</span><span class="w-20 shrink-0">${escapeHtml(l.tahap)}</span><span class="min-w-0 break-words font-medium text-slate-800">${escapeHtml(l.oleh)}</span></p>`).join('')}
      <div class="flex flex-wrap gap-1">
        ${v.record_id && can('lihat_rm') ? `<button type="button" data-action="visit-view-record" data-id="${escapeHtml(v.id)}" class="px-2 py-1 rounded-md text-mini font-semibold transition border border-nbc-green text-nbc-green hover:bg-green-50">Lihat RM</button>` : ''}
        ${sterilButton(v)}
      </div>
    </div>`;
}

function renderVisitHistory() {
  $('visit-history').innerHTML = state.visitHistory.map(renderVisitHistoryItem).join('') ||
    '<p class="text-xs text-slate-400 text-center py-4 lg:col-span-2">Tidak ada antrean pada tanggal ini.</p>';
}

// ---- Sterilisasi (tampilan) ----
function renderSterilBanner() {
  const n = sterilPendingCount(state.sterilBelum);
  $('btn-steril-banner').textContent = `${n} tindakan belum steril. Klik untuk melihat dan mengisi.`;
  $('btn-steril-banner').classList.toggle('hidden', !n);
}

// ---- Pasien hari sebelumnya yang belum Selesai ----
function renderBelumSelesai() {
  const list = state.belumSelesai;
  $('btn-late-banner').textContent = `${list.length} pasien hari sebelumnya belum selesai. Klik untuk melihat.`;
  $('btn-late-banner').classList.toggle('hidden', !list.length);
  const btnBase = 'px-2 py-1 rounded-md text-mini font-semibold transition';
  $('late-list').innerHTML = list.map(v => {
    const id = escapeHtml(v.id);
    const buttons = [lanjutButton(v)];
    if (v.record_id && v.status === 'konsultasi' && canClinical()) buttons.push(`<button type="button" data-action="visit-complete" data-id="${id}" class="${btnBase} bg-nbc-yellow text-slate-900 hover:bg-yellow-300">Lengkapi RM</button>`);
    if (!v.record_id) buttons.push(isiRmButton(v));
    else if (can('lihat_rm')) buttons.push(`<button type="button" data-action="visit-view-record" data-id="${id}" class="${btnBase} border border-nbc-green text-nbc-green hover:bg-green-50">Lihat RM</button>`);
    if (can('hapus_antrean')) buttons.push(`<button type="button" data-action="visit-delete" data-id="${id}" class="${btnBase} text-nbc-red hover:bg-red-50">Hapus</button>`);
    const info = [formatDateId(v.tanggal), v.no_rm, `terakhir: ${VISIT_LABEL[v.status] || v.status}`, v.record_id ? '' : 'belum ada RM'];
    return `
    <div class="px-3 py-2.5 space-y-1.5">
      <p class="font-semibold text-sm text-slate-900 break-words">${escapeHtml(v.nama_pasien)}</p>
      <p class="text-mini text-slate-500">${escapeHtml(info.filter(Boolean).join(' • '))}</p>
      <div class="flex flex-wrap gap-1">${buttons.join('')}</div>
    </div>`;
  }).join('') || '<p class="p-4 text-slate-400 text-center text-xs">Semua pasien hari sebelumnya sudah selesai.</p>';
}

function findSterilVisit(id) {
  return [...state.visits, ...state.visitHistory, ...state.sterilBelum].find(v => String(v.id) === String(id));
}

function openSterilList() {
  $('steril-list').innerHTML = state.sterilBelum.map(v => `
    <div class="px-3 py-2.5 flex items-center justify-between gap-3">
      <div class="min-w-0">
        <p class="font-semibold text-sm text-slate-900 break-words">${escapeHtml(v.nama_pasien)}</p>
        <p class="text-mini text-slate-500">${escapeHtml([formatDateId(v.tanggal), `selesai ${formatTimeId(v.jam_selesai)}`].join(' • '))}</p>
        <p class="text-mini font-semibold text-nbc-red">${escapeHtml(sterilInfo(v).belum.join(', '))}</p>
      </div>
      ${sterilButton(v)}
    </div>`).join('') || '<p class="p-4 text-slate-400 text-center text-xs">Semua tindakan sudah steril.</p>';
  openModal('modal-steril-list');
}

function sterilOptions(name, options, selected) {
  return options.map(o => `<label class="flex items-center gap-2 text-sm"><input type="checkbox" name="${name}" value="${escapeHtml(o)}" ${o === selected ? 'checked' : ''} class="accent-nbc-green"> ${escapeHtml(o)}</label>`).join('');
}

// Kotak centang sekelompok (nama sama) hanya boleh satu: centang yang lain dilepas
function handleSterilCheck(e) {
  const box = e.target;
  if (box.type !== 'checkbox' || !box.name || !box.checked) return;
  document.querySelectorAll(`#steril-forms input[name="${box.name}"]`).forEach(x => { if (x !== box) x.checked = false; });
}

// Satu blok per tindakan: ringkasan bila sudah diisi, formulir bila belum / sedang diperbaiki
function renderSterilBlock(v, i, editing = false) {
  const { jenis, terapis, note } = sterilInfo(v).items[i];
  const title = `<p class="font-semibold text-sm text-slate-900">${escapeHtml(jenis)}${terapis ? ` <span class="font-normal text-slate-500">(${escapeHtml(terapis)})</span>` : ''}</p>`;
  if (note && !editing) {
    const mine = can('steril_lain') || String(note.petugas_id) === String(state.user.id);
    return `${title}
      <p class="text-xs text-slate-600">${escapeHtml(sterilSummary(note))}</p>
      <p class="text-xs font-semibold text-nbc-green">Steril: ${escapeHtml(sterilBy(note, v))}, ${escapeHtml(formatTimeId(note.jam))}</p>
      ${mine ? `<button type="button" data-action="steril-edit" data-idx="${i}" class="text-xs font-semibold text-nbc-green hover:underline">Perbaiki</button>` : ''}`;
  }
  const n = note || {};
  const label = 'text-xs font-semibold text-slate-700';
  return `${title}
    <fieldset class="space-y-1"><legend class="${label}">Alat *</legend>${sterilOptions(`steril-alat-${i}`, STERIL_ALAT, n.alat)}</fieldset>
    <fieldset class="space-y-1"><legend class="${label}">Pakaian/kain *</legend>${sterilOptions(`steril-pakaian-${i}`, STERIL_PAKAIAN, n.pakaian)}</fieldset>
    <fieldset><legend class="${label}">Tempat terapi *</legend><label class="flex items-center gap-2 text-sm"><input type="checkbox" id="steril-tempat-${i}" ${n.tempat ? 'checked' : ''} class="accent-nbc-green"> ${escapeHtml(STERIL_TEMPAT)}</label></fieldset>
    <div><label for="steril-catatan-${i}" class="${label}">Catatan</label>
      <input type="text" id="steril-catatan-${i}" maxlength="300" value="${escapeHtml(n.catatan || '')}" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-nbc-green"></div>
    <button type="button" data-action="steril-save" data-idx="${i}" class="px-4 py-2 rounded-lg bg-nbc-green hover:bg-nbc-dark disabled:opacity-60 text-white text-xs font-bold">Simpan</button>`;
}

function openSterilForm(id) {
  const v = findSterilVisit(id);
  if (!v) return;
  // Salinan: penyegaran otomatis tidak mengubah urutan blok yang sedang diisi
  state.sterilVisit = { ...v, steril: [...(v.steril || [])] };
  $('steril-patient').textContent = `${v.nama_pasien} (${v.no_rm}) • ${formatDateId(v.tanggal)}`;
  $('steril-forms').innerHTML = sterilInfo(state.sterilVisit).items.map((x, i) =>
    `<div id="steril-block-${i}" class="rounded-lg border border-slate-200 p-3 space-y-2">${renderSterilBlock(state.sterilVisit, i)}</div>`).join('');
  closeModal('modal-steril-list');
  openModal('modal-steril');
}

function editSteril(i) {
  $(`steril-block-${i}`).innerHTML = renderSterilBlock(state.sterilVisit, i, true);
}

// Pasang catatan ke formulir dan ke semua daftar yang sedang ditampilkan
function applySterilNote(note, i) {
  const put = v => { v.steril = [...(v.steril || []).filter(n => n.tindakan !== note.tindakan), note]; };
  if (state.sterilVisit && String(state.sterilVisit.id) === String(note.visit_id)) {
    put(state.sterilVisit);
    const block = $(`steril-block-${i}`);
    if (block) block.innerHTML = renderSterilBlock(state.sterilVisit, i);
  }
  new Set([...state.visits, ...state.visitHistory, ...state.sterilBelum]).forEach(v => {
    if (String(v.id) === String(note.visit_id)) put(v);
  });
  state.sterilBelum = state.sterilBelum.filter(v => sterilInfo(v).belum.length);
  renderSterilBanner();
  renderVisits();
  if (state.visitDate) renderVisitHistory();
}

function saveSteril(i, btn) {
  const v = state.sterilVisit;
  if (!v) return;
  const jenis = sterilInfo(v).items[i].jenis;
  const picked = name => (document.querySelector(`input[name="${name}-${i}"]:checked`) || {}).value || '';
  const data = {
    alat: picked('steril-alat'),
    pakaian: picked('steril-pakaian'),
    tempat: $(`steril-tempat-${i}`).checked ? STERIL_TEMPAT : '',
    catatan: $(`steril-catatan-${i}`).value.trim()
  };
  if (!data.alat || !data.pakaian || !data.tempat) {
    showToast('Lengkapi Alat, Pakaian/kain, dan Tempat terapi.', 'warning');
    return;
  }
  if (state.visitBusy) {
    showToast('Masih memproses aksi sebelumnya. Coba lagi sebentar.', 'warning');
    return;
  }
  runVisitAction(btn, 'Menyimpan...', async () => {
    const res = await apiPost({ action: 'save_steril', visit_id: v.id, tindakan: jenis, data });
    if (res.code === 'CONFLICT' && res.data) {
      applySterilNote(res.data, i);
      showToast(res.error, 'warning');
      return;
    }
    if (!res.ok) throw new Error(res.error || 'Gagal menyimpan sterilisasi.');
    applySterilNote(res.data, i);
    showToast(`Sterilisasi ${jenis} tersimpan.`);
    if (state.sterilVisit === v && !sterilInfo(v).belum.length) closeModal('modal-steril');
  });
}

// Papan hari ini atau daftar riwayat, sesuai state.visitDate
function renderVisitMode() {
  const past = !!state.visitDate;
  $('visit-title').textContent = past ? 'Riwayat Antrean' : 'Antrean Hari Ini';
  $('visit-board').classList.toggle('hidden', past);
  $('visit-history').classList.toggle('hidden', !past);
  $('btn-visit-today').classList.toggle('hidden', !past);
  $('visit-date').max = todayISO();
  $('visit-date').value = state.visitDate || todayISO();
}

function showVisitsToday() {
  state.visitDate = '';
  state.visitHistory = [];
  state.visitHistorySeq += 1; // jawaban riwayat yang masih di jalan diabaikan
  $('visit-history').innerHTML = '';
  $('visit-updated').textContent = 'Diperbarui otomatis tiap 30 detik.';
  setVisitMessage('');
  renderVisitMode();
  renderVisits();
}

async function loadVisitHistory() {
  const seq = ++state.visitHistorySeq;
  const tanggal = state.visitDate;
  state.visitHistory = [];
  setVisitMessage('');
  $('visit-updated').textContent = 'Memuat riwayat...';
  $('visit-history').innerHTML = '';
  try {
    const res = await apiGet({ action: 'list_visits', tanggal });
    if (seq !== state.visitHistorySeq || !state.user) return;
    if (!res.ok) throw new Error(res.error || 'Gagal memuat riwayat antrean.');
    state.visitHistory = res.data || [];
    $('visit-updated').textContent = `${formatDateId(tanggal)} • ${state.visitHistory.length} pasien`;
    renderVisitHistory();
  } catch (err) {
    if (seq !== state.visitHistorySeq) return;
    $('visit-updated').textContent = formatDateId(tanggal);
    setVisitMessage(err.message);
  }
}

function handleVisitDateChange(value) {
  // Kosong / tahun belum selesai diketik: tunggu tanggal lengkap
  if (!/^2\d{3}-\d{2}-\d{2}$/.test(value)) return undefined;
  if (value >= todayISO()) {
    showVisitsToday();
    return loadVisits({ silent: true });
  }
  state.visitDate = value;
  renderVisitMode();
  return loadVisitHistory();
}

// silent: dipakai polling, galat tidak memunculkan toast berulang
function visitsEnabled() {
  return !!(state.dashboard && state.dashboard.dbMode === 'sheets');
}

async function loadVisits({ silent = false } = {}) {
  if (!state.user || !isConfigured() || !visitsEnabled() || !can('lihat_antrean')) return;
  const seq = ++state.visitSeq;
  try {
    const res = await apiGet({ action: 'list_visits' });
    // Abaikan jawaban usang: ada muatan lebih baru, aksi sedang berjalan, atau sudah keluar
    if (seq !== state.visitSeq || state.visitBusy || !state.user) return;
    if (!res.ok) throw new Error(res.error || 'Gagal memuat antrean.');
    state.visits = res.data || [];
    state.sterilBelum = res.sterilBelum || [];
    renderSterilBanner();
    state.belumSelesai = res.belumSelesai || [];
    renderBelumSelesai();
    renderArriveResults();
    if (state.visitDate) return; // sedang membuka riwayat: tampilannya tidak disentuh
    setVisitMessage('');
    $('visit-updated').textContent = `Diperbarui ${formatTimeId(new Date().toISOString())} • otomatis tiap 30 detik.`;
    renderVisits();
  } catch (err) {
    if (seq !== state.visitSeq || state.visitDate) return;
    setVisitMessage(err.message);
    if (!silent) showToast(err.message, 'error');
  }
}

async function runVisitAction(btn, loadingText, fn) {
  if (state.visitBusy) {
    // Tanpa tombol = aksi lanjutan (mis. setelah pasien baru disimpan): jangan gagal diam-diam
    if (!btn) showToast('Pasien belum masuk antrean karena ada proses lain. Masukkan lewat + Pasien Datang.', 'warning');
    return;
  }
  state.visitBusy = true;
  setLoadingButton(btn, true, loadingText);
  try {
    await fn();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoadingButton(btn, false);
    state.visitBusy = false;
  }
  await loadVisits({ silent: true });
}

function createVisit(patientId, btn) {
  return runVisitAction(btn, 'Memasukkan...', async () => {
    const res = await apiPost({ action: 'create_visit', patient_id: patientId });
    if (!res.ok) throw new Error(res.error || 'Gagal memasukkan pasien ke antrean.');
    state.visits.push(res.data);
    showVisitsToday();
    closeModal('modal-visit-arrive');
    // Sedang mengisi RM: tetap di formulirnya
    if (currentTab() !== 'input') switchTab('dashboard');
    showToast(`${res.data.nama_pasien} masuk antrean (Registrasi).`);
  });
}

// `from` = status yang dilihat petugas saat menekan tombol (bukan status terbaru hasil
// polling), agar server menolak bila kartu sudah dipindah petugas lain.
function moveVisit(id, from, to, btn, terapis = '') {
  const v = findVisit(id);
  if (!v) return Promise.resolve();
  return runVisitAction(btn, 'Memproses...', async () => {
    const res = await apiPost({ action: 'move_visit', id: v.id, from, to, terapis });
    if (res.code === 'CONFLICT') {
      // Pilihan terapis tidak berlaku lagi untuk status yang sudah berubah
      closeModal('modal-visit-terapis');
      showToast(res.error, 'warning');
      return;
    }
    if (!res.ok) throw new Error(res.error || 'Gagal mengubah status.');
    Object.assign(v, res.data);
    state.belumSelesai = state.belumSelesai.filter(x => x.status !== 'selesai');
    renderBelumSelesai();
    renderVisits();
    closeModal('modal-visit-terapis');
  });
}

// Registrasi → Konsultasi: pilih terapis bila RM lama belum mencatatnya
function openVisitTerapisModal(id) {
  const v = findVisit(id);
  if (!v) return;
  state.pendingVisitMove = { id: v.id, from: v.status };
  $('visit-terapis-patient').textContent = `${v.nama_pasien} (${v.no_rm})`;
  const want = v.terapis || defaultTerapisName();
  const names = state.terapis.map(t => t.nama);
  if (want && !names.includes(want)) names.unshift(want);
  $('visit-terapis-select').innerHTML = '<option value="">-- Belum ditentukan --</option>' +
    names.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
  $('visit-terapis-select').value = want;
  openModal('modal-visit-terapis');
}

function handleVisitMove(id, to, btn) {
  const v = findVisit(id);
  if (!v) return;
  if (v.status === 'registrasi' && to === 'konsultasi' && !v.terapis) {
    openVisitTerapisModal(id);
    return;
  }
  moveVisit(id, v.status, to, btn);
}

async function handleVisitDelete(id, btn) {
  const v = findVisit(id);
  if (!v || !await tanyaUser({
    jenis: 'bahaya', judul: `Hapus ${v.nama_pasien} dari antrean?`, ya: 'Ya, hapus',
    isi: `Antrean ${state.belumSelesai.includes(v) ? `tanggal ${formatDateId(v.tanggal)}` : 'hari ini'}.`
  })) return;
  runVisitAction(btn, 'Menghapus...', async () => {
    const res = await apiPost({ action: 'delete_visit', id: v.id });
    if (!res.ok) throw new Error(res.error || 'Gagal menghapus kunjungan.');
    state.visits = state.visits.filter(x => x.id !== v.id);
    state.belumSelesai = state.belumSelesai.filter(x => x.id !== v.id);
    renderBelumSelesai();
    renderVisits();
    showToast('Kunjungan dihapus dari antrean.');
  });
}

// Buka form RM untuk pasien di antrean; RM yang disimpan menautkan kunjungan ini
// dan, bila tindakannya sudah diisi, memindahkannya ke Tindakan Terapi (Selesai ditekan petugas setelah terapi)
// Buka RM milik kunjungan. Selalu ambil data terbaru: RM bisa baru saja diisi
// petugas lain di perangkat berbeda.
async function openVisitRecord(id, btn, complete) {
  const v = findVisit(id);
  if (!v) return;
  setLoadingButton(btn, true, 'Membuka...');
  try {
    const res = await apiGet({ action: 'list_records', patient_id: v.patient_id });
    if (!res.ok) throw new Error(res.error || 'Gagal memuat rekam medis.');
    const rec = (res.data || []).find(r => String(r.id) === String(v.record_id));
    if (!rec) throw new Error('Rekam medis tidak ditemukan. Mungkin sudah dihapus.');
    state.records = [rec, ...state.records.filter(r => String(r.id) !== String(rec.id))];
    if (!complete) {
      openRecordPrint(rec.id);
      return;
    }
    closeModal('modal-visit-late');
    startEditRecord(rec.id);
    state.recordVisit = { id: v.id, patient_id: v.patient_id };
    $('rec-form-title').textContent = `Lengkapi Rekam Medis (dari antrean: ${v.nama_pasien})`;
    $('btn-cancel-edit-record').textContent = 'Batal';
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoadingButton(btn, false);
  }
}

async function startRecordFromVisit(id, btn) {
  const v = findVisit(id);
  if (!v) return;
  setLoadingButton(btn, true, 'Membuka...');
  try {
    let pat = state.patients.find(p => String(p.id) === String(v.patient_id));
    if (!pat) {
      // Pasien mungkin tidak ada di daftar yang sedang terfilter / terbatas
      const res = await apiGet({ action: 'list_patients', q: v.no_rm || v.nama_pasien });
      pat = res.ok ? (res.data || []).find(p => String(p.id) === String(v.patient_id)) : null;
    }
    resetRecordForm();
    $('rec-tanggal').value = v.tanggal || todayISO(); // kunjungan hari sebelumnya memakai tanggal aslinya
    state.editingRecordPatient = pat || {
      id: v.patient_id, nama: v.nama_pasien, no_rm: v.no_rm, no_wa: '', riwayat_alergi: ''
    };
    state.recordVisit = { id: v.id, patient_id: v.patient_id };
    renderPatientOptions(v.patient_id);
    renderTerapisOptions(v.terapis || defaultTerapisName());
    $('rec-form-title').textContent = `Input Rekam Medis (dari antrean: ${v.nama_pasien})`;
    $('btn-cancel-edit-record').textContent = 'Batal';
    $('btn-cancel-edit-record').classList.remove('hidden');
    updateAllergyNotice();
    loadActiveProgram(v.patient_id);
    closeModal('modal-visit-late');
    switchTab('input');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoadingButton(btn, false);
  }
}

// ---- Modal Pasien Datang ----
function renderArriveResults(pesan = 'Pasien tidak ditemukan.') {
  const box = $('arrive-results');
  if (!box) return;
  const list = state.arrivePatients.slice(0, 30);
  if (!list.length) {
    box.innerHTML = `<p class="p-4 text-slate-500 text-center text-xs">${escapeHtml(pesan)}</p>`;
    return;
  }
  const active = new Set(state.visits.filter(v => v.status !== 'selesai').map(v => String(v.patient_id)));
  box.innerHTML = list.map(p => {
    const inQueue = active.has(String(p.id));
    const action = inQueue
      ? '<span class="text-mini font-semibold text-slate-400">Sudah di antrean</span>'
      : `<button type="button" data-action="visit-create" data-id="${escapeHtml(p.id)}" class="px-3 py-1.5 rounded-lg bg-nbc-green text-white text-xs font-bold hover:bg-nbc-dark">Masukkan</button>`;
    return `
      <div class="px-3 py-2 flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="font-semibold text-slate-900 truncate">${escapeHtml(p.nama)}</p>
          <p class="text-mini text-slate-500">${escapeHtml(p.no_rm)} • ${escapeHtml(p.no_wa || '-')}</p>
        </div>
        <div class="shrink-0">${action}</div>
      </div>`;
  }).join('');
}

function searchArrivePatients() {
  cariPasien('datang', $('arrive-search').value.trim(), (hasil, menunggu, galat) => {
    // Hasil sama: jangan digambar ulang, tombol Masukkan mungkin sedang ditekan
    const sama = !menunggu && hasil.length && hasil.slice(0, 30).every((p, i) => p === state.arrivePatients[i]) && hasil.length === state.arrivePatients.length;
    state.arrivePatients = hasil;
    if (!sama) renderArriveResults(menunggu ? 'Mencari...' : galat || undefined);
  });
}

function openArriveModal() {
  $('arrive-search').value = '';
  searchArrivePatients();
  openModal('modal-visit-arrive');
  $('arrive-search').focus();
}

function pollVisits() {
  const go = shouldPollVisits({
    loggedIn: !!state.user && isConfigured(),
    visible: document.visibilityState === 'visible',
    tab: currentTab(),
    busy: state.visitBusy
  });
  if (go) loadVisits({ silent: true });
  if (state.user && isConfigured() && document.visibilityState === 'visible' && currentTab() === 'jadwal' && !state.jadwalBusy) {
    loadJadwalView({ silent: true });
  }
}

// ---------------- Jadwal & Booking (tampilan) ----------------
const BOOKING_BADGE = {
  'Terjadwal': 'bg-yellow-50 text-yellow-900 border-yellow-300',
  'Terkonfirmasi': 'bg-green-50 text-nbc-green border-green-300',
  'Datang': 'bg-nbc-green text-white border-nbc-green',
  'Ubah Jadwal': 'bg-slate-50 text-slate-600 border-slate-300',
  'Batal': 'bg-red-50 text-nbc-red border-red-200',
  'Tidak datang': 'bg-red-50 text-nbc-red border-red-200'
};
const HARI = ['Ahad', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const JADWAL_BTN = 'px-2 py-1 rounded-md text-mini font-semibold transition disabled:opacity-60';

function setJadwalMessage(msg) {
  $('jadwal-message').textContent = msg || '';
  $('jadwal-message').classList.toggle('hidden', !msg);
}

async function loadJadwal({ silent = false } = {}) {
  if (!state.user || !isConfigured() || !can('lihat_booking')) return;
  const seq = ++state.jadwalSeq;
  try {
    const res = await apiGet({ action: 'list_bookings', tanggal: state.jadwalDate });
    if (seq !== state.jadwalSeq || !state.user) return;
    if (!res.ok) throw new Error(res.error || 'Gagal memuat jadwal.');
    state.jadwal = res.data;
    setJadwalMessage('');
    renderJadwal();
  } catch (err) {
    if (seq !== state.jadwalSeq) return;
    setJadwalMessage(err.message);
    if (!silent) showToast(err.message, 'error');
  }
}

function loadJadwalView(opts) {
  return state.jadwalView === 'kerja' ? loadKerja(opts) : loadJadwal(opts);
}

function setJadwalView(view) {
  state.jadwalView = view;
  if (view === 'booking') renderJadwal();
  renderKerja();
  return loadJadwalView();
}

function setJadwalDate(iso) {
  state.jadwalDate = iso === todayISO() ? '' : iso;
  state.jadwal = null;
  renderJadwal();
  return loadJadwal();
}

function bookingButton(action, id, label, style = 'border border-slate-300 text-slate-600 hover:bg-slate-50', to = '') {
  return `<button type="button" data-action="${action}" data-id="${escapeHtml(id)}" ${to ? `data-to="${escapeHtml(to)}"` : ''} class="${JADWAL_BTN} ${style}">${label}</button>`;
}

function renderBookingCard(b, day, withDate = false) {
  const green = 'bg-nbc-green text-white hover:bg-nbc-dark';
  const outline = 'border border-nbc-green text-nbc-green hover:bg-green-50';
  const red = 'text-nbc-red hover:bg-red-50';
  const buttons = [];
  const status = (to, label, style) => buttons.push(bookingButton('booking-status', b.id, label, style, to));
  if (can('booking')) {
    if (BOOKING_MENUNGGU.includes(b.status)) {
      const started = b.tanggal < day.hariIni || (b.tanggal === day.hariIni && jamMinutes(b.jam) <= jamMinutes(day.jamSekarang));
      if (b.tanggal <= day.hariIni) status('Datang', 'Datang', green);
      if (b.status === 'Terjadwal' && b.tanggal >= day.hariIni) status('Terkonfirmasi', 'Konfirmasi', outline);
      buttons.push(bookingButton('booking-move', b.id, 'Ubah Jadwal'));
      if (b.tanggal >= day.hariIni) buttons.push(bookingButton('booking-edit', b.id, 'Edit'));
      if (started) status('Tidak datang', 'Tidak datang', red);
      status('Batal', 'Batal', red);
    } else if (b.status === 'Ubah Jadwal' && !b.pindah_ke) {
      buttons.push(bookingButton('booking-move', b.id, 'Pilih waktu', green));
      if (b.tanggal >= day.hariIni) status('Terjadwal', 'Kembalikan');
      status('Batal', 'Batal', red);
    } else if (b.tanggal >= day.hariIni && (['Batal', 'Tidak datang'].includes(b.status) || (b.status === 'Datang' && (b.antrean_ada === false || b.antrean_bersama)))) {
      status('Terjadwal', 'Kembalikan');
    }
  }
  if (can('kirim_wa') && (['Batal', 'Tidak datang'].includes(b.status) || (BOOKING_MENUNGGU.includes(b.status) && b.tanggal >= day.hariIni))) {
    buttons.push(bookingButton('pesan-buka', b.id, 'Kirim WA', outline));
  }
  const off = b.terapis && BOOKING_MENUNGGU.includes(b.status) && b.tanggal === day.tanggal ? terapisOffReason(day, b.terapis, b.jam) : '';
  const detail = [withDate ? `${formatDateId(b.tanggal)} ${jamText(b.jam)}` : '', b.no_rm, b.tindakan].filter(Boolean).join(' • ');
  const log = String(b.riwayat || '').split('\n').filter(Boolean);
  return `
    <div class="rounded-lg border border-slate-200 bg-white p-2.5 space-y-1.5">
      <div class="flex items-start justify-between gap-2">
        <p class="font-semibold text-sm text-slate-900 min-w-0 break-words">${escapeHtml(b.nama_pasien)}</p>
        <span class="shrink-0 px-2 py-0.5 rounded-full border text-mini font-semibold ${BOOKING_BADGE[b.status] || ''}">${escapeHtml(b.status)}</span>
      </div>
      <p class="text-mini text-slate-500">${escapeHtml(detail)}</p>
      ${b.keluhan_utama ? `<p class="text-mini text-slate-600 break-words">Keluhan: ${escapeHtml(b.keluhan_utama)}</p>` : ''}
      <p class="text-mini text-slate-600">Terapis: ${escapeHtml(b.terapis || 'belum ditentukan')}${off ? ` <span class="font-semibold text-nbc-red">(${escapeHtml(off)})</span>` : ''}</p>
      ${b.catatan ? `<p class="text-mini text-slate-600 break-words">Catatan: ${escapeHtml(b.catatan)}</p>` : ''}
      ${buttons.length ? `<div class="flex flex-wrap gap-1">${buttons.join('')}</div>` : ''}
      ${log.length ? `<details class="text-mini text-slate-500"><summary class="cursor-pointer">Riwayat</summary>${log.map(l => `<p>${escapeHtml(l)}</p>`).join('')}</details>` : ''}
    </div>`;
}

function jadwalBox(title, body, style = 'border-slate-200 bg-white') {
  return `<div class="rounded-xl border ${style} p-3 space-y-2"><h3 class="text-xs font-bold text-slate-800">${title}</h3>${body}</div>`;
}

function renderJadwal() {
  const day = state.jadwal;
  const iso = state.jadwalDate || todayISO();
  $('jadwal-date').value = iso;
  $('jadwal-title').textContent = formatSessionDate(iso);
  $('btn-jadwal-today').classList.toggle('hidden', !state.jadwalDate);
  if (!day) {
    $('jadwal-top').innerHTML = '';
    $('jadwal-slots').innerHTML = '<p class="text-xs text-slate-400 text-center py-6">Memuat jadwal...</p>';
    return;
  }
  const atur = can('booking');
  const grid = list => `<div class="grid grid-cols-1 md:grid-cols-2 gap-2">${list}</div>`;
  const top = [];
  if (day.terlewat.length) top.push(jadwalBox(`${day.terlewat.length} booking hari sebelumnya belum diperbarui statusnya`, grid(day.terlewat.map(b => renderBookingCard(b, day, true)).join('')), 'border-red-200 bg-red-50'));
  if (day.jadwalUlang.length) top.push(jadwalBox(`Perlu dijadwalkan ulang (${day.jadwalUlang.length})`, grid(day.jadwalUlang.map(b => renderBookingCard(b, day, true)).join('')), 'border-yellow-300 bg-yellow-50'));
  if (day.belumJam.length) {
    top.push(jadwalBox(`Belum ada jam (${day.belumJam.length})`, grid(day.belumJam.map(p => `
      <div class="rounded-lg border border-slate-200 bg-white p-2.5 flex items-center justify-between gap-2">
        <div class="min-w-0"><p class="font-semibold text-sm text-slate-900 break-words">${escapeHtml(p.nama_pasien)}</p>
        <p class="text-mini text-slate-500">${escapeHtml(p.no_rm)} • ${escapeHtml(p.alasan)}</p></div>
        ${atur ? `<span class="shrink-0">${bookingButton('booking-new-patient', p.patient_id, 'Tentukan jam', 'bg-nbc-green text-white hover:bg-nbc-dark')}</span>` : ''}
      </div>`).join('')), 'border-yellow-300 bg-yellow-50'));
  }
  if (day.terapis.length && !day.tutup) {
    top.push(jadwalBox('Terapis hari ini', `<div class="flex flex-wrap gap-2">${day.terapis.map(n => {
      const libur = day.terapisLibur.includes(n);
      const kerja = (day.terapisKerja || {})[n] || {};
      const isi = libur ? terapisOffReason(day, n) : kerja.jam ? `${KERJA_LABEL[kerja.kode]} (${jamRange(kerja.jam)})` : 'masuk';
      const label = `${escapeHtml(n)}: ${escapeHtml(isi)}`;
      const style = libur ? 'border-red-200 bg-red-50 text-nbc-red' : 'border-green-300 bg-green-50 text-nbc-green';
      return atur && day.tanggal >= day.hariIni && !kerja.kunci
        ? `<button type="button" data-action="terapis-libur" data-id="${escapeHtml(n)}" title="Klik untuk mengubah" class="px-2.5 py-1 rounded-full border text-mini font-semibold ${style} disabled:opacity-60">${label}</button>`
        : `<span class="px-2.5 py-1 rounded-full border text-mini font-semibold ${style}">${label}</span>`;
    }).join('')}</div>${atur && day.tanggal >= day.hariIni ? '<p class="text-mini text-slate-500">Klik nama untuk menandai libur atau masuk pada tanggal ini. Shift diatur di Jadwal Kerja.</p>' : ''}`));
  }
  $('jadwal-top').innerHTML = top.join('');

  const slots = jadwalSlots(day);
  const closed = day.tutup ? `Klinik libur${day.tutup.keterangan ? `: ${day.tutup.keterangan}` : ''}.` : (!day.slots.length ? 'Klinik tutup pada hari ini.' : '');
  const rest = day.bookings.filter(b => !BOOKING_MENGISI.includes(b.status) && !(b.status === 'Ubah Jadwal' && !b.pindah_ke));
  $('jadwal-slots').innerHTML = (closed ? `<p class="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-nbc-red">${escapeHtml(closed)}</p>` : '') +
    slots.map(jam => {
      const s = slotInfo(day, jam);
      const open = day.slots.includes(jam);
      return `
      <div class="rounded-xl border border-slate-200 bg-white p-3 flex flex-col sm:flex-row gap-2 sm:gap-4 ${s.lewat ? 'opacity-75' : ''}">
        <div class="sm:w-28 shrink-0 flex sm:block items-center justify-between gap-2">
          <p class="font-bold text-slate-900">${jamText(jam)}</p>
          <p class="text-mini ${open && s.sisa ? 'text-slate-500' : 'font-semibold text-nbc-red'}">${!open ? 'di luar jam buka' : s.sisa ? `sisa ${s.sisa} ruangan` : 'penuh'}</p>
          ${atur && open && s.sisa && !s.lewat ? `<button type="button" data-action="booking-new" data-to="${jam}" class="${JADWAL_BTN} sm:mt-1 border border-nbc-green text-nbc-green hover:bg-green-50">+ Booking</button>` : ''}
        </div>
        <div class="flex-1 min-w-0">${s.isi.length ? grid(s.isi.map(b => renderBookingCard(b, day)).join('')) : '<p class="text-mini text-slate-400 py-1">Kosong</p>'}</div>
      </div>`;
    }).join('') +
    (rest.length ? `<details class="rounded-xl border border-slate-200 bg-white p-3"><summary class="cursor-pointer text-xs font-bold text-slate-700">Batal, pindah, dan tidak datang (${rest.length})</summary><div class="mt-2">${grid(rest.map(b => renderBookingCard(b, day, true)).join(''))}</div></details>` : '');
}

function findBooking(id) {
  const day = state.jadwal;
  return day && [...day.bookings, ...day.jadwalUlang, ...day.terlewat].find(b => String(b.id) === String(id));
}

async function runJadwalAction(btn, loadingText, fn) {
  if (state.jadwalBusy) return;
  state.jadwalBusy = true;
  setLoadingButton(btn, true, loadingText);
  try {
    await fn();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoadingButton(btn, false);
    state.jadwalBusy = false;
  }
  await loadJadwalView({ silent: true });
}

function waOtomatisText(res) {
  return res.waOtomatis ? ' WA ke pasien dikirim otomatis dalam beberapa menit.' : '';
}

async function setBookingStatus(id, to, btn) {
  const b = findBooking(id);
  if (!b) return;
  if (to === 'Batal' && !await tanyaUser({
    jenis: 'bahaya', judul: 'Batalkan booking ini?', isi: `${b.nama_pasien}, ${formatDateId(b.tanggal)} pukul ${jamText(b.jam)}.`, ya: 'Ya, batalkan', tidak: 'Kembali'
  })) return;
  runJadwalAction(btn, 'Memproses...', async () => {
    const res = await apiPost({ action: 'set_booking_status', id: b.id, from: b.status, to });
    if (!res.ok) throw new Error(res.error || 'Gagal mengubah status booking.');
    if (state.bookingForm) closeBookingForm();
    showToast(to === 'Datang' && b.tanggal === state.jadwal?.hariIni
      ? (res.antrean === 'ikut' ? `${b.nama_pasien} sudah di antrean. Booking ini ikut kartu yang sama.` : `${b.nama_pasien} masuk antrean.`)
      : `Booking ${b.nama_pasien}: ${to}.${waOtomatisText(res)}`);
  });
}

function toggleTerapisLibur(nama, btn) {
  const day = state.jadwal;
  if (!day) return;
  const libur = !day.terapisLibur.includes(nama);
  runJadwalAction(btn, 'Menyimpan...', async () => {
    const res = await apiPost({ action: 'set_libur', tanggal: day.tanggal, terapis: nama, libur });
    if (!res.ok) throw new Error(res.error || 'Gagal menyimpan libur.');
    if (res.terdampak) showToast(`${nama} libur, tetapi masih punya ${res.terdampak} booking. Ganti terapis atau ubah jadwalnya.`, 'warning');
    else showToast(`${nama} ditandai ${libur ? 'libur' : 'masuk'}.`);
  });
}

// ---- Formulir booking ----
function closeBookingForm() {
  state.bookingForm = null;
  state.bookingSeq += 1;
  closeModal('modal-booking');
}

function openBookingForm({ mode = 'baru', booking = null, patient = null, tanggal = '', jam = '', keep = null }) {
  state.bookingForm = { mode, booking, patient };
  const b = keep || booking || {};
  const locked = mode === 'ubah';
  $('booking-title').textContent = { baru: 'Booking Baru', pindah: 'Ubah Jadwal', ubah: 'Edit Booking' }[mode];
  $('booking-search-box').classList.toggle('hidden', mode !== 'baru');
  $('booking-search').value = '';
  $('booking-results').innerHTML = '';
  $('booking-old').textContent = mode === 'pindah' ? `Jadwal lama: ${formatDateId(booking.tanggal)} pukul ${jamText(booking.jam)}` : '';
  $('booking-tanggal').min = todayISO();
  $('booking-tanggal').value = tanggal || (mode === 'pindah' && booking.tanggal < todayISO() ? todayISO() : b.tanggal) || todayISO();
  $('booking-tanggal').disabled = locked;
  $('booking-jam').disabled = locked;
  $('booking-tindakan').innerHTML = tindakanOptions(LAYANAN, b.tindakan);
  $('booking-tindakan').value = b.tindakan || '';
  $('booking-keluhan').value = b.keluhan_utama || '';
  $('booking-catatan').value = b.catatan || '';
  $('btn-booking-later').classList.toggle('hidden', !(mode === 'pindah' && BOOKING_MENUNGGU.includes(booking.status)));
  renderBookingPatient();
  openModal('modal-booking');
  if (mode === 'baru' && !patient) $('booking-search').focus();
  loadBookingDay(jam || (mode === 'pindah' ? '' : b.jam) || '', b.terapis || '');
}

function renderBookingPatient() {
  const { booking, patient } = state.bookingForm;
  const p = patient || (booking && { nama: booking.nama_pasien, no_rm: booking.no_rm });
  $('booking-patient').textContent = p ? `${p.nama} (${p.no_rm})` : 'Belum ada pasien dipilih.';
  $('booking-patient').classList.toggle('text-slate-400', !p);
}

// Ambil isi jadwal tanggal yang dipilih agar hanya jam & terapis yang tersedia bisa dipilih
async function loadBookingDay(jam, terapis) {
  const seq = ++state.bookingSeq;
  const tanggal = $('booking-tanggal').value;
  state.bookingDay = null;
  $('booking-jam').innerHTML = '<option value="">Memuat...</option>';
  $('booking-terapis').innerHTML = '<option value="">Memuat...</option>';
  $('booking-note').textContent = '';
  $('btn-booking-save').disabled = true;
  if (!/^2\d{3}-\d{2}-\d{2}$/.test(tanggal)) {
    $('booking-jam').innerHTML = '<option value="">-- Pilih tanggal dulu --</option>';
    return;
  }
  try {
    const res = await apiGet({ action: 'list_bookings', tanggal });
    if (seq !== state.bookingSeq || !state.bookingForm) return;
    if (!res.ok) throw new Error(res.error || 'Gagal memuat jam yang tersedia.');
    state.bookingDay = res.data;
    renderBookingJam(jam);
    renderBookingTerapis(terapis);
    $('btn-booking-save').disabled = false;
  } catch (err) {
    if (seq !== state.bookingSeq) return;
    $('booking-jam').innerHTML = '<option value="">-- Gagal dimuat --</option>';
    $('booking-note').textContent = `${err.message} Pilih ulang tanggalnya untuk mencoba lagi.`;
  }
}

function bookingIgnoreId() {
  return state.bookingForm && state.bookingForm.booking ? state.bookingForm.booking.id : '';
}

function renderBookingJam(want) {
  const day = state.bookingDay;
  const locked = state.bookingForm.mode === 'ubah';
  const slots = locked && !day.slots.includes(want) ? [want, ...day.slots] : day.slots;
  $('booking-jam').innerHTML = '<option value="">-- Pilih jam --</option>' + slots.map(jam => {
    const s = slotInfo(day, jam, bookingIgnoreId());
    const off = !locked && (s.lewat || !s.sisa);
    return `<option value="${escapeHtml(jam)}" ${off ? 'disabled' : ''}>${jamText(jam)} (${s.lewat ? 'sudah lewat' : s.sisa ? `sisa ${s.sisa} ruangan` : 'penuh'})</option>`;
  }).join('');
  const opt = [...$('booking-jam').options].find(o => o.value === want);
  $('booking-jam').value = opt && !opt.disabled ? want : '';
  $('booking-note').textContent = day.tutup ? 'Klinik libur pada tanggal ini.' : (!day.slots.length ? 'Klinik tutup pada hari ini.' : '');
}

function renderBookingTerapis(want) {
  const day = state.bookingDay;
  const sibuk = $('booking-jam').value ? slotInfo(day, $('booking-jam').value, bookingIgnoreId()).sibuk : [];
  const names = want && !day.terapis.includes(want) ? [want, ...day.terapis] : day.terapis;
  // Terapis yang sudah terpasang di booking ini tetap bisa dipertahankan saat mengedit
  const own = state.bookingForm.mode === 'ubah' ? state.bookingForm.booking.terapis : '';
  const reason = n => (n === own ? '' : terapisOffReason(day, n, $('booking-jam').value) || (sibuk.includes(n) ? 'sudah ada pasien' : ''));
  $('booking-terapis').innerHTML = '<option value="">-- Belum ditentukan --</option>' + names.map(n =>
    `<option value="${escapeHtml(n)}" ${reason(n) ? 'disabled' : ''}>${escapeHtml(n)}${reason(n) ? ` (${reason(n)})` : ''}</option>`).join('');
  $('booking-terapis').value = want && !reason(want) ? want : '';
  if (want && reason(want)) $('booking-note').textContent = `${want}: ${reason(want)} pada waktu ini. Pilih terapis lain.`;
}

function searchBookingPatients() {
  const q = $('booking-search').value.trim();
  const box = $('booking-results');
  if (!q) { batalCariPasien('booking'); box.innerHTML = ''; return; }
  const form = state.bookingForm;
  let isi = null;
  cariPasien('booking', q, (hasil, menunggu, galat) => {
    if (form !== state.bookingForm || q !== $('booking-search').value.trim()) return;
    state.bookingPatients = hasil.slice(0, 20);
    const html = state.bookingPatients.map(p => `
      <button type="button" data-action="booking-pick" data-id="${escapeHtml(p.id)}" class="block w-full text-left px-3 py-2 hover:bg-green-50">
        <span class="font-semibold text-slate-900">${escapeHtml(p.nama)}</span>
        <span class="block text-mini text-slate-500">${escapeHtml(p.no_rm)} • ${escapeHtml(p.no_wa || '-')}</span>
      </button>`).join('') || `<p class="px-3 py-2 text-xs text-slate-500">${escapeHtml(menunggu ? 'Mencari...' : galat || 'Pasien tidak ditemukan.')}</p>`;
    if (html !== isi) box.innerHTML = isi = html; // hasil sama: tombol yang sedang dipilih tidak hilang
  });
}

function pickBookingPatient(id) {
  const p = state.bookingPatients.find(x => String(x.id) === String(id));
  if (!p || !state.bookingForm) return;
  state.bookingForm.patient = p;
  $('booking-search').value = '';
  $('booking-results').innerHTML = '';
  renderBookingPatient();
}

function bookingValues() {
  return {
    tanggal: $('booking-tanggal').value,
    jam: $('booking-jam').value,
    keluhan_utama: $('booking-keluhan').value.trim(),
    terapis: $('booking-terapis').value,
    tindakan: $('booking-tindakan').value,
    catatan: $('booking-catatan').value.trim()
  };
}

function handleBookingSubmit(e) {
  e.preventDefault();
  const form = state.bookingForm;
  if (!form) return;
  const data = bookingValues();
  if (form.mode === 'baru' && !form.patient) return showToast('Pilih pasien terlebih dahulu.', 'warning');
  if (!data.jam) return showToast('Pilih jam booking.', 'warning');
  if (state.jadwalBusy) return showToast('Masih memproses aksi sebelumnya. Coba lagi sebentar.', 'warning');
  if (form.patient) data.patient_id = form.patient.id;
  const ref = form.mode === 'ubah' ? { id: form.booking.id } : form.mode === 'pindah' ? { from_id: form.booking.id } : {};
  runJadwalAction($('btn-booking-save'), 'Menyimpan...', async () => {
    const kirim = extra => apiPost({ action: 'save_booking', data, ...ref, ...extra });
    let res = await kirim({});
    if (res.code === 'BOOKING_KEDUA') {
      if (!await tanyaUser({
        jenis: 'peringatan', judul: 'Booking kedua di hari yang sama', isi: `${res.error}\nTetap simpan booking pukul ${jamText(data.jam)}?`, ya: 'Tetap simpan', tidak: 'Kembali'
      })) return;
      res = await kirim({ kedua: true });
    }
    if (res.code === 'CONFLICT') {
      closeBookingForm();
      throw new Error(res.error);
    }
    if (!res.ok) {
      // Jam mungkin baru saja terisi petugas lain: segarkan pilihan jam & terapis
      if (state.bookingForm === form) loadBookingDay(data.jam, data.terapis);
      throw new Error(res.error || 'Gagal menyimpan booking.');
    }
    closeBookingForm();
    state.jadwalDate = res.data.tanggal === todayISO() ? '' : res.data.tanggal;
    showToast(`Booking ${res.data.nama_pasien}, ${formatDateId(res.data.tanggal)} pukul ${jamText(res.data.jam)} tersimpan.${waOtomatisText(res)}`);
  });
}

function openBookingForPatient(patientId) {
  const day = state.jadwal;
  const p = day && day.belumJam.find(x => String(x.patient_id) === String(patientId));
  if (p) openBookingForm({ patient: { id: p.patient_id, nama: p.nama_pasien, no_rm: p.no_rm }, tanggal: day.tanggal });
}

// ---- Pengaturan jadwal (Administrator) ----
function openJadwalSettings() {
  const cfg = state.jadwal && state.jadwal.pengaturan;
  if (!cfg) return;
  $('jadwal-ruangan').value = cfg.ruangan;
  // Mulai Senin, Ahad di akhir
  $('jadwal-hours').innerHTML = [1, 2, 3, 4, 5, 6, 0].map(h => {
    const r = cfg.jam[h];
    const input = 'rounded-lg border border-slate-300 px-2 py-1.5 text-sm disabled:bg-slate-100';
    return `<div class="flex items-center gap-2">
      <label class="w-24 flex items-center gap-2 text-sm"><input type="checkbox" id="jadwal-buka-${h}" data-hari="${h}" ${r ? 'checked' : ''} class="accent-nbc-green"> ${HARI[h]}</label>
      <input type="time" id="jadwal-mulai-${h}" aria-label="Jam buka ${HARI[h]}" value="${escapeHtml(r ? r[0] : '09:00')}" ${r ? '' : 'disabled'} class="${input}">
      <span class="text-xs text-slate-500">s/d</span>
      <input type="time" id="jadwal-akhir-${h}" aria-label="Jam tutup ${HARI[h]}" value="${escapeHtml(r ? r[1] : '21:00')}" ${r ? '' : 'disabled'} class="${input}">
    </div>`;
  }).join('');
  $('libur-tanggal').value = '';
  $('libur-tanggal').min = todayISO();
  $('libur-ket').value = '';
  renderLiburList();
  openModal('modal-jadwal');
}

function renderLiburList() {
  const list = state.jadwal ? state.jadwal.pengaturan.libur : [];
  $('libur-list').innerHTML = list.map(l => `
    <div class="flex items-center justify-between gap-2 text-sm">
      <span class="min-w-0 break-words">${escapeHtml(formatDateId(l.tanggal))}${l.keterangan ? ` • ${escapeHtml(l.keterangan)}` : ''}</span>
      <button type="button" data-action="libur-hapus" data-id="${escapeHtml(l.tanggal)}" class="${JADWAL_BTN} text-nbc-red hover:bg-red-50">Hapus</button>
    </div>`).join('') || '<p class="text-xs text-slate-400">Belum ada tanggal libur.</p>';
}

function handleJadwalSettingsSubmit(e) {
  e.preventDefault();
  const jam = {};
  for (let h = 0; h < 7; h++) jam[h] = $(`jadwal-buka-${h}`).checked ? [$(`jadwal-mulai-${h}`).value, $(`jadwal-akhir-${h}`).value] : null;
  runJadwalAction($('btn-jadwal-save'), 'Menyimpan...', async () => {
    const res = await apiPost({ action: 'save_jadwal', data: { jam, ruangan: Number($('jadwal-ruangan').value) } });
    if (!res.ok) throw new Error(res.error || 'Gagal menyimpan pengaturan jadwal.');
    closeModal('modal-jadwal');
    showToast('Pengaturan jadwal tersimpan.');
  });
}

async function setKlinikLibur(tanggal, libur, btn) {
  if (!tanggal) return showToast('Pilih tanggal libur.', 'warning');
  await runJadwalAction(btn, 'Menyimpan...', async () => {
    const res = await apiPost({ action: 'set_libur', tanggal, terapis: '', libur, keterangan: $('libur-ket').value.trim() });
    if (!res.ok) throw new Error(res.error || 'Gagal menyimpan libur.');
    $('libur-tanggal').value = '';
    $('libur-ket').value = '';
    if (res.terdampak) showToast(`Libur tersimpan, tetapi masih ada ${res.terdampak} booking pada tanggal itu. Ubah jadwalnya.`, 'warning');
    else showToast(libur ? 'Tanggal libur tersimpan.' : 'Tanggal libur dihapus.');
  });
  renderLiburList();
}

// ---------------- Jadwal Kerja Staf (tampilan) ----------------
const KERJA_STYLE = {
  libur: 'bg-slate-100 text-slate-500 border-slate-200', tutup: 'bg-slate-100 text-slate-500 border-slate-200',
  izin: 'bg-yellow-50 text-yellow-900 border-yellow-300', sakit: 'bg-yellow-50 text-yellow-900 border-yellow-300',
  '': 'bg-white text-slate-400 border-dashed border-slate-300'
};
const SELECT_CLS = 'w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-nbc-green';

function canAturKerja() {
  return can('atur_kerja');
}

async function loadKerja({ silent = false } = {}) {
  if (!state.user || !isConfigured() || !can('lihat_kerja')) return;
  const seq = ++state.kerjaSeq;
  try {
    const res = await apiGet({ action: 'list_jadwal_kerja', tanggal: state.kerjaDate });
    if (seq !== state.kerjaSeq || !state.user) return;
    if (!res.ok) throw new Error(res.error || 'Gagal memuat jadwal kerja.');
    state.kerja = res.data;
    setJadwalMessage('');
    renderKerja();
  } catch (err) {
    if (seq !== state.kerjaSeq) return;
    setJadwalMessage(err.message);
    if (!silent) showToast(err.message, 'error');
  }
}

function moveKerjaWeek(n) {
  const now = state.kerja ? state.kerja.mulai : (state.kerjaDate || todayISO());
  state.kerjaDate = n ? addDays(now, n * 7) : '';
  state.kerja = null;
  renderKerja();
  return loadKerja();
}

function kerjaWarnings(w) {
  const out = [];
  w.hari.forEach(h => {
    const kurang = [];
    if (h.tanpaTerapis.length) kurang.push(`terapis ${h.tanpaTerapis.map(s => (s === 'masuk' ? 'yang masuk' : KERJA_LABEL[s])).join(' dan ')}`);
    if (h.tanpaAdmin.length) kurang.push(`admin pukul ${h.tanpaAdmin.map(jamRange).join(' dan ')}`);
    if (kurang.length) out.push(`${HARI[weekday(h.tanggal)]}, ${formatDateId(h.tanggal)}: belum ada ${kurang.join('; ')}`);
  });
  return out;
}

function kerjaTitle(w) {
  return `${formatDateId(w.mulai)} – ${formatDateId(addDays(w.mulai, 6))}`;
}

function renderKerja() {
  const w = state.kerja;
  const open = state.jadwalView === 'kerja';
  $('jadwal-booking-view').classList.toggle('hidden', open);
  $('jadwal-kerja-view').classList.toggle('hidden', !open);
  document.querySelectorAll('[data-jadwal-view]').forEach(b => {
    const on = b.dataset.jadwalView === state.jadwalView;
    b.setAttribute('aria-pressed', String(on));
    b.className = `px-4 py-2 rounded-lg text-xs font-bold transition ${on ? 'bg-nbc-green text-white' : 'text-slate-600 hover:bg-slate-50'} ${can(b.dataset.hak) ? '' : 'hidden'}`;
  });
  $('kerja-title').textContent = w ? kerjaTitle(w) : 'Jadwal Kerja';
  $('btn-kerja-today').classList.toggle('hidden', !state.kerjaDate);
  $('btn-kerja-print').disabled = !w;
  if (!w) {
    $('kerja-top').innerHTML = '';
    $('kerja-table').innerHTML = '<p class="text-xs text-slate-400 text-center py-6">Memuat jadwal kerja...</p>';
    return;
  }
  const atur = canAturKerja();
  const top = [];
  if (w.bentrok.length) {
    top.push(jadwalBox(`${w.bentrok.length} booking di luar jam kerja terapisnya`, w.bentrok.map(b => `
      <div class="rounded-lg border border-slate-200 bg-white p-2.5 flex items-center justify-between gap-2">
        <div class="min-w-0"><p class="font-semibold text-sm text-slate-900 break-words">${escapeHtml(b.nama_pasien)}</p>
        <p class="text-mini text-slate-500">${escapeHtml(formatDateId(b.tanggal))} pukul ${escapeHtml(jamText(b.jam))} • ${escapeHtml(b.alasan)}</p></div>
        <button type="button" data-action="kerja-open-booking" data-id="${escapeHtml(b.tanggal)}" class="${JADWAL_BTN} shrink-0 bg-nbc-green text-white hover:bg-nbc-dark">Buka booking</button>
      </div>`).join(''), 'border-red-200 bg-red-50'));
  }
  const warn = kerjaWarnings(w);
  if (warn.length) top.push(jadwalBox('Shift yang belum terisi', `<ul class="text-xs text-yellow-900 list-disc pl-4 space-y-0.5">${warn.map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul>`, 'border-yellow-300 bg-yellow-50'));
  const kosong = w.staf.filter(s => !s.pola.some(p => Object.values(p.hari).some(Boolean)));
  if (kosong.length && atur) top.push(`<p class="text-xs text-slate-600">Belum punya pola mingguan: <strong>${escapeHtml(kosong.map(s => s.nama).join(', '))}</strong>. Klik namanya untuk mengisi. Terapis yang belum diisi tetap bisa dibooking sepanjang jam buka.</p>`);
  $('kerja-top').innerHTML = top.join('');

  const cell = (s, i) => {
    const x = s.hari[i];
    const h = w.hari[i];
    const body = `<span class="block font-semibold">${escapeHtml(KERJA_LABEL[x.kode] ?? x.kode)}${x.ubah ? ' *' : ''}</span>
      ${x.jam ? `<span class="block text-mini">${jamRange(x.jam)}</span>` : ''}
      ${x.catatan ? `<span class="block text-mini break-words">${escapeHtml(x.catatan)}</span>` : ''}`;
    const cls = `block w-full rounded-lg border px-1.5 py-1.5 text-mini text-center ${KERJA_STYLE[x.kode] ?? 'bg-green-50 text-nbc-green border-green-300'}`;
    const tip = x.ubah && x.oleh ? ` title="Diubah oleh ${escapeHtml(x.oleh)}"` : '';
    return atur && h.buka && h.tanggal >= w.hariIni
      ? `<button type="button" data-action="kerja-hari" data-id="${escapeHtml(s.id)}" data-to="${h.tanggal}"${tip} class="${cls} hover:ring-2 hover:ring-nbc-green">${body}</button>`
      : `<span${tip} class="${cls}">${body}</span>`;
  };
  const group = (role, label) => {
    const list = w.staf.filter(s => s.role === role);
    return `<tr><th colspan="8" scope="colgroup" class="text-left text-mini font-bold text-slate-500 px-3 pt-3 pb-1"><span class="sticky left-3">${label}</span></th></tr>` +
      (list.map(s => `<tr>
        <th scope="row" class="sticky left-0 z-10 bg-white text-left px-3 py-1 text-xs font-semibold text-slate-900 min-w-[6.5rem] max-w-[10rem] break-words">
          ${atur ? `<button type="button" data-action="kerja-pola" data-id="${escapeHtml(s.id)}" title="Atur pola mingguan" class="text-left text-nbc-green underline underline-offset-2 hover:text-nbc-dark">${escapeHtml(s.nama)}</button>` : escapeHtml(s.nama)}</th>
        ${w.hari.map((h, i) => `<td class="p-1 align-top min-w-[5.5rem]">${cell(s, i)}</td>`).join('')}
      </tr>`).join('') || '<tr><td colspan="8" class="px-3 py-1 text-xs text-slate-400">Belum ada akun aktif.</td></tr>');
  };
  $('kerja-table').innerHTML = `<table class="w-full border-collapse">
    <thead><tr><th scope="col" class="sticky left-0 z-10 bg-white text-left px-3 py-2 text-xs font-bold text-slate-700">Staf</th>
      ${w.hari.map(h => `<th scope="col" class="px-1 py-2 text-center text-mini ${h.tanggal === w.hariIni ? 'text-nbc-green' : 'text-slate-700'}">
        <span class="block font-bold">${HARI[weekday(h.tanggal)]}</span><span class="block font-normal">${Number(h.tanggal.slice(8))}/${Number(h.tanggal.slice(5, 7))}</span>
        <span class="block font-normal text-slate-500">${h.buka ? jamRange(h.buka) : 'tutup'}</span></th>`).join('')}</tr></thead>
    <tbody>${group('admin', 'ADMIN')}${group('terapis', 'TERAPIS')}</tbody></table>`;
}

function kerjaSavedToast(nama, terdampak) {
  if (terdampak) showToast(`Jadwal ${nama} tersimpan, tetapi ${terdampak} booking kini di luar jam kerjanya. Lihat daftar merah di atas.`, 'warning');
  else showToast(`Jadwal ${nama} tersimpan.`);
}

// ---- Ubah satu tanggal ----
function openKerjaHari(id, tanggal) {
  const w = state.kerja;
  const s = w && w.staf.find(x => String(x.id) === String(id));
  const i = w ? w.hari.findIndex(h => h.tanggal === tanggal) : -1;
  if (!s || i < 0) return;
  const x = s.hari[i];
  state.kerjaForm = { id: s.id, tanggal, nama: s.nama };
  $('kerja-hari-title').textContent = s.nama;
  $('kerja-hari-tanggal').textContent = formatSessionDate(tanggal);
  $('kerja-hari-kode').innerHTML = '<option value="">Ikuti pola mingguan</option>' +
    [...shiftOptions(w.hari[i], s.role), ...['libur', 'izin', 'sakit'].map(k => ({ kode: k, label: KERJA_LABEL[k] }))]
      .map(o => `<option value="${o.kode}">${escapeHtml(o.label)}</option>`).join('');
  $('kerja-hari-kode').value = x.ubah ? x.kode : '';
  $('kerja-hari-catatan').value = x.ubah ? x.catatan : '';
  $('kerja-hari-info').textContent = x.ubah && x.oleh ? `Terakhir diubah oleh ${x.oleh}.` : '';
  openModal('modal-kerja-hari');
}

function handleKerjaHariSubmit(e) {
  e.preventDefault();
  const form = state.kerjaForm;
  if (!form) return;
  if (state.jadwalBusy) return showToast('Masih memproses aksi sebelumnya. Coba lagi sebentar.', 'warning');
  runJadwalAction($('btn-kerja-hari-save'), 'Menyimpan...', async () => {
    const res = await apiPost({ action: 'save_hari_kerja', user_id: form.id, tanggal: form.tanggal,
      kode: $('kerja-hari-kode').value, catatan: $('kerja-hari-catatan').value.trim() });
    if (!res.ok) throw new Error(res.error || 'Gagal menyimpan jadwal kerja.');
    closeModal('modal-kerja-hari');
    kerjaSavedToast(form.nama, res.terdampak);
  });
}

// ---- Pola mingguan ----
function openKerjaPola(id) {
  const w = state.kerja;
  const s = w && w.staf.find(x => String(x.id) === String(id));
  if (!s) return;
  const last = s.pola[s.pola.length - 1];
  state.kerjaForm = { id: s.id, nama: s.nama };
  $('kerja-pola-title').textContent = `Pola Mingguan: ${s.nama}`;
  $('kerja-pola-mulai').min = w.hariIni;
  $('kerja-pola-mulai').value = last && last.mulai > w.hariIni ? last.mulai : w.hariIni;
  $('kerja-pola-info').textContent = last
    ? `Pola tersimpan berlaku sejak ${formatDateId(last.mulai)}${last.oleh ? `, diisi oleh ${last.oleh}` : ''}.` : '';
  $('kerja-pola-hari').innerHTML = [1, 2, 3, 4, 5, 6, 0].map(h => {
    const m = w.mingguan[h];
    if (!m.buka) return `<div class="flex items-center gap-3 text-sm"><span class="w-16">${HARI[h]}</span><span class="text-slate-400">Klinik tutup</span></div>`;
    const opts = [...shiftOptions(m, s.role), { kode: 'libur', label: 'Libur' }];
    return `<div class="flex items-center gap-3 text-sm"><label for="kerja-pola-${h}" class="w-16 shrink-0">${HARI[h]}</label>
      <select id="kerja-pola-${h}" class="${SELECT_CLS}"><option value="">-- Belum diisi --</option>${opts.map(o => `<option value="${o.kode}">${escapeHtml(o.label)}</option>`).join('')}</select></div>`;
  }).join('');
  [0, 1, 2, 3, 4, 5, 6].forEach(h => {
    const el = $(`kerja-pola-${h}`);
    if (!el) return;
    el.value = last ? last.hari[h] : '';
    if (el.selectedIndex < 0) el.value = ''; // shift lama yang kini di luar jam buka
  });
  openModal('modal-kerja-pola');
}

async function handleKerjaPolaSubmit(e) {
  e.preventDefault();
  const form = state.kerjaForm;
  if (!form) return;
  if (state.jadwalBusy) return showToast('Masih memproses aksi sebelumnya. Coba lagi sebentar.', 'warning');
  const hari = {};
  for (let h = 0; h < 7; h++) hari[h] = $(`kerja-pola-${h}`) ? $(`kerja-pola-${h}`).value : '';
  if (!Object.values(hari).some(Boolean) && !await tanyaUser({
    jenis: 'peringatan', judul: 'Semua hari dikosongkan', isi: `${form.nama} akan dianggap tidak punya pola tetap.`, ya: 'Lanjutkan', tidak: 'Kembali'
  })) return;
  runJadwalAction($('btn-kerja-pola-save'), 'Menyimpan...', async () => {
    const res = await apiPost({ action: 'save_pola_kerja', user_id: form.id, mulai: $('kerja-pola-mulai').value, hari });
    if (!res.ok) throw new Error(res.error || 'Gagal menyimpan pola mingguan.');
    closeModal('modal-kerja-pola');
    kerjaSavedToast(form.nama, res.terdampak);
  });
}

// ---- Cetak A4 mendatar, hitam-putih ----
function kerjaPrintHtml(w) {
  const td = 'border:1px solid #000; padding:4px; text-align:center; vertical-align:top; font-size:11px;';
  const row = s => `<tr><td style="${td} text-align:left; font-weight:700;">${escapeHtml(s.nama)}</td>${s.hari.map(x => `<td style="${td}">${
    x.kode ? escapeHtml(KERJA_LABEL[x.kode] ?? x.kode) : '-'}${x.ubah ? ' *' : ''}${x.jam ? `<br><span style="font-size:10px;">${jamRange(x.jam)}</span>` : ''}</td>`).join('')}</tr>`;
  const group = (role, label) => {
    const list = w.staf.filter(s => s.role === role);
    return list.length ? `<tr><td colspan="8" style="${td} text-align:left; font-weight:700;">${label}</td></tr>${list.map(row).join('')}` : '';
  };
  return `<style>@media print { @page { size: A4 landscape; margin: 12mm; }
      #print-area > div { max-width: none !important; margin: 0 !important; padding: 0 !important; border: none !important; box-shadow: none !important; } }</style>
    <div style="border-bottom:2px solid #000; padding-bottom:8px; margin-bottom:12px;">
      <h2 style="font-size:18px; font-weight:700; margin:0;">RUMAH SEHAT NBC</h2>
      <p style="font-size:12px; margin:2px 0 0;"><strong>Jadwal Kerja Staf</strong>, ${escapeHtml(kerjaTitle(w))}</p>
    </div>
    <table style="width:100%; border-collapse:collapse; table-layout:fixed;">
      <thead><tr><th style="${td}">Staf</th>${w.hari.map(h => `<th style="${td}">${HARI[weekday(h.tanggal)]}<br><span style="font-weight:400;">${escapeHtml(formatDateId(h.tanggal))}</span></th>`).join('')}</tr></thead>
      <tbody>${group('admin', 'Admin')}${group('terapis', 'Terapis')}</tbody>
    </table>
    <p style="font-size:10px; margin:8px 0 0;">* berbeda dari pola mingguan. Tanda "-" berarti belum diisi.</p>`;
}

function printKerja() {
  if (!state.kerja) return;
  $('print-title').textContent = 'Cetak Jadwal Kerja';
  $('print-content').innerHTML = kerjaPrintHtml(state.kerja);
  openModal('print-area');
}

// ---------------- Menu CRM ----------------
const CRM_BAGIAN = [['perlu', 'Perlu Dihubungi', 'lihat_crm'], ['riwayat', 'Riwayat Pesan', 'lihat_crm'], ['template', 'Template Pesan', 'atur_pesan'], ['otomatis', 'Pesan Otomatis', 'atur_pesan']];
const PESAN_CARA = [['otomatis', 'Otomatis'], ['manual', 'Manual'], ['mati', 'Mati']];
const PESAN_BADGE = {
  Terkirim: 'bg-green-50 text-nbc-green border-green-200', Gagal: 'bg-red-50 text-nbc-red border-red-200', Ditandai: 'bg-slate-50 text-slate-600 border-slate-300',
  Menunggu: 'bg-yellow-50 text-yellow-900 border-yellow-300', Mengirim: 'bg-yellow-50 text-yellow-900 border-yellow-300', Dilewati: 'bg-slate-50 text-slate-600 border-slate-300'
};
// Contoh untuk pratinjau template
const PESAN_CONTOH = {
  sapaan: 'Ibu', nama: 'Siti Aminah', no_rm: '000123', kode: '000123-2912', hari_tanggal: 'Selasa, 29 Des 2026', jam: '10.00',
  terapis: 'Ani', sesi: 'Sesi 4 dari 10', jadwal_lama: 'Senin, 28 Des 2026 pukul 09.00'
};

// Harus sama dengan isiTemplate_ di Code.gs (dijaga tests/crm.test.js)
function isiTemplate(teks, data) {
  return String(teks).split('\n')
    .filter(b => (b.match(/\{\w+\}/g) || []).every(k => k === '{sapaan}' || data[k.slice(1, -1)]))
    .map(b => b.replace(/\{(\w+)\}/g, (_, k) => data[k] || '').replace(/ {2,}/g, ' ').trim())
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function pesanWaktu(iso) {
  return `${formatDateId(iso)} ${formatTimeId(iso)}`;
}

function resetCrm() {
  state.crm = null;
  state.crmBagian = 'perlu';
  state.crmSeq += 1;
  state.riwayatPesan = null;
  state.templatePesan = [];
  state.pesanOtomatis = null;
  $('otomatis-mode').innerHTML = '';
  $('otomatis-status').innerHTML = '';
  state.pesan = null;
  state.pesanSeq += 1;
  ['pesan-teks', 'template-teks', 'riwayat-pesan-cari'].forEach(id => { $(id).value = ''; });
  ['pesan-nama', 'pesan-info'].forEach(id => { $(id).textContent = ''; });
  ['pesan-jenis', 'template-jenis', 'template-kata', 'riwayat-pesan-isi'].forEach(id => { $(id).innerHTML = ''; });
  $('template-pratinjau').textContent = '';
  renderCrm();
}

function setCrmBagian(id) {
  state.crmBagian = id;
  renderCrm();
  return loadCrm();
}

async function loadCrm(btn = null) {
  if (!state.user || !isConfigured() || !can('lihat_crm')) return;
  const seq = ++state.crmSeq;
  const bagian = state.crmBagian;
  setLoadingButton(btn, true, 'Mencari...');
  renderCrm();
  try {
    const res = await apiGet(bagian === 'perlu' ? { action: 'crm' }
      : bagian === 'riwayat' ? { action: 'riwayat_pesan', q: $('riwayat-pesan-cari').value.trim() } : { action: bagian === 'otomatis' ? 'pesan_otomatis' : 'template_pesan' });
    if (seq !== state.crmSeq || !state.user) return;
    if (!res.ok) throw new Error(res.error || 'Gagal memuat CRM.');
    if (bagian === 'perlu') state.crm = res.data;
    if (bagian === 'riwayat') state.riwayatPesan = { jumlah: res.jumlah, data: res.data };
    if (bagian === 'otomatis') {
      state.pesanOtomatis = res.data;
      renderPesanOtomatis();
    }
    if (bagian === 'template') {
      state.templatePesan = res.data;
      const jenis = $('template-jenis').value;
      $('template-jenis').innerHTML = res.data.map(t => `<option value="${escapeHtml(t.jenis)}">${escapeHtml(t.judul)}</option>`).join('');
      if (res.data.some(t => t.jenis === jenis)) $('template-jenis').value = jenis;
      renderTemplate();
    }
    renderCrm();
  } catch (err) {
    if (seq === state.crmSeq) {
      renderCrm('Data belum bisa dimuat. Tekan Refresh untuk mencoba lagi.');
      showToast(err.message, 'error');
    }
  } finally {
    setLoadingButton(btn, false);
  }
}

function renderCrm(pesan = 'Memuat...') {
  $('crm-bagian').innerHTML = CRM_BAGIAN.filter(b => can(b[2])).map(([id, label]) => {
    const on = state.crmBagian === id;
    return `<button type="button" data-action="crm-bagian" data-id="${id}" aria-pressed="${on}" class="px-3 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap ${on ? 'bg-nbc-green text-white' : 'text-slate-600 bg-white hover:bg-slate-50 border border-slate-200'}">${label}</button>`;
  }).join('');
  CRM_BAGIAN.forEach(([id]) => $(`crm-${id}`).classList.toggle('hidden', state.crmBagian !== id));
  const kosong = teks => `<p class="text-xs text-slate-500 text-center py-8">${escapeHtml(teks)}</p>`;
  $('crm-perlu').innerHTML = state.crm ? renderPerluDihubungi(state.crm) : kosong(pesan);
  const r = state.riwayatPesan;
  $('riwayat-pesan-isi').innerHTML = !r ? kosong(pesan) : !r.data.length ? kosong('Belum ada pesan yang cocok.')
    : r.data.map(renderRiwayatPesan).join('') + (r.jumlah > r.data.length ? kosong(`Menampilkan ${r.data.length} terbaru dari ${r.jumlah} pesan. Cari nama atau No RM untuk mempersempit.`) : '');
}

function renderCrmItem(i) {
  const ref = i.booking_id ? `data-id="${escapeHtml(i.booking_id)}"` : `data-patient="${escapeHtml(i.patient_id)}" data-tanggal="${escapeHtml(i.tanggal)}"`;
  const tombol = (action, label, style) => `<button type="button" data-action="${action}" ${ref} data-jenis="${escapeHtml(i.jenis)}" class="${JADWAL_BTN} ${style}">${label}</button>`;
  const aksi = [];
  if (can('kirim_wa') && i.no_wa && !i.mati) aksi.push(tombol('crm-pesan', i.sudah ? 'Kirim lagi' : i.gagal ? 'Coba kirim lagi' : 'Kirim WA', i.sudah ? 'border border-slate-300 text-slate-600 hover:bg-slate-50' : 'bg-nbc-green text-white hover:bg-nbc-dark'));
  if (!i.sudah) aksi.push(tombol('crm-tandai', 'Sudah dihubungi', 'border border-slate-300 text-slate-600 hover:bg-slate-50'));
  return `<div class="rounded-lg border border-slate-200 bg-white p-3 space-y-1.5">
      <p class="font-semibold text-sm text-slate-900 break-words">${escapeHtml(i.nama)} <span class="text-xs font-normal text-slate-500">RM ${escapeHtml(i.no_rm)}</span></p>
      <p class="text-xs text-slate-600">${escapeHtml(i.info)}</p>
      ${i.antre ? '<p class="text-xs text-amber-800 font-semibold">WA otomatis menunggu dikirim.</p>' : ''}
      ${i.no_wa ? '' : '<p class="text-xs text-nbc-red font-semibold">Nomor WhatsApp belum diisi.</p>'}
      ${i.gagal ? `<p class="text-xs text-nbc-red break-words">Gagal terkirim ${escapeHtml(pesanWaktu(i.gagal.jam))}: ${escapeHtml(i.gagal.galat)}</p>` : ''}
      ${i.sudah ? `<p class="text-xs text-nbc-green">${i.sudah.status === 'Ditandai' ? 'Ditandai sudah dihubungi' : 'WA terkirim'} ${escapeHtml(pesanWaktu(i.sudah.jam))} oleh ${escapeHtml(i.sudah.oleh)}</p>` : ''}
      <div class="flex flex-wrap gap-1.5">${aksi.join('')}</div>
    </div>`;
}

// Peringatan bila perangkat WA klinik terputus dari WooWa
function renderPerangkatWa(list) {
  const putus = (list || []).filter(p => p.putus);
  if (!putus.length) return '';
  const semua = putus.length === list.length;
  return `<div role="alert" class="rounded-lg border p-3 text-xs ${semua ? 'border-red-200 bg-red-50 text-nbc-red' : 'border-yellow-300 bg-yellow-50 text-yellow-900'}">
      <p class="font-bold">${semua ? 'WhatsApp klinik terputus, pesan tidak bisa terkirim.' : 'Sebagian perangkat WhatsApp terputus. Pesan masih terkirim lewat perangkat lain.'}</p>
      <p class="mt-1">${putus.map(p => `${escapeHtml(p.nama)} sejak ${escapeHtml(pesanWaktu(p.putus))}`).join(', ')}. Sambungkan ulang di dashboard WooWa dengan memindai kode QR dari HP klinik. Peringatan ini hilang setelah perangkat itu berhasil mengirim lagi.</p>
    </div>`;
}

// Pemicu Apps Script berjalan tiap 5 menit; lebih dari 20 menit diam berarti ada masalah
function pengirimMati(jalan) {
  return !jalan || Date.now() - Date.parse(jalan) > 20 * 60 * 1000;
}

function renderPengirimMati(o) {
  if (!o || !o.aktif || !pengirimMati(o.jalan)) return '';
  return `<div role="alert" class="rounded-lg border border-red-200 bg-red-50 text-nbc-red p-3 text-xs">
      <p class="font-bold">Pesan otomatis tidak terkirim karena pengirimnya tidak berjalan.</p>
      <p class="mt-1">${o.jalan ? `Terakhir berjalan ${escapeHtml(pesanWaktu(o.jalan))}.` : 'Belum pernah berjalan.'} Administrator perlu memeriksa pemicu <b>jalankanPesanOtomatis</b> di Apps Script, menu Triggers. Sementara itu kirim WA secara manual.</p>
    </div>`;
}

function renderPerluDihubungi(crm) {
  const grid = list => `<div class="grid grid-cols-1 lg:grid-cols-2 gap-2">${list.map(renderCrmItem).join('')}</div>`;
  const isi = crm.kelompok.filter(k => k.item.length).map(k => {
    const perlu = k.item.filter(i => !i.sudah);
    const sudah = k.item.filter(i => i.sudah);
    return `<section class="space-y-2"><h3 class="font-bold text-sm text-slate-900">${escapeHtml(k.judul)} (${perlu.length})</h3>
      ${perlu.length ? grid(perlu) : '<p class="text-xs text-slate-500">Semua sudah dihubungi.</p>'}
      ${sudah.length ? `<details><summary class="cursor-pointer text-xs font-semibold text-nbc-green">Sudah dihubungi (${sudah.length})</summary><div class="mt-2">${grid(sudah)}</div></details>` : ''}</section>`;
  });
  return renderPengirimMati(crm.otomatis) + renderPerangkatWa(crm.perangkat) + (isi.join('') || '<p class="text-xs text-slate-500 text-center py-8">Tidak ada pasien yang perlu dihubungi.</p>');
}

function renderRiwayatPesan(m) {
  return `<div class="rounded-lg border border-slate-200 bg-white p-3">
      <div class="flex items-start justify-between gap-2">
        <p class="font-semibold text-sm text-slate-900 min-w-0 break-words">${escapeHtml(m.nama)} <span class="text-xs font-normal text-slate-500">RM ${escapeHtml(m.no_rm)}</span></p>
        <span class="shrink-0 px-2 py-0.5 rounded-full border text-mini font-semibold ${PESAN_BADGE[m.status] || ''}">${escapeHtml(m.status)}</span>
      </div>
      <p class="text-xs text-slate-600 mt-1">${escapeHtml(m.judul)} • ${escapeHtml(pesanWaktu(m.jam))} • ${escapeHtml(m.oleh)}${m.cara === 'Otomatis' ? ' (otomatis)' : ''}</p>
      ${m.galat ? `<p class="text-xs ${m.status === 'Dilewati' ? 'text-slate-600' : 'text-nbc-red'} mt-1 break-words">${escapeHtml(m.galat)}</p>` : ''}
      ${m.teks ? `<details class="mt-1"><summary class="cursor-pointer text-xs font-semibold text-nbc-green">Isi pesan</summary><p class="mt-1 text-xs text-slate-700 whitespace-pre-wrap break-words">${escapeHtml(m.teks)}</p></details>` : ''}
    </div>`;
}

function crmRef(btn) {
  return btn.dataset.id ? { booking_id: btn.dataset.id } : { patient_id: btn.dataset.patient, tanggal: btn.dataset.tanggal };
}

// ---- Jendela kirim pesan ----
// Tanpa `jenis` (kartu booking): pilih yang belum pernah terkirim
async function openPesan(ref, btn, jenis = '') {
  const seq = ++state.pesanSeq;
  setLoadingButton(btn, true, 'Menyiapkan...');
  try {
    const res = await apiGet({ action: 'pesan', ...ref });
    if (seq !== state.pesanSeq || !state.user) return;
    if (!res.ok) throw new Error(res.error || 'Gagal menyiapkan pesan.');
    const d = res.data;
    state.pesan = { ref, data: d };
    const pilih = d.pilihan.find(p => p.jenis === jenis) || d.pilihan.find(p => !p.terkirim) || d.pilihan[0];
    $('pesan-nama').textContent = `${d.nama} (RM ${d.no_rm})`;
    $('pesan-jenis').innerHTML = d.pilihan.map(p => `<option value="${escapeHtml(p.jenis)}">${escapeHtml(p.judul)}</option>`).join('');
    $('pesan-jenis').value = pilih.jenis;
    renderPesan();
    openModal('modal-pesan');
  } catch (err) {
    if (seq === state.pesanSeq) showToast(err.message, 'error');
  } finally {
    setLoadingButton(btn, false);
  }
}

function renderPesan() {
  const d = state.pesan && state.pesan.data;
  const p = d && d.pilihan.find(x => x.jenis === $('pesan-jenis').value);
  if (!p) return;
  $('pesan-teks').value = p.teks;
  $('pesan-info').textContent = !d.no_wa ? 'Nomor WhatsApp pasien belum diisi. Lengkapi di menu Pasien.'
    : p.terkirim ? `Pesan ini sudah dikirim ${pesanWaktu(p.terkirim.jam)} oleh ${p.terkirim.oleh}.` : `Dikirim ke +${d.no_wa}`;
  $('pesan-info').className = `text-xs ${!d.no_wa ? 'text-nbc-red font-semibold' : p.terkirim ? 'text-amber-800 font-semibold' : 'text-slate-500'}`;
  $('btn-pesan-kirim').disabled = !d.no_wa;
}

async function handleKirimPesan(e) {
  e.preventDefault();
  if (!state.pesan) return;
  const { ref, data } = state.pesan;
  const jenis = $('pesan-jenis').value;
  const btn = $('btn-pesan-kirim');
  const yakinUlang = async oleh => await tanyaUser({
    jenis: 'peringatan', judul: 'Kirim sekali lagi?', isi: `Pesan ini sudah pernah dikirim ke ${data.nama} oleh ${oleh}.`, ya: 'Kirim lagi'
  });
  const lama = data.pilihan.find(p => p.jenis === jenis).terkirim;
  if (lama && !await yakinUlang(lama.oleh)) return;
  const kirim = ulang => apiPost({ action: 'kirim_pesan', ...ref, jenis, teks: $('pesan-teks').value, ulang });
  setLoadingButton(btn, true, 'Mengirim...');
  try {
    let res = await kirim(!!lama);
    if (!res.ok && res.code === 'SUDAH') { // petugas lain mengirimnya setelah jendela ini dibuka
      if (!await yakinUlang(res.data.oleh)) return;
      res = await kirim(true);
    }
    if (!res.ok) throw new Error(res.error || 'Gagal mengirim pesan.');
    closeModal('modal-pesan');
    showToast(res.tercatat ? `WA terkirim ke ${data.nama}.` : `WA terkirim ke ${data.nama}, tetapi riwayatnya gagal dicatat. Jangan kirim ulang.`, res.tercatat ? 'success' : 'warning');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoadingButton(btn, false);
  }
  if (currentTab() === 'crm') loadCrm();
}

async function handleTandaiPesan(btn) {
  setLoadingButton(btn, true, 'Menyimpan...');
  try {
    const res = await apiPost({ action: 'tandai_pesan', ...crmRef(btn), jenis: btn.dataset.jenis });
    if (!res.ok) throw new Error(res.error || 'Gagal menyimpan.');
    showToast('Ditandai sudah dihubungi.');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoadingButton(btn, false);
  }
  loadCrm();
}

// ---- Template pesan ----
function templateTerpilih() {
  return state.templatePesan.find(t => t.jenis === $('template-jenis').value);
}

function renderTemplate() {
  const t = templateTerpilih();
  if (!t) return;
  $('template-teks').value = t.teks;
  $('template-kata').innerHTML = t.kata.map(k => `<button type="button" data-action="template-kata" data-id="${escapeHtml(k)}" title="Contoh: ${escapeHtml(PESAN_CONTOH[k])}" class="px-2 py-1 rounded border border-slate-300 bg-white text-xs text-slate-700 hover:bg-green-50">{${escapeHtml(k)}}</button>`).join('');
  $('template-info').textContent = t.diubah ? `Diubah ${pesanWaktu(t.diubah.jam)} oleh ${t.diubah.oleh}.` : 'Kalimat bawaan.';
  $('btn-template-bawaan').classList.toggle('hidden', !t.diubah);
  renderTemplatePratinjau();
}

function renderTemplatePratinjau() {
  $('template-pratinjau').textContent = isiTemplate($('template-teks').value, PESAN_CONTOH);
}

function sisipKata(kata) {
  const el = $('template-teks');
  el.setRangeText(`{${kata}}`, el.selectionStart, el.selectionEnd, 'end');
  el.focus();
  renderTemplatePratinjau();
}

async function simpanTemplate(teks, btn) {
  const t = templateTerpilih();
  if (!t) return;
  if (btn === $('btn-template-save') && !teks.trim()) return showToast('Isi pesan masih kosong.', 'warning');
  setLoadingButton(btn, true, 'Menyimpan...');
  try {
    const res = await apiPost({ action: 'save_template', jenis: t.jenis, teks });
    if (!res.ok) throw new Error(res.error || 'Gagal menyimpan template.');
    showToast(`Template ${t.judul} tersimpan.`);
    await loadCrm();
  } catch (err) {
    showToast(err.message, 'error'); // isian tetap di layar
  } finally {
    setLoadingButton(btn, false);
  }
}

// ---- Pesan otomatis ----
function renderPesanOtomatis() {
  const o = state.pesanOtomatis;
  if (!o) return;
  $('otomatis-aktif').checked = o.aktif;
  $('otomatis-jam').value = String(o.jam);
  $('otomatis-mode').innerHTML = o.jenis.map(j => `<div class="flex items-center justify-between gap-3 py-2 border-b border-slate-100">
      <label for="otomatis-${escapeHtml(j.jenis)}" class="text-sm text-slate-800 min-w-0">${escapeHtml(j.judul)}</label>
      <select id="otomatis-${escapeHtml(j.jenis)}" data-jenis="${escapeHtml(j.jenis)}" class="shrink-0 rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-nbc-green">
        ${PESAN_CARA.map(([id, label]) => `<option value="${id}" ${o.mode[j.jenis] === id ? 'selected' : ''}>${label}</option>`).join('')}</select>
    </div>`).join('');
  const mati = pengirimMati(o.jalan);
  $('otomatis-status').innerHTML = `
    <p class="font-bold ${o.aktif && !mati ? 'text-nbc-green' : 'text-slate-900'}">${o.aktif ? 'Pesan otomatis menyala' : 'Pesan otomatis mati'}</p>
    <p class="${mati ? 'text-nbc-red font-semibold' : 'text-slate-600'}">${o.jalan ? `Pengirim terakhir berjalan ${escapeHtml(pesanWaktu(o.jalan))}.` : 'Pengirim belum pernah berjalan.'}${mati ? ' Pasang atau periksa pemicu jalankanPesanOtomatis di Apps Script, menu Triggers.' : ''}</p>
    <p class="text-slate-600">Menunggu dikirim: ${Number(o.menunggu)}.${o.diubah ? ` Pengaturan diubah ${escapeHtml(pesanWaktu(o.diubah.jam))} oleh ${escapeHtml(o.diubah.oleh)}.` : ''}</p>`;
}

async function simpanPesanOtomatis(e) {
  e.preventDefault();
  if (!state.pesanOtomatis) return;
  const mode = {};
  $('otomatis-mode').querySelectorAll('select').forEach(s => { mode[s.dataset.jenis] = s.value; });
  const data = { aktif: $('otomatis-aktif').checked, jam: Number($('otomatis-jam').value), mode };
  if (data.aktif && !state.pesanOtomatis.aktif && !await tanyaUser({
    jenis: 'peringatan', judul: 'Nyalakan pesan otomatis?', ya: 'Ya, nyalakan',
    isi: `WA akan dikirim ke pasien sungguhan tanpa diperiksa dulu. Bila sekarang sudah lewat pukul ${jamText(`${String(data.jam).padStart(2, '0')}:00`)}, pengingat untuk besok dikirim dalam beberapa menit.`
  })) return;
  const btn = $('btn-otomatis-save');
  setLoadingButton(btn, true, 'Menyimpan...');
  try {
    const res = await apiPost({ action: 'save_pesan_otomatis', data });
    if (!res.ok) throw new Error(res.error || 'Gagal menyimpan pengaturan.');
    showToast(data.aktif ? 'Tersimpan. Pesan otomatis menyala.' : 'Tersimpan. Pesan otomatis mati.');
    await loadCrm();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoadingButton(btn, false);
  }
}

// ---------------- Menu Upah Terapis ----------------
// Hitungan dilakukan server; tampilan tidak pernah menghitung upah sendiri.
function rupiah(n) {
  if (n === null || n === undefined) return 'Tarif belum diisi';
  return `${n < 0 ? '-' : ''}Rp ${Math.abs(n).toLocaleString('id-ID')}`;
}

function hariTanggal(iso) {
  return `${HARI[weekday(iso)]}, ${formatDateId(iso)}`;
}

async function loadUpah(tanggal = state.upah ? state.upah.bayar : '', btn = null) {
  if (!state.user || !isConfigured() || !can('upah')) return;
  const seq = ++state.upahSeq;
  setLoadingButton(btn, true, 'Memuat...');
  if (!state.upah) renderUpah('Memuat upah...');
  try {
    const res = await apiGet({ action: 'upah', tanggal });
    if (seq !== state.upahSeq || !state.user) return;
    if (!res.ok) throw new Error(res.error || 'Gagal memuat upah.');
    state.upah = res.data;
    renderUpah();
  } catch (err) {
    if (seq !== state.upahSeq) return;
    if (!state.upah) renderUpah('Upah belum bisa dimuat. Buka menu ini lagi untuk mencoba ulang.');
    showToast(err.message, 'error');
  } finally {
    if (btn && btn.isConnected) setLoadingButton(btn, false);
  }
}

function upahRincian(items) {
  return `<details class="mt-2"><summary class="cursor-pointer text-xs font-semibold text-nbc-green">Rincian ${items.length} tindakan</summary>
    <div class="overflow-x-auto"><table class="w-full mt-2 text-xs"><thead><tr class="text-left text-slate-500 border-b border-slate-200">
      <th class="py-1 pr-2 font-semibold">Tanggal</th><th class="py-1 pr-2 font-semibold">No. RM</th><th class="py-1 pr-2 font-semibold">Tindakan</th><th class="py-1 font-semibold text-right">Upah</th></tr></thead>
      <tbody>${items.map(i => `<tr class="border-b border-slate-100"><td class="py-1 pr-2 whitespace-nowrap">${escapeHtml(formatDateId(i.tanggal))}${i.susulan ? ' <span class="text-amber-800 font-semibold">susulan</span>' : ''}</td>
        <td class="py-1 pr-2">${escapeHtml(i.no_rm)}</td><td class="py-1 pr-2">${escapeHtml(i.jenis)}</td>
        <td class="py-1 text-right whitespace-nowrap ${i.nominal === null ? 'text-nbc-red font-semibold' : ''}">${rupiah(i.nominal)}</td></tr>`).join('')}</tbody></table></div></details>`;
}

function upahWarning(judul, baris, saran) {
  return !baris.length ? '' : `<details class="rounded-xl border border-yellow-300 bg-yellow-50 px-4 py-2.5 text-xs text-yellow-900">
    <summary class="cursor-pointer font-semibold">${escapeHtml(judul)}</summary><p class="mt-1">${escapeHtml(saran)}</p>
    <ul class="mt-1 list-disc pl-5 space-y-0.5">${baris.map(b => `<li>${escapeHtml(b)}</li>`).join('')}</ul></details>`;
}

function renderUpah(pesan = '') {
  const u = state.upah;
  $('upah-jadwal').innerHTML = !u ? '' : `
    <div>
      <p class="font-bold text-slate-900">Bayar ${escapeHtml(hariTanggal(u.bayar))}</p>
      <p class="text-xs text-slate-500 mt-0.5">Untuk terapi ${escapeHtml(hariTanggal(u.mulai))} sampai ${escapeHtml(hariTanggal(u.akhir))}</p>
    </div>
    <div class="flex gap-2">${[[u.sebelum, 'Sebelumnya'], [u.sesudah, 'Berikutnya']].map(([t, label]) =>
    `<button type="button" data-action="upah-tanggal" data-id="${escapeHtml(t)}" ${t ? '' : 'disabled'} class="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-50 disabled:opacity-40">${label}</button>`).join('')}</div>`;
  if (!u) {
    $('upah-peringatan').innerHTML = '';
    $('upah-isi').innerHTML = `<p class="text-xs text-slate-500 text-center py-8">${escapeHtml(pesan)}</p>`;
    return;
  }
  const baris = t => `${t.nama}: ${t.jenis}, ${formatDateId(t.tanggal)}, RM ${t.no_rm}`;
  const lewat = u.lewat.filter(t => t !== u.bayar);
  $('upah-peringatan').innerHTML = [
    lewat.length ? `<div class="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-nbc-red font-semibold flex flex-wrap items-center gap-2">Upah yang lewat jadwal belum dibayar:
      ${lewat.map(t => `<button type="button" data-action="upah-tanggal" data-id="${escapeHtml(t)}" class="underline">${escapeHtml(hariTanggal(t))}</button>`).join(' ')}</div>` : '',
    upahWarning(`${u.belumSelesai.length} tindakan belum dihitung`, u.belumSelesai.map(t => `${baris(t)}. ${t.alasan}`),
      'Hanya tindakan yang antreannya sudah ditekan Selesai yang dihitung. RM yang tidak lewat antrean dibayar lewat Tambahan.'),
    upahWarning(`${u.berubah.length} tindakan berubah setelah dibayar`, u.berubah.map(t => `${baris(t)}, ${rupiah(t.nominal)}`),
      'RM atau antreannya diubah setelah upahnya dibayar. Bila perlu, perbaiki lewat Tambahan atau Potongan di pembayaran berikutnya.'),
    upahWarning('Ada nama terapis yang tidak bisa dicocokkan dengan satu akun', u.namaAsing.map(([n, j]) => `${n}: ${j} tindakan`),
      'Nama di RM tidak sama dengan akun mana pun, atau dipakai lebih dari satu akun. Tindakannya tidak dihitung.')
  ].join('');

  const kartu = (x, status, kanan, bawah) => `<div class="bg-white rounded-xl border border-slate-200 p-4">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0"><h3 class="font-bold text-sm text-slate-900 break-words">${escapeHtml(x.nama)}</h3>
          <p class="text-xs text-slate-500 mt-0.5">${x.no_id ? `No. ID ${escapeHtml(x.no_id)} • ` : ''}${x.item.length} tindakan</p></div>
        <div class="text-right shrink-0"><p class="font-bold text-slate-900">${kanan}</p>${status}</div>
      </div>${upahRincian(x.item)}${bawah}</div>`;
  const label = (teks, warna) => `<span class="inline-block mt-1 text-mini font-semibold rounded px-2 py-0.5 border ${warna}">${teks}</span>`;
  const belum = u.belum.map(x => {
    const kurang = x.item.some(i => i.nominal === null);
    const tombol = !u.bisaBayar ? `<p class="text-xs text-slate-500 mt-3">Bisa dibayar mulai ${escapeHtml(hariTanggal(u.bayar))}.</p>`
      : kurang ? '<p class="text-xs text-nbc-red font-semibold mt-3">Lengkapi tarifnya dulu sebelum membayar.</p>'
        : `<div class="flex justify-end mt-3"><button type="button" data-action="upah-bayar" data-id="${escapeHtml(x.user_id)}" class="px-4 py-2 rounded-lg bg-nbc-green hover:bg-nbc-dark text-white text-xs font-bold">Bayar</button></div>`;
    return kartu(x, label('Belum dibayar', 'bg-yellow-50 text-amber-800 border-yellow-300'), rupiah(x.subtotal), tombol);
  });
  const dibayar = u.dibayar.map(b => kartu(b, label('Sudah dibayar', 'bg-green-50 text-nbc-green border-green-200'), rupiah(b.total), `
      ${b.penyesuaian ? `<p class="text-xs text-slate-600 mt-2 break-words">${b.penyesuaian > 0 ? 'Tambahan' : 'Potongan'} ${rupiah(Math.abs(b.penyesuaian))}: ${escapeHtml(b.keterangan)}</p>` : ''}
      <p class="text-xs text-slate-500 mt-2">${escapeHtml(b.cara)}, ${escapeHtml(formatDateId(b.jam_bayar))} oleh ${escapeHtml(b.dibayar_oleh)}</p>
      <div class="flex justify-end gap-2 mt-3">
        <button type="button" data-action="upah-batal" data-id="${escapeHtml(b.id)}" class="px-3 py-1.5 rounded-lg border border-red-200 text-nbc-red text-xs font-semibold hover:bg-red-50">Batalkan</button>
        <button type="button" data-action="upah-slip" data-id="${escapeHtml(b.id)}" class="px-3 py-1.5 rounded-lg border border-nbc-green text-nbc-green text-xs font-semibold hover:bg-green-50">Cetak slip</button>
      </div>`));
  $('upah-isi').innerHTML = belum.concat(dibayar).length
    ? `<div class="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">${belum.concat(dibayar).join('')}</div>`
    : `<p class="text-xs text-slate-500 text-center py-8">${u.freelance.length ? 'Belum ada tindakan terapis freelance pada periode ini.' : 'Belum ada akun berjenis Freelance. Ubah di menu Pengaturan, bagian Pengguna.'}</p>`;
}

function openBayarUpah(userId) {
  const x = state.upah && state.upah.belum.find(b => String(b.user_id) === String(userId));
  if (!x) return;
  $('form-upah').reset();
  state.upahForm = { user_id: x.user_id, bayar: state.upah.bayar, jumlah: x.item.length, subtotal: x.subtotal };
  $('upah-nama').textContent = x.nama;
  $('upah-ringkas').textContent = `${x.item.length} tindakan, ${rupiah(x.subtotal)}`;
  renderUpahTotal();
  openModal('modal-upah');
}

function upahPenyesuaian() {
  const arah = Number($('upah-arah').value);
  return arah ? arah * Number($('upah-nominal').value || 0) : 0;
}

function renderUpahTotal() {
  const ada = $('upah-arah').value !== '0';
  $('upah-sesuai').classList.toggle('hidden', !ada);
  $('upah-nominal').required = ada;
  $('upah-keterangan').required = ada;
  $('upah-total').textContent = rupiah((state.upahForm ? state.upahForm.subtotal : 0) + upahPenyesuaian());
}

async function handleBayarUpah(e) {
  e.preventDefault();
  if (!state.upahForm) return;
  const btn = $('btn-upah-bayar');
  setLoadingButton(btn, true, 'Menyimpan...');
  try {
    const res = await apiPost({ action: 'bayar_upah', ...state.upahForm, penyesuaian: upahPenyesuaian(),
      keterangan: $('upah-arah').value === '0' ? '' : $('upah-keterangan').value.trim(), cara: $('upah-cara').value });
    if (!res.ok) {
      if (res.code === 'CONFLICT') {
        closeModal('modal-upah');
        loadUpah();
      }
      throw new Error(res.error || 'Gagal menyimpan pembayaran.');
    }
    closeModal('modal-upah');
    state.upahForm = null;
    showToast(`Pembayaran ${$('upah-nama').textContent} sebesar ${rupiah(res.data.total)} tercatat.`);
    await loadUpah();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoadingButton(btn, false);
  }
}

async function handleBatalUpah(id, btn) {
  const b = state.upah && state.upah.dibayar.find(x => String(x.id) === String(id));
  if (!b) return;
  const alasan = await tanyaUser({
    jenis: 'bahaya', judul: `Batalkan pembayaran ${b.nama}?`, isi: `Sebesar ${rupiah(b.total)}. Tindakannya kembali menjadi belum dibayar.`,
    ya: 'Ya, batalkan', tidak: 'Kembali', input: { label: 'Alasan', maks: 200, periksa: v => (v ? '' : 'Isi alasan pembatalan.') }
  });
  if (alasan === null) return;
  setLoadingButton(btn, true, 'Membatalkan...');
  try {
    const res = await apiPost({ action: 'batal_upah', id, alasan });
    if (!res.ok && res.code !== 'CONFLICT') throw new Error(res.error || 'Gagal membatalkan pembayaran.');
    showToast(res.ok ? 'Pembayaran dibatalkan.' : res.error, res.ok ? 'success' : 'warning');
    await loadUpah();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoadingButton(btn, false);
  }
}

// Jenis di pilihan RM, ditambah jenis lain yang masih muncul di data atau sudah bertarif
function tarifJenis() {
  const u = state.upah;
  return [...new Set([...LAYANAN, ...Object.keys(u.tarif.umum), ...Object.values(u.tarif.khusus).flatMap(t => Object.keys(t)),
    ...u.belum.flatMap(b => b.item.map(i => i.jenis))])];
}

function openTarif() {
  if (!state.upah) return;
  $('tarif-untuk').innerHTML = '<option value="">Tarif umum (semua terapis freelance)</option>' +
    state.upah.freelance.map(f => `<option value="${escapeHtml(f.id)}">Khusus ${escapeHtml(f.nama)}</option>`).join('');
  renderTarif();
  openModal('modal-tarif');
}

function renderTarif() {
  const id = $('tarif-untuk').value;
  const { umum, khusus } = state.upah.tarif;
  const isi = id ? khusus[id] || {} : umum;
  $('tarif-catatan').textContent = id ? 'Kosongkan untuk mengikuti tarif umum.' : 'Isi 0 bila tindakan itu memang tidak diupah.';
  $('tarif-isi').innerHTML = tarifJenis().map((j, i) => `<div class="flex items-center gap-3">
    <label for="tarif-${i}" class="flex-1 text-sm text-slate-700">${escapeHtml(j)}</label>
    <input id="tarif-${i}" type="number" inputmode="numeric" min="0" max="10000000" step="1" data-jenis="${escapeHtml(j)}" value="${isi[j] === undefined ? '' : escapeHtml(isi[j])}"
      placeholder="${id && umum[j] !== undefined ? escapeHtml(umum[j]) : 'Rp'}" class="w-32 rounded-lg border border-slate-300 px-3 py-2 text-sm text-right focus:outline-none focus:ring-2 focus:ring-nbc-green"></div>`).join('');
}

async function handleTarifSubmit(e) {
  e.preventDefault();
  const btn = $('btn-tarif-save');
  setLoadingButton(btn, true, 'Menyimpan...');
  try {
    const tarif = {};
    $('tarif-isi').querySelectorAll('[data-jenis]').forEach(el => { tarif[el.dataset.jenis] = el.value === '' ? '' : Number(el.value); });
    const res = await apiPost({ action: 'save_tarif', user_id: $('tarif-untuk').value, tarif });
    if (!res.ok) throw new Error(res.error || 'Gagal menyimpan tarif.');
    closeModal('modal-tarif');
    showToast('Tarif tersimpan.');
    await loadUpah();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoadingButton(btn, false);
  }
}

// Slip A5 hitam-putih
function slipUpahHtml(b) {
  const td = 'padding:3px 4px; border-bottom:1px solid #999;';
  const jumlah = (label, n, tebal) => `<tr><td colspan="3" style="padding:3px 4px; ${tebal ? 'font-weight:700; border-top:2px solid #000;' : ''}">${label}</td><td style="padding:3px 4px; text-align:right; white-space:nowrap; ${tebal ? 'font-weight:700; border-top:2px solid #000;' : ''}">${rupiah(n)}</td></tr>`;
  return `<style>@media print { @page { size:A5 portrait; margin:10mm; } #print-area > div { max-width:none !important; margin:0 !important; padding:0 !important; border:none !important; box-shadow:none !important; } }</style>
  <div style="color:#000; font-size:11px; line-height:1.4; margin:0;">
    <div style="border-bottom:2px solid #000; padding-bottom:6px;"><h2 style="font-size:15px; font-weight:700; margin:0;">RUMAH SEHAT NBC</h2><p style="margin:0;">Slip Upah Terapis</p></div>
    <p style="margin:8px 0;"><strong>Nama:</strong> ${escapeHtml(b.nama)}${b.no_id ? ` (No. ID ${escapeHtml(b.no_id)})` : ''}<br>
      <strong>Periode terapi:</strong> ${escapeHtml(formatDateId(b.mulai))} sampai ${escapeHtml(formatDateId(b.akhir))}<br>
      <strong>Jadwal bayar:</strong> ${escapeHtml(hariTanggal(b.bayar))}<br>
      <strong>Dibayar:</strong> ${escapeHtml(formatDateId(b.jam_bayar))}, ${escapeHtml(b.cara)}</p>
    <table style="width:100%; border-collapse:collapse;"><thead><tr>${['Tanggal', 'No. RM', 'Tindakan', 'Upah'].map((k, i) => `<th style="padding:3px 4px; border-bottom:2px solid #000; text-align:${i === 3 ? 'right' : 'left'};">${k}</th>`).join('')}</tr></thead>
      <tbody>${b.item.map(i => `<tr style="break-inside:avoid;"><td style="${td}">${escapeHtml(formatDateId(i.tanggal))}</td><td style="${td}">${escapeHtml(i.no_rm)}</td><td style="${td}">${escapeHtml(i.jenis)}</td><td style="${td} text-align:right; white-space:nowrap;">${rupiah(i.nominal)}</td></tr>`).join('')}
      ${b.penyesuaian ? jumlah('Jumlah upah', b.subtotal) + jumlah(`${b.penyesuaian > 0 ? 'Tambahan' : 'Potongan'}: ${escapeHtml(b.keterangan)}`, b.penyesuaian) : ''}${jumlah('Total diterima', b.total, true)}</tbody></table>
    <div style="display:flex; justify-content:space-between; margin-top:24px; text-align:center; break-inside:avoid;">
      ${[['Dibayar oleh', b.dibayar_oleh], ['Diterima oleh', b.nama]].map(([l, n]) => `<div style="width:45%;">${l}<div style="height:48px;"></div><div style="border-top:1px solid #000;">${escapeHtml(n)}</div></div>`).join('')}
    </div>
  </div>`;
}

function printSlipUpah(id) {
  const b = state.upah && state.upah.dibayar.find(x => String(x.id) === String(id));
  if (!b) return;
  $('print-title').textContent = 'Cetak Slip Upah (A5)';
  $('print-content').innerHTML = slipUpahHtml(b);
  openModal('print-area');
}

// ---------------- Menu Laporan ----------------
// Server mengirim tabel siap tampil; layar, cetak, dan Excel memakai tabel yang sama.
const LAPORAN_PERIODE = [['hari', 'Hari ini'], ['minggu', 'Minggu ini'], ['bulan', 'Bulan ini'], ['bulan-lalu', 'Bulan lalu'], ['tahun', 'Tahun ini']];

function laporanRange(periode, today) {
  if (periode === 'minggu') return [addDays(today, -((weekday(today) + 6) % 7)), today];
  if (periode === 'bulan') return [`${today.slice(0, 8)}01`, today];
  if (periode === 'bulan-lalu') {
    const akhir = addDays(`${today.slice(0, 8)}01`, -1);
    return [`${akhir.slice(0, 8)}01`, akhir];
  }
  if (periode === 'tahun') return [`${today.slice(0, 4)}-01-01`, today];
  return [today, today];
}

function laporanRangeText(mulai, akhir) {
  return mulai === akhir ? formatDateId(mulai) : `${formatDateId(mulai)} – ${formatDateId(akhir)}`;
}

function laporanCell(v, tipe) {
  if (v === null || v === undefined || v === '') return '-';
  if (tipe === 'angka') return Number(v).toLocaleString('id-ID');
  if (tipe === 'tanggal') return `${HARI[weekday(v)]}, ${formatDateId(v)}`;
  if (tipe === 'bulan') return new Date(`${v}-01T00:00:00`).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  return String(v);
}

// Periode beserta filter yang dipakai; ikut tercetak dan masuk Excel
function laporanJudul(lap) {
  const f = lap.filter || {};
  return [laporanRangeText(lap.mulai, lap.akhir), f.terapis && `Terapis: ${f.terapis}`, f.pasien && `Pasien: ${f.pasien}`].filter(Boolean).join(' • ');
}

// Perbandingan dengan periode sebelumnya, mis. "sebelumnya 8 (+25%)"
function laporanBanding(k) {
  if (k.sebelumnya === null) return 'sebelumnya tidak ada data';
  const teks = `sebelumnya ${laporanCell(k.sebelumnya, 'angka')}${k.satuan}`;
  if (k.nilai === null || k.satuan === '%' || !k.sebelumnya) return teks;
  const beda = Math.round((k.nilai - k.sebelumnya) * 100 / k.sebelumnya);
  return `${teks} (${beda > 0 ? '+' : ''}${beda}%)`;
}

// Tabel satu bagian untuk cetak & Excel; kartu Ringkasan ikut dijadikan tabel
function laporanTables(b, lap) {
  if (!b.kartu) return b.tabel;
  return [{
    judul: 'Ringkasan',
    kolom: [['Keterangan', 'teks'], ['Periode ini', 'angka'], [`Sebelumnya (${laporanRangeText(lap.lalu.mulai, lap.lalu.akhir)})`, 'angka']],
    baris: b.kartu.map(k => [`${k.label}${k.satuan ? ` (${k.satuan})` : ''}`, k.nilai, k.sebelumnya])
  }];
}

function laporanShown() {
  if (!state.laporan) return [];
  return state.laporan.bagian.filter(b => state.laporanBagian === 'semua' || b.id === state.laporanBagian);
}

const LAPORAN_BARIS_LAYAR = 500; // tabel lebih panjang membuat layar berat; cetak & Excel tetap lengkap

function renderLaporanTable(t) {
  const baris = t.baris.slice(0, LAPORAN_BARIS_LAYAR);
  const sisa = t.baris.length - baris.length;
  const max = t.batang === undefined ? 0 : Math.max(0, ...t.baris.map(r => Number(r[t.batang]) || 0));
  const align = tipe => (tipe === 'angka' ? 'text-right tabular-nums' : 'text-left');
  const lebar = t.kolom.length > 4 || t.baris.length > 12;
  // Batang ditaruh tepat setelah kolom angka yang diwakilinya
  const batang = (i, html) => (max && i === t.batang ? html : '');
  const th = ([nama, tipe], i) => `<th scope="col" class="px-2 py-2 font-semibold ${align(tipe)}">${escapeHtml(nama)}</th>${batang(i, '<td class="w-1/3"></td>')}`;
  const td = (v, i) => `<td class="px-2 py-1.5 ${align(t.kolom[i][1])} ${i ? '' : 'font-medium text-slate-900'}">${escapeHtml(laporanCell(v, t.kolom[i][1]))}</td>${
    batang(i, `<td class="py-1.5 align-middle" aria-hidden="true"><div class="h-2.5 rounded-r bg-nbc-green" style="width:${Math.round((Number(v) || 0) * 100 / max)}%"></div></td>`)}`;
  const isi = t.baris.length ? `
    <div class="overflow-x-auto"><table class="w-full text-xs">
      <thead><tr class="text-slate-500 border-b border-slate-200">${t.kolom.map(th).join('')}</tr></thead>
      <tbody>${baris.map(r => `<tr class="border-b border-slate-100 last:border-0">${r.map(td).join('')}</tr>`).join('')}</tbody>
    </table></div>` : '<p class="text-xs text-slate-500 py-3">Tidak ada data pada periode ini.</p>';
  return `<div class="bg-white rounded-xl border border-slate-200 p-4 min-w-0 ${lebar ? 'lg:col-span-2' : ''}">
    <h4 class="text-sm font-bold text-slate-900 mb-2">${escapeHtml(t.judul)}</h4>${isi}${sisa ? `<p class="text-mini text-slate-500 mt-2">Tampil ${baris.length} baris pertama. ${sisa} baris lainnya ada di Cetak dan Excel.</p>` : ''}${t.catatan ? `<p class="text-mini text-slate-500 mt-2">${escapeHtml(t.catatan)}</p>` : ''}</div>`;
}

function renderLaporanBagian(b) {
  const isi = b.kartu
    ? `<div class="grid grid-cols-2 lg:grid-cols-4 gap-3">${b.kartu.map(k => `
        <div class="bg-white rounded-xl border border-slate-200 p-4">
          <p class="text-xs text-slate-500">${escapeHtml(k.label)}</p>
          <p class="text-2xl font-bold text-slate-900 mt-1">${escapeHtml(laporanCell(k.nilai, 'angka'))}${k.nilai === null ? '' : escapeHtml(k.satuan)}</p>
          <p class="text-mini text-slate-500 mt-1">${escapeHtml(laporanBanding(k))}</p>
        </div>`).join('')}</div>`
    : `<div class="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">${b.tabel.map(renderLaporanTable).join('')}</div>`;
  return `<section class="space-y-3"><h3 class="font-bold text-base text-slate-900">${escapeHtml(b.judul)}</h3>${isi}
    ${b.catatan.map(c => `<p class="text-xs text-slate-500">${escapeHtml(c)}</p>`).join('')}</section>`;
}

function renderLaporan() {
  const lap = state.laporan;
  const pil = on => `px-3 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap ${on ? 'bg-nbc-green text-white' : 'text-slate-600 hover:bg-slate-50 border border-slate-200'}`;
  $('laporan-periode').innerHTML = LAPORAN_PERIODE.map(([id, label]) =>
    `<button type="button" data-action="laporan-periode" data-id="${id}" aria-pressed="${state.laporanPeriode === id}" class="${pil(state.laporanPeriode === id)}">${label}</button>`).join('');
  const siap = !!lap && !state.laporanBusy;
  const terapis = $('laporan-terapis').value;
  $('laporan-terapis').innerHTML = '<option value="">Semua terapis</option>' + state.laporanTerapis.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
  $('laporan-terapis').value = state.laporanTerapis.includes(terapis) ? terapis : '';
  $('laporan-pasien-hapus').classList.toggle('hidden', !state.laporanPasien);
  $('btn-laporan-print').disabled = !siap;
  $('btn-laporan-excel').disabled = !siap;
  $('laporan-info').textContent = lap
    ? `${laporanJudul(lap)}. Dibandingkan dengan ${laporanRangeText(lap.lalu.mulai, lap.lalu.akhir)}. Data diambil pukul ${formatTimeId(lap.dibuat)}.` : '';
  $('laporan-bagian').innerHTML = !lap ? '' : [...lap.bagian, { id: 'semua', judul: 'Semua' }].map(b =>
    `<button type="button" data-action="laporan-bagian" data-id="${escapeHtml(b.id)}" aria-pressed="${state.laporanBagian === b.id}" class="${pil(state.laporanBagian === b.id)}">${escapeHtml(b.judul)}</button>`).join('');
  $('laporan-isi').innerHTML = lap ? laporanShown().map(renderLaporanBagian).join('')
    : `<p class="text-xs text-slate-500 text-center py-8">${escapeHtml(state.laporanBusy ? 'Menyusun laporan...' : 'Pilih periode lalu tekan Tampilkan.')}</p>`;
}

async function loadLaporan() {
  if (!state.user || !isConfigured() || !can('lihat_laporan')) return;
  const mulai = $('laporan-mulai').value;
  const akhir = $('laporan-akhir').value;
  if (!mulai || !akhir) return showToast('Isi tanggal mulai dan akhir.', 'warning');
  if (akhir < mulai) return showToast('Tanggal akhir harus sama atau setelah tanggal mulai.', 'warning');
  tutupLaporanPasien();
  const seq = ++state.laporanSeq;
  const btn = $('btn-laporan-show');
  if (!state.laporanBusy) setLoadingButton(btn, true, 'Memuat...'); // ganti periode saat masih memuat
  state.laporan = null;
  state.laporanBusy = true;
  renderLaporan();
  try {
    const res = await apiGet({ action: 'laporan', mulai, akhir, terapis: $('laporan-terapis').value, pasien: state.laporanPasien ? state.laporanPasien.id : '' });
    if (seq !== state.laporanSeq || !state.user) return;
    if (!res.ok) throw new Error(res.error || 'Gagal memuat laporan.');
    state.laporan = res.data;
    state.laporanTerapis = res.data.terapis || [];
    if (state.laporanBagian !== 'semua' && !laporanShown().length) state.laporanBagian = 'ringkasan';
  } catch (err) {
    if (seq === state.laporanSeq) showToast(err.message, 'error');
  } finally {
    if (seq === state.laporanSeq) {
      state.laporanBusy = false;
      setLoadingButton(btn, false);
      renderLaporan();
    }
  }
}

// ---- Filter pasien ----
// Tutup daftar hasil; teks kembali ke pasien yang sedang dipakai sebagai filter
function tutupLaporanPasien() {
  batalCariPasien('laporan');
  const p = state.laporanPasien;
  $('laporan-pasien').value = p ? `${p.nama} (${p.no_rm})` : '';
  $('laporan-pasien-hasil').classList.add('hidden');
}

function cariLaporanPasien() {
  const q = $('laporan-pasien').value.trim();
  const box = $('laporan-pasien-hasil');
  box.classList.toggle('hidden', !q);
  if (!q) { batalCariPasien('laporan'); return; }
  let isi = null;
  cariPasien('laporan', q, (semua, menunggu, galat) => {
    state.laporanHasil = semua.slice(0, PATIENT_RESULT_MAX);
    const pesan = teks => `<p class="px-3 py-2 text-xs text-slate-500">${escapeHtml(teks)}</p>`;
    const html = !semua.length ? pesan(menunggu ? 'Mencari...' : galat || 'Pasien tidak ditemukan.')
      : state.laporanHasil.map(p => `<button type="button" data-action="laporan-pasien" data-id="${escapeHtml(p.id)}" class="block w-full text-left px-3 py-2 hover:bg-green-50 focus:bg-green-50 focus:outline-none">
        <span class="block text-sm font-semibold text-slate-900">${escapeHtml(p.nama)}</span><span class="block text-xs text-slate-500">RM ${escapeHtml(p.no_rm)}</span></button>`).join('')
        + (semua.length > PATIENT_RESULT_MAX ? pesan(`Menampilkan ${PATIENT_RESULT_MAX} dari ${semua.length} pasien. Ketik lebih lengkap.`) : '');
    if (html !== isi) box.innerHTML = isi = html; // hasil sama: tombol yang sedang dipilih tidak hilang
  });
}

function setLaporanPasien(id) {
  state.laporanPasien = id ? state.laporanHasil.find(p => String(p.id) === String(id)) || null : null;
  return loadLaporan();
}

function setLaporanPeriode(id) {
  state.laporanPeriode = id;
  [$('laporan-mulai').value, $('laporan-akhir').value] = laporanRange(id, todayISO());
  return loadLaporan();
}

function resetLaporan() {
  state.laporan = null;
  state.laporanSeq += 1; // jawaban yang masih di jalan diabaikan
  state.laporanBusy = false;
  state.laporanPeriode = 'bulan';
  state.laporanBagian = 'ringkasan';
  state.laporanPasien = null;
  state.laporanTerapis = [];
  state.laporanHasil = [];
  $('laporan-pasien-hasil').innerHTML = '';
  tutupLaporanPasien();
  setLoadingButton($('btn-laporan-show'), false);
  renderLaporan();
}

// ---- Cetak A4, hitam-putih ----
function laporanPrintHtml(lap, list) {
  const td = 'border:1px solid #000; padding:3px 5px; font-size:10.5px;';
  const align = tipe => (tipe === 'angka' ? 'text-align:right;' : 'text-align:left;');
  const tabel = t => `<h4 style="font-size:12px; font-weight:700; margin:10px 0 4px; break-after:avoid;">${escapeHtml(t.judul)}</h4>${t.baris.length ? `
    <table style="width:100%; border-collapse:collapse;"><thead><tr>${t.kolom.map(([nama, tipe]) => `<th style="${td}${align(tipe)}">${escapeHtml(nama)}</th>`).join('')}</tr></thead>
      <tbody>${t.baris.map(r => `<tr style="break-inside:avoid;">${r.map((v, i) => `<td style="${td}${align(t.kolom[i][1])}">${escapeHtml(laporanCell(v, t.kolom[i][1]))}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    : '<p style="font-size:11px; margin:0;">Tidak ada data pada periode ini.</p>'}${t.catatan ? `<p style="font-size:10px; margin:3px 0 0;">${escapeHtml(t.catatan)}</p>` : ''}`;
  return `<style>@media print { #print-area > div { max-width: none !important; margin: 0 !important; padding: 0 !important; border: none !important; box-shadow: none !important; } }</style>
    <div style="border-bottom:2px solid #000; padding-bottom:8px; margin-bottom:12px;">
      <h2 style="font-size:18px; font-weight:700; margin:0;">RUMAH SEHAT NBC</h2>
      <p style="font-size:12px; margin:2px 0 0;"><strong>Laporan</strong>, ${escapeHtml(laporanJudul(lap))}</p>
    </div>
    ${list.map(b => `<div style="margin-bottom:16px;"><h3 style="font-size:14px; font-weight:700; margin:0; break-after:avoid;">${escapeHtml(b.judul)}</h3>
      ${laporanTables(b, lap).map(tabel).join('')}${b.catatan.map(c => `<p style="font-size:10px; margin:4px 0 0;">${escapeHtml(c)}</p>`).join('')}</div>`).join('')}`;
}

function printLaporan() {
  if (!state.laporan) return;
  $('print-title').textContent = 'Cetak Laporan';
  $('print-content').innerHTML = laporanPrintHtml(state.laporan, laporanShown());
  openModal('print-area');
}

// Isi satu lembar Excel per bagian; angka tetap angka supaya bisa dijumlahkan
function laporanSheetRows(b, lap) {
  const rows = [[`Laporan ${b.judul}`], [laporanJudul(lap)], []];
  laporanTables(b, lap).forEach(t => {
    rows.push([t.judul], t.kolom.map(k => k[0]));
    t.baris.forEach(r => rows.push(r.map((v, i) => (t.kolom[i][1] === 'angka' ? v : laporanCell(v, t.kolom[i][1])))));
    if (!t.baris.length) rows.push(['Tidak ada data']);
    if (t.catatan) rows.push([t.catatan]);
    rows.push([]);
  });
  b.catatan.forEach(c => rows.push([c]));
  return rows;
}

async function downloadLaporan(btn) {
  const lap = state.laporan;
  if (!lap || !can('unduh_laporan')) return;
  const list = laporanShown();
  setLoadingButton(btn, true, 'Menyiapkan...');
  try {
    const XLSX = await loadSheetJs();
    const wb = XLSX.utils.book_new();
    list.forEach(b => {
      const ws = XLSX.utils.aoa_to_sheet(laporanSheetRows(b, lap));
      ws['!cols'] = [34, ...Array(12).fill(16)].map(wch => ({ wch }));
      XLSX.utils.book_append_sheet(wb, ws, b.judul);
    });
    XLSX.writeFile(wb, `laporan-${state.laporanBagian}-${lap.mulai}-sd-${lap.akhir}.xlsx`);
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoadingButton(btn, false);
  }
}

// ---------------- Import Pasien (tampilan) ----------------
// Pembaca Excel (SheetJS) dimuat hanya saat jendela import dibuka
const SHEETJS_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
const IMPORT_BATCH_SIZE = 200;
let sheetJsPromise = null;

function loadSheetJs() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (!sheetJsPromise) {
    sheetJsPromise = new Promise((resolve, reject) => {
      const sc = document.createElement('script');
      sc.src = SHEETJS_URL;
      sc.onload = () => resolve(window.XLSX);
      sc.onerror = () => {
        sheetJsPromise = null;
        reject(new Error('Gagal memuat pembaca Excel. Periksa koneksi internet lalu coba lagi.'));
      };
      document.head.appendChild(sc);
    });
  }
  return sheetJsPromise;
}

function setImportStatus(msg, type = 'info') {
  const el = $('import-status');
  const cls = {
    info: 'border-slate-200 bg-slate-50 text-slate-700',
    ok: 'border-green-200 bg-green-50 text-nbc-dark',
    error: 'border-red-200 bg-red-50 text-nbc-red'
  }[type];
  el.className = `text-xs rounded-lg px-3 py-2 border ${cls}`;
  el.textContent = msg;
  el.classList.toggle('hidden', !msg);
}

const IMPORT_STATUS_BADGE = {
  ok: ['bg-green-50 text-nbc-green border-green-200', 'Siap'],
  saved: ['bg-green-50 text-nbc-green border-green-200', 'Tersimpan'],
  skip: ['bg-yellow-50 text-amber-800 border-yellow-300', 'Dilewati'],
  error: ['bg-red-50 text-nbc-red border-red-200', 'Bermasalah']
};

// results sejajar dengan state.importItems; done = sudah disimpan
function renderImportPreview(results, done = false) {
  const counts = { ok: 0, skip: 0, error: 0 };
  results.forEach(r => { if (r) counts[r.status] += 1; });
  const badge = (cls, text) => `<span class="px-2.5 py-1 rounded-full border ${cls}">${text}</span>`;
  $('import-summary').innerHTML = [
    badge(IMPORT_STATUS_BADGE[done ? 'saved' : 'ok'][0], `${done ? 'Tersimpan' : 'Siap diimport'}: ${counts.ok}`),
    badge(IMPORT_STATUS_BADGE.skip[0], `Dilewati (sudah ada): ${counts.skip}`),
    badge(IMPORT_STATUS_BADGE.error[0], `Bermasalah: ${counts.error}`)
  ].join('');
  $('import-summary').classList.remove('hidden');

  const rowsHtml = state.importItems.map((item, i) => {
    const r = results[i] || { status: 'error', message: 'Tidak diproses.' };
    const [cls, label] = IMPORT_STATUS_BADGE[r.status === 'ok' && done ? 'saved' : r.status];
    return `<tr class="border-t border-slate-100">
      <td class="px-2 py-1.5 text-slate-500">${item.line}</td>
      <td class="px-2 py-1.5 font-mono">${escapeHtml(r.no_rm || item.data.no_rm || '-')}</td>
      <td class="px-2 py-1.5">${escapeHtml(item.data.nama || '-')}</td>
      <td class="px-2 py-1.5">${escapeHtml(item.data.no_wa || '-')}</td>
      <td class="px-2 py-1.5"><span class="inline-block px-2 py-0.5 rounded border ${cls} font-semibold">${label}</span>${r.message ? ` <span class="text-slate-500">${escapeHtml(r.message)}</span>` : ''}</td>
    </tr>`;
  }).join('');
  $('import-preview').innerHTML = `<table class="w-full text-xs text-left">
    <thead class="bg-slate-50 sticky top-0"><tr>
      <th class="px-2 py-1.5">Baris</th><th class="px-2 py-1.5">No RM</th><th class="px-2 py-1.5">Nama</th><th class="px-2 py-1.5">No WA</th><th class="px-2 py-1.5">Status</th>
    </tr></thead><tbody>${rowsHtml}</tbody></table>`;
  $('import-preview').classList.remove('hidden');
  return counts;
}

function resetImportModal() {
  state.importItems = [];
  $('import-file').value = '';
  setImportStatus('');
  ['import-summary', 'import-preview'].forEach(id => { $(id).innerHTML = ''; $(id).classList.add('hidden'); });
  $('btn-run-import').disabled = true;
  $('btn-run-import').textContent = 'Import';
  $('btn-run-import').dataset.origText = 'Import';
}

function openImportModal() {
  resetImportModal();
  openModal('modal-import');
  loadSheetJs().catch(err => setImportStatus(err.message, 'error'));
}

async function handleImportFile() {
  const file = $('import-file').files[0];
  $('btn-run-import').disabled = true;
  ['import-summary', 'import-preview'].forEach(id => $(id).classList.add('hidden'));
  if (!file) return;
  try {
    setImportStatus('Membaca file...');
    const XLSX = await loadSheetJs();
    // CSV dibaca sebagai teks apa adanya: SheetJS menafsirkan "05/01/1985" sebagai
    // bulan/hari (format Amerika), sedangkan aturan aplikasi memakai hari/bulan/tahun.
    const isCsv = /\.csv$/i.test(file.name);
    const wb = isCsv
      ? XLSX.read(await file.text(), { type: 'string', raw: true })
      : XLSX.read(await file.arrayBuffer(), { cellDates: true });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const parsed = parseImportSheet(XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' }));
    if (parsed.error) throw new Error(parsed.error);
    state.importItems = parsed.items;
    setImportStatus(`Memeriksa ${parsed.items.length} baris... (belum ada yang disimpan)`);
    const res = await apiPost({ action: 'import_patients', dryRun: true, rows: parsed.items.map(x => x.data) });
    if (!res.ok) throw new Error(res.error || 'Gagal memeriksa data.');
    const counts = renderImportPreview(res.data.results);
    $('btn-run-import').disabled = counts.ok === 0;
    setImportStatus(counts.ok
      ? `Pratinjau siap. Tekan "Import" untuk menyimpan ${counts.ok} pasien.`
      : 'Tidak ada pasien baru untuk disimpan.', counts.ok ? 'ok' : 'info');
  } catch (err) {
    state.importItems = [];
    setImportStatus(err.message, 'error');
  }
}

async function runImport() {
  const btn = $('btn-run-import');
  const items = state.importItems;
  if (!items.length) return;
  const batches = buildImportBatches(items, IMPORT_BATCH_SIZE);
  const byLine = {};
  setLoadingButton(btn, true, 'Menyimpan...');
  let saved = 0;
  try {
    for (let k = 0; k < batches.length; k++) {
      const batch = batches[k];
      setImportStatus(`Menyimpan kelompok ${k + 1} dari ${batches.length}... Jangan tutup halaman ini.`);
      const res = await apiPost({ action: 'import_patients', dryRun: false, rows: batch.map(x => x.data) });
      if (!res.ok) {
        throw new Error(`Berhenti di kelompok ${k + 1}: ${res.error || 'gagal menyimpan'}. Data yang sudah tersimpan aman; pilih file yang sama lagi untuk melanjutkan (yang sudah masuk otomatis dilewati).`);
      }
      res.data.results.forEach(r => { byLine[batch[r.index].line] = r; });
      saved += res.data.counts.ok;
    }
    renderImportPreview(items.map(x => byLine[x.line]), true);
    setImportStatus(`Selesai: ${saved} pasien tersimpan.`, 'ok');
    setLoadingButton(btn, false);
    btn.disabled = true; // cegah import ganda; pilih file lagi untuk import berikutnya
    await refreshAll($('search-records').value.trim());
  } catch (err) {
    setLoadingButton(btn, false);
    setImportStatus(err.message, 'error');
  }
}

async function downloadImportTemplate() {
  try {
    const XLSX = await loadSheetJs();
    const ws = XLSX.utils.aoa_to_sheet([
      ['No RM', 'Nama', 'No WA', 'Jenis Kelamin', 'Tanggal Lahir', 'Alamat', 'Riwayat Alergi'],
      ['000123', 'Contoh Nama Pasien', '081234567890', 'L', '31/12/1990', 'Serang Baru', 'Alergi madu']
    ]);
    ws['!cols'] = [10, 26, 16, 14, 14, 28, 24].map(wch => ({ wch }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Pasien');
    XLSX.writeFile(wb, 'template-import-pasien.xlsx');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ---------------- Masuk & Keluar ----------------
async function handleLoginSubmit(e) {
  e.preventDefault();
  const btn = $('btn-login');
  const err = $('login-error');
  err.classList.add('hidden');
  $('btn-login-settings').classList.add('hidden');
  setLoadingButton(btn, true, 'Memeriksa...');
  try {
    const res = await apiPost({
      action: 'login',
      username: $('login-username').value.trim(),
      pin: $('login-pin').value.trim()
    });
    if (!res || typeof res.ok !== 'boolean') throw connectionError('Jawaban server tidak dikenali. Alamat server mungkin salah.');
    if (!res.ok) throw new Error(res.error || 'Gagal masuk.');
    saveSession(res.data.token, res.data.user);
    $('form-login').reset();
    hideLogin();
    applyRole();
    showToast(`Selamat datang, ${res.data.user.nama}.`);
    await refreshAll();
  } catch (ex) {
    err.textContent = ex.message;
    err.classList.remove('hidden');
    $('btn-login-settings').classList.toggle('hidden', !ex.koneksi);
  } finally {
    setLoadingButton(btn, false);
  }
}

async function handleLogout() {
  if (!await tanyaUser({ judul: 'Keluar dari aplikasi?', isi: 'Hanya di perangkat ini.', ya: 'Ya, keluar' })) return;
  try {
    await apiPost({ action: 'logout' });
  } catch {
    // Tetap keluar walau server tidak bisa dihubungi
  }
  clearSession();
  wipeUserData();
  applyRole();
  showLogin();
}

// ---------------- Event Handlers ----------------
async function handlePatientSubmit(e) {
  e.preventDefault();
  if (!isConfigured()) {
    openSettings();
    return;
  }
  const btn = $('btn-submit-patient');
  setLoadingButton(btn, true, 'Menyimpan...');
  try {
    const data = {
      nama: $('pat-nama').value.trim(),
      no_wa: normalizePhone($('pat-wa').value),
      jenis_kelamin: $('pat-jk').value,
      tgl_lahir: $('pat-lahir').value || null,
      alamat: $('pat-alamat').value.trim(),
      keluhan_utama: $('pat-keluhan').value.trim(),
      tindakan_diinginkan: $('pat-tindakan').value,
      riwayat_alergi: $('pat-alergi').value.trim()
    };
    if (!data.no_wa) throw new Error('Nomor WhatsApp tidak valid.');

    const editingId = state.editingPatientId;
    if (editingId) {
      const upd = await apiPost({ action: 'update_patient', id: editingId, data });
      if (!upd.ok) throw new Error(upd.error || 'Gagal memperbarui data pasien.');
      const idx = state.patients.findIndex(p => String(p.id) === String(editingId));
      if (idx >= 0 && upd.data) state.patients[idx] = upd.data;
      renderPatients();
      e.target.reset();
      state.editingPatientId = null;
      setPatientFormMode(false);
      closeModal('modal-patient');
      showToast('Data pasien diperbarui.');
      // Muat ulang agar nama/WA di Riwayat & pilihan pasien ikut berubah
      await refreshAll($('search-records').value.trim());
      return;
    }

    data.no_rm = $('pat-rm').value.trim();
    const res = await apiPost({ action: 'create_patient', data });
    if (!res.ok) throw new Error(res.error || 'Gagal menyimpan pasien.');

    const created = res.data;
    state.patients.unshift(created);
    renderPatientOptions(created.id);
    closePatientResults();
    loadActiveProgram(created.id);
    renderPatients();
    e.target.reset();
    closeModal('modal-patient');
    showToast(`Pasien ${created.nama} (${created.no_rm}) tersimpan.`);
    const fromBooking = !!state.bookingAfterPatient;
    if (state.bookingAfterPatient) {
      const keep = state.bookingAfterPatient;
      state.bookingAfterPatient = null;
      openBookingForm({ patient: created, tanggal: keep.tanggal, jam: keep.jam, keep });
    }
    if (state.visitAfterPatient) {
      state.visitAfterPatient = false;
      await createVisit(created.id, null);
    } else if (!fromBooking && visitsEnabled() && can('antrean') &&
      await tanyaUser({ judul: 'Masukkan ke antrean hari ini?', isi: `Pasien ${created.nama} (${created.no_rm}) sudah tersimpan.`, ya: 'Ya, masukkan', tidak: 'Tidak' })) {
      await createVisit(created.id, null);
    }
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoadingButton(btn, false);
  }
}

async function handleRecordSubmit(e) {
  e.preventDefault();
  if (!isConfigured()) {
    openSettings();
    return;
  }
  const patId = $('rec-patient-select').value;
  const pat = findRecordFormPatient(patId);
  if (!pat) {
    showToast('Pilih pasien dari hasil pencarian terlebih dahulu.', 'warning');
    $('rec-patient-search').focus();
    return;
  }
  // Tombol Enter menyimpan tanpa meninggalkan kolom tanggal yang sedang diubah
  const active = document.activeElement;
  if (active && active.dataset.sessionIndex !== undefined && !commitSessionDate(active)) return;
  const kategori = selectedKategori();
  const sesi = kategori === 'pengobatan' ? state.sessionDates : [];
  if (can('rm_awal') && kategori === 'pengobatan' && (sesi.length < 3 || sesi.length > 21)) {
    showToast('Lengkapi jumlah sesi, tanggal mulai, dan hari terapi.', 'warning');
    $('rec-program').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  const tindakan = collectTindakan([1, 2].map(n => ({
    jenis: $(`rec-tindakan-${n}`).value, terapis: $(`rec-tindakan-terapis-${n}`).value
  })), state.oldLayanan);
  if (tindakan.error && can('rm_tindakan')) {
    showToast(tindakan.error, 'warning');
    $('rec-tindakan-1').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  const editingId = state.editingRecordId;
  const sendWa = !editingId && $('rec-send-wa').checked;
  const btn = $('btn-submit-record');
  setLoadingButton(btn, true, sendWa ? 'Menyimpan & Kirim WA...' : 'Menyimpan...');

  try {
    const data = {
      patient_id: pat.legacy ? null : pat.id,
      no_rm: pat.no_rm,
      nama_pasien: pat.nama,
      no_wa: pat.no_wa,
      tanggal_kunjungan: $('rec-tanggal').value || todayISO(),
      terapis: $('rec-terapis').value.trim(),
      diagnosa_dokter: $('rec-diagnosa-dokter').value.trim(),
      keluhan_utama: $('rec-keluhan').value.trim(),
      tcm_wang_lidah: $('rec-wang-lidah').value.trim(),
      tcm_wen_suara: $('rec-wen-suara').value.trim(),
      tcm_wen_tanya: $('rec-wen-tanya').value.trim(),
      tcm_qie_nadi: $('rec-qie-nadi').value.trim(),
      tcm_diferensiasi_sindrom: $('rec-sindrom').value.trim(),
      thibun_mizaj: $('rec-mizaj').value,
      prognosis: $('rec-prognosis').value,
      vital_tensi: $('rec-tensi').value.trim(),
      vital_nadi_bpm: $('rec-bpm').value.trim(),
      layanan: tindakan.layanan || '',
      terapis_tindakan_1: tindakan.terapis_tindakan_1 || '',
      terapis_tindakan_2: tindakan.terapis_tindakan_2 || '',
      titik_terapi: $('rec-titik').value.trim(),
      resep_herbal: $('rec-herbal').value.trim(),
      anjuran_edukasi: $('rec-anjuran').value.trim(),
      jadwal_kontrol: $('rec-kontrol').value || null,
      lab_gula_darah: $('rec-gula').value.trim(),
      lab_gula_jenis: $('rec-gula').value.trim() ? $('rec-gula-jenis').value : '',
      lab_asam_urat: $('rec-asam-urat').value.trim(),
      lab_kolesterol: $('rec-kolesterol').value.trim(),
      lab_hemoglobin: $('rec-hb').value.trim(),
      kategori_pasien: kategori,
      jumlah_sesi: sesi.length || '',
      jadwal_sesi: sesi.join(',')
    };

    // Peringatan keamanan bekam (tidak memblokir)
    const jk = pat.jenis_kelamin || '';
    const gulaNum = Number(String(data.lab_gula_darah).replace(',', '.'));
    const warnings = [];
    if (data.lab_gula_darah && Number.isFinite(gulaNum) && gulaNum >= 200) warnings.push(`gula darah ${data.lab_gula_darah} mg/dL`);
    if (labStatus('hemoglobin', data.lab_hemoglobin, { jk }) === 'rendah') warnings.push(`Hb rendah (${data.lab_hemoglobin} g/dL)`);
    if (warnings.length && !await tanyaUser({
      jenis: 'peringatan', judul: 'Periksa hasil cek darah', isi: `Perhatian: ${warnings.join(' dan ')}. Pertimbangkan sebelum bekam.\nTetap simpan rekam medis?`, ya: 'Tetap simpan', tidak: 'Kembali'
    })) {
      return;
    }

    // Terapis menyimpan tanpa tindakan: pasien belum pindah ke Tindakan Terapi
    const kartu = state.recordVisit && findVisit(state.recordVisit.id);
    const belumLengkap = kartu && can('rm_tindakan') && !data.layanan && ['registrasi', 'konsultasi'].includes(kartu.status)
      ? ' Pasien tetap di Konsultasi sampai Tindakan Terapi diisi.' : '';

    if (editingId) {
      const fromVisit = state.recordVisit;
      const upd = await apiPost({ action: 'update_record', id: editingId, data, visit_id: fromVisit ? fromVisit.id : '' });
      if (!upd.ok) throw new Error(upd.error || 'Gagal memperbarui rekam medis.');
      showToast(`Rekam medis diperbarui.${belumLengkap}`, belumLengkap ? 'warning' : undefined);
      resetRecordForm();
      await refreshAll($('search-records').value.trim());
      switchTab(fromVisit ? 'dashboard' : 'riwayat');
      return;
    }

    const waMessage = sendWa ? buildWaMessage(data) : '';
    // Tautkan ke antrean hanya bila pasien yang dipilih masih pasien kunjungan tsb
    const visit = state.recordVisit;
    const visitId = visit && String(pat.id) === String(visit.patient_id) ? visit.id : '';
    const res = await apiPost({ action: 'create_record', sendWa, waMessage, data, visit_id: visitId });
    if (!res.ok) throw new Error(res.error || 'Gagal menyimpan rekam medis.');

    const antrean = { masuk: ' Pasien masuk antrean hari ini.', tertaut: visitId ? belumLengkap : ' Terhubung ke antrean hari ini.',
      gagal: ' Antrean gagal diperbarui, periksa Dashboard.' }[res.antrean] || '';
    if (sendWa && res.waResult && res.waResult.skipped) {
      showToast(`RM tersimpan, tapi WA API belum diatur di Script Properties.${antrean}`, 'warning');
    } else if (sendWa && res.waResult && !res.waResult.ok) {
      showToast(`RM tersimpan, namun kirim WA gagal. ${res.waResult.error || ''}`.trim() + antrean, 'warning');
    } else {
      showToast((sendWa ? 'Rekam medis tersimpan & WhatsApp terkirim.' : 'Rekam medis berhasil disimpan.') + antrean,
        res.antrean === 'gagal' ? 'warning' : undefined);
    }

    resetRecordForm();
    await refreshAll();
    switchTab(visitId ? 'dashboard' : 'riwayat');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoadingButton(btn, false);
  }
}

async function handleSendWaForRecord(recId, btn) {
  const rec = state.records.find(r => String(r.id) === String(recId));
  if (!rec) return;
  setLoadingButton(btn, true, 'Mengirim...');
  try {
    const res = await apiPost({
      action: 'notify_wa',
      target: normalizePhone(rec.no_wa),
      message: buildWaMessage(rec),
      recordId: rec.id
    });
    if (res.skipped) {
      showToast('WA_API_URL / WA_API_TOKEN belum diatur di Script Properties GAS.', 'warning');
      return;
    }
    if (!res.ok) throw new Error(res.error || `Gagal kirim WA (HTTP ${res.status || '-'})`);
    rec.wa_terkirim = true;
    renderRecords();
    showToast(`Ringkasan WA terkirim ke ${rec.nama_pasien}.`);
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoadingButton(btn, false);
  }
}

async function handleDeleteRecord(recId) {
  const rec = state.records.find(r => String(r.id) === String(recId));
  if (!rec) return;
  if (!await tanyaUser({ jenis: 'bahaya', judul: 'Hapus rekam medis ini?', isi: `${rec.nama_pasien}, kunjungan ${formatDateId(rec.tanggal_kunjungan)}.`, ya: 'Ya, hapus' })) return;
  try {
    const res = await apiPost({ action: 'delete_record', id: recId });
    if (!res.ok) throw new Error(res.error || 'Gagal menghapus data.');
    showToast('Rekam medis dihapus.');
    await refreshAll($('search-records').value.trim());
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleDeletePatient(id, btn) {
  const p = state.patients.find(x => String(x.id) === String(id));
  if (!p || !await tanyaUser({
    jenis: 'bahaya', judul: `Hapus pasien ${p.nama}?`, isi: `No. RM ${p.no_rm}. Data yang dihapus tidak bisa dikembalikan.`, ya: 'Ya, hapus'
  })) return;
  setLoadingButton(btn, true, 'Menghapus...');
  try {
    const res = await apiPost({ action: 'delete_patient', id: p.id });
    if (!res.ok) throw new Error(res.error || 'Gagal menghapus pasien.');
    showToast(`Pasien ${p.nama} dihapus.`);
    await refreshAll($('search-records').value.trim());
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    setLoadingButton(btn, false);
  }
}

async function handleTestPing() {
  const url = $('set-api-url').value.trim();
  const box = $('ping-result');
  if (!url) {
    box.className = 'text-xs rounded-lg p-2.5 border border-red-200 bg-red-50 text-nbc-red';
    box.textContent = 'Isi URL Web App GAS terlebih dahulu.';
    box.classList.remove('hidden');
    return;
  }
  box.className = 'text-xs rounded-lg p-2.5 border border-slate-200 bg-slate-50 text-slate-600';
  box.textContent = 'Menguji endpoint ?action=ping ...';
  box.classList.remove('hidden');

  try {
    const res = await fetch(`${url}?action=ping`, { method: 'GET', redirect: 'follow' });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Ping gagal');
    box.className = 'text-xs rounded-lg p-2.5 border border-green-200 bg-green-50 text-nbc-dark';
    box.textContent = `OK! ${data.service || 'REST API siap'} | DB Mode: ${data.dbMode || '-'}`;
  } catch (err) {
    box.className = 'text-xs rounded-lg p-2.5 border border-red-200 bg-red-50 text-nbc-red';
    box.textContent = `Gagal ping: ${err.message}`;
  }
}

// ---------------- Inisialisasi Aplikasi ----------------
document.addEventListener('DOMContentLoaded', () => {
  $('rec-tanggal').value = todayISO();
  renderTindakanForm([]);

  // Navigasi tab
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  document.querySelectorAll('[data-tab-jump]').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tabJump));
  });

  // Tombol cepat & modal
  $('btn-koneksi-ubah').addEventListener('click', openSettings);
  setSidebarMini(document.documentElement.classList.contains('nav-mini'));
  $('btn-toggle-sidebar').addEventListener('click', () => {
    const mini = !document.documentElement.classList.contains('nav-mini');
    setSidebarMini(mini);
    localStorage.setItem(STORAGE_KEYS.sidebar, mini ? 'mini' : 'lebar');
  });
  // Menu ⋮ di HP: tertutup lagi setelah memilih atau menyentuh di luar menu
  document.addEventListener('click', (e) => {
    const onButton = e.target.closest('#btn-more-menu');
    toggleMoreMenu(!!onButton && $('more-menu').classList.contains('hidden'));
  });
  $('btn-setup-alert-open').addEventListener('click', openSettings);
  $('btn-setup-alert-retry').addEventListener('click', (e) => {
    const btn = e.currentTarget;
    setLoadingButton(btn, true, 'Mencoba...');
    refreshAll().finally(() => setLoadingButton(btn, false));
  });
  $('btn-open-patient-modal').addEventListener('click', openNewPatientModal);
  $('btn-quick-new-patient').addEventListener('click', openNewPatientModal);
  $('btn-modal-patient-inline').addEventListener('click', openNewPatientModal);
  $('btn-quick-new-record').addEventListener('click', () => {
    if (state.editingRecordId || state.recordVisit) resetRecordForm();
    switchTab('input');
  });
  $('btn-refresh').addEventListener('click', () => {
    refreshAll($('search-records').value.trim(), true);
    if (currentTab() === 'laporan') loadLaporan();
    if (currentTab() === 'upah') loadUpah();
    if (currentTab() === 'crm') loadCrm();
  });
  $('form-laporan').addEventListener('submit', e => {
    e.preventDefault();
    state.laporanPeriode = '';
    loadLaporan();
  });
  $('laporan-terapis').addEventListener('change', loadLaporan);
  $('laporan-pasien').addEventListener('focus', e => e.target.select());
  $('laporan-pasien').addEventListener('input', cariLaporanPasien);
  $('laporan-pasien').addEventListener('keydown', e => {
    if (e.key === 'Escape') tutupLaporanPasien();
    if (e.key !== 'Enter') return;
    e.preventDefault(); // Enter memilih bila hasilnya tepat satu
    const hasil = $('laporan-pasien-hasil').querySelectorAll('[data-action]');
    if (hasil.length === 1) hasil[0].click();
  });
  $('laporan-pasien-wrap').addEventListener('focusout', e => {
    if (!$('laporan-pasien-wrap').contains(e.relatedTarget)) tutupLaporanPasien();
  });
  // Safari tidak memindahkan fokus ke tombol: tekan di daftar tidak boleh menutupnya lebih dulu
  $('laporan-pasien-hasil').addEventListener('mousedown', e => e.preventDefault());
  $('btn-laporan-print').addEventListener('click', printLaporan);
  $('btn-laporan-excel').addEventListener('click', e => downloadLaporan(e.currentTarget));
  $('btn-print-now').addEventListener('click', () => window.print());
  $('btn-ldp-kosong').addEventListener('click', () => showLdp({}));
  $('form-tanya').addEventListener('submit', e => { e.preventDefault(); jawabTanya(true); });
  $('tanya-tidak').addEventListener('click', () => jawabTanya(false));
  $('dialog-tanya').addEventListener('cancel', e => { e.preventDefault(); jawabTanya(false); });
  // Ditutup paksa oleh browser (mis. Esc dua kali, tombol kembali di HP) = tidak setuju
  $('dialog-tanya').addEventListener('close', () => { if (tanyaAktif) selesaiTanya(tanyaAktif.input ? null : false); });
  $('btn-close-print').addEventListener('click', () => closeModal('print-area'));
  $('btn-test-ping').addEventListener('click', handleTestPing);
  $('btn-cancel-edit-record').addEventListener('click', () => {
    const fromVisit = !!state.recordVisit;
    resetRecordForm();
    switchTab(fromVisit ? 'dashboard' : 'riwayat');
  });

  // Antrean hari ini
  $('btn-visit-arrive').addEventListener('click', openArriveModal);
  $('btn-visit-refresh').addEventListener('click', (e) => {
    const btn = e.currentTarget;
    setLoadingButton(btn, true, 'Memuat...');
    (state.visitDate ? loadVisitHistory() : loadVisits()).finally(() => setLoadingButton(btn, false));
  });
  // Jadwal kerja staf
  document.querySelectorAll('[data-jadwal-view]').forEach(b => b.addEventListener('click', () => setJadwalView(b.dataset.jadwalView)));
  $('btn-kerja-prev').addEventListener('click', () => moveKerjaWeek(-1));
  $('btn-kerja-next').addEventListener('click', () => moveKerjaWeek(1));
  $('btn-kerja-today').addEventListener('click', () => moveKerjaWeek(0));
  $('btn-kerja-print').addEventListener('click', printKerja);
  $('form-kerja-hari').addEventListener('submit', handleKerjaHariSubmit);
  $('form-kerja-pola').addEventListener('submit', handleKerjaPolaSubmit);

  // Jadwal & booking
  $('btn-booking-new').addEventListener('click', () => openBookingForm({ tanggal: state.jadwalDate >= todayISO() ? state.jadwalDate : '' }));
  $('btn-jadwal-prev').addEventListener('click', () => setJadwalDate(addDays(state.jadwalDate || todayISO(), -1)));
  $('btn-jadwal-next').addEventListener('click', () => setJadwalDate(addDays(state.jadwalDate || todayISO(), 1)));
  $('btn-jadwal-today').addEventListener('click', () => setJadwalDate(todayISO()));
  $('jadwal-date').addEventListener('change', (e) => {
    if (/^2\d{3}-\d{2}-\d{2}$/.test(e.currentTarget.value)) setJadwalDate(e.currentTarget.value);
  });
  $('btn-jadwal-settings').addEventListener('click', openJadwalSettings);
  $('form-jadwal').addEventListener('submit', handleJadwalSettingsSubmit);
  $('jadwal-hours').addEventListener('change', (e) => {
    const h = e.target.dataset.hari;
    if (h === undefined) return;
    $(`jadwal-mulai-${h}`).disabled = $(`jadwal-akhir-${h}`).disabled = !e.target.checked;
  });
  $('btn-libur-add').addEventListener('click', (e) => setKlinikLibur($('libur-tanggal').value, true, e.currentTarget));
  $('form-booking').addEventListener('submit', handleBookingSubmit);
  $('booking-tanggal').addEventListener('change', () => loadBookingDay($('booking-jam').value, $('booking-terapis').value));
  $('booking-jam').addEventListener('change', () => {
    $('booking-note').textContent = '';
    if (state.bookingDay) renderBookingTerapis($('booking-terapis').value);
  });
  $('booking-search').addEventListener('input', searchBookingPatients);
  $('booking-search').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
  $('btn-booking-new-patient').addEventListener('click', () => {
    const keep = bookingValues();
    closeBookingForm();
    openNewPatientModal();
    state.bookingAfterPatient = keep;
  });
  $('btn-booking-later').addEventListener('click', (e) => {
    if (state.bookingForm) setBookingStatus(state.bookingForm.booking.id, 'Ubah Jadwal', e.currentTarget);
  });
  $('btn-steril-banner').addEventListener('click', openSterilList);
  $('steril-forms').addEventListener('change', handleSterilCheck);
  $('btn-late-banner').addEventListener('click', () => openModal('modal-visit-late'));
  $('visit-date').addEventListener('change', (e) => handleVisitDateChange(e.currentTarget.value));
  $('btn-visit-today').addEventListener('click', (e) => {
    const btn = e.currentTarget;
    setLoadingButton(btn, true, 'Memuat...');
    showVisitsToday();
    loadVisits().finally(() => setLoadingButton(btn, false));
  });
  $('btn-arrive-new-patient').addEventListener('click', () => {
    closeModal('modal-visit-arrive');
    openNewPatientModal(true);
  });
  $('arrive-search').addEventListener('input', searchArrivePatients);
  $('btn-visit-terapis-ok').addEventListener('click', (e) => {
    const pending = state.pendingVisitMove;
    if (pending) moveVisit(pending.id, pending.from, 'konsultasi', e.currentTarget, $('visit-terapis-select').value);
  });
  setInterval(pollVisits, VISIT_POLL_MS);
  document.addEventListener('visibilitychange', pollVisits);

  document.querySelectorAll('[data-close-modal]').forEach(btn => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });

  // Form submit
  $('form-patient').addEventListener('submit', handlePatientSubmit);
  $('form-record').addEventListener('submit', handleRecordSubmit);
  $('form-settings').addEventListener('submit', async (e) => {
    e.preventDefault();
    localStorage.setItem(STORAGE_KEYS.apiUrl, $('set-api-url').value.trim());
    closeModal('modal-settings');
    $('koneksi-url').textContent = getConfig().apiUrl;
    if (!getConfig().token) {
      showToast('Pengaturan disimpan. Silakan masuk.');
      return;
    }
    showToast('Pengaturan disimpan. Memuat data...');
    await refreshAll();
  });

  // Masuk & keluar
  $('form-login').addEventListener('submit', handleLoginSubmit);
  $('btn-login-settings').addEventListener('click', openSettings);
  $('btn-logout').addEventListener('click', handleLogout);
  $('btn-logout-hp').addEventListener('click', handleLogout);

  // Import pasien
  $('btn-open-import').addEventListener('click', openImportModal);
  $('import-file').addEventListener('change', handleImportFile);
  $('btn-run-import').addEventListener('click', runImport);
  $('btn-import-template').addEventListener('click', downloadImportTemplate);

  // Kelola pengguna
  $('btn-add-user').addEventListener('click', () => openUserModal());
  $('form-user').addEventListener('submit', handleUserSubmit);
  $('form-access').addEventListener('submit', handleAccessSubmit);
  $('form-access').addEventListener('change', handleAccessChange);
  $('access-nama').addEventListener('input', () => captureAccessDraft());
  $('btn-access-default').addEventListener('click', () => {
    if (!accessLevel()) return;
    captureAccessDraft([...(HAK_BAWAAN[state.accessLevelId] || [])]);
    renderAccess();
  });
  $('btn-level-add').addEventListener('click', openLevelModal);
  $('form-level').addEventListener('submit', handleLevelSubmit);
  $('btn-level-delete').addEventListener('click', handleLevelDelete);
  $('btn-level-add-user').addEventListener('click', handleLevelAddUser);
  $('user-jenis').addEventListener('change', () => {
    const u = state.users.find(x => String(x.id) === String(state.editingUserId));
    if ($('user-jenis').value === 'freelance' && u && u.jenis !== 'freelance' && !$('user-sejak').value) $('user-sejak').value = todayISO();
    syncUserSejak();
  });

  // CRM
  $('form-pesan').addEventListener('submit', handleKirimPesan);
  $('pesan-jenis').addEventListener('change', renderPesan);
  $('form-riwayat-pesan').addEventListener('submit', e => { e.preventDefault(); loadCrm($('btn-riwayat-pesan')); });
  $('template-jenis').addEventListener('change', renderTemplate);
  $('template-teks').addEventListener('input', renderTemplatePratinjau);
  $('form-otomatis').addEventListener('submit', simpanPesanOtomatis);
  $('form-template').addEventListener('submit', e => { e.preventDefault(); simpanTemplate($('template-teks').value, $('btn-template-save')); });
  $('btn-template-bawaan').addEventListener('click', async () => {
    if (await tanyaUser({ jenis: 'peringatan', judul: 'Kembalikan ke kalimat bawaan?', isi: 'Perubahan Anda akan hilang.', ya: 'Ya, kembalikan' })) simpanTemplate('', $('btn-template-bawaan'));
  });

  // Upah terapis
  $('btn-tarif').addEventListener('click', openTarif);
  $('tarif-untuk').addEventListener('change', renderTarif);
  $('form-tarif').addEventListener('submit', handleTarifSubmit);
  $('form-upah').addEventListener('submit', handleBayarUpah);
  $('form-upah').addEventListener('input', renderUpahTotal);

  $('user-role').addEventListener('change', () => {
    syncUserNoId();
    const l = state.levels.find(x => x.id === $('user-role').value);
    if (!state.editingUserId) $('user-tampil').checked = !!l && l.kelompok === 'terapis';
  });

  const patientSearch = $('rec-patient-search');
  patientSearch.addEventListener('input', handlePatientSearchInput);
  patientSearch.addEventListener('keydown', handlePatientSearchKey);
  const openPatientSearch = () => {
    if ($('rec-patient-select').value) patientSearch.select(); // langsung ketik untuk mengganti pasien
    else if ($('rec-patient-results').classList.contains('hidden')) searchRecordPatients();
  };
  patientSearch.addEventListener('focus', openPatientSearch);
  patientSearch.addEventListener('click', openPatientSearch); // klik saat kolom sudah aktif
  patientSearch.addEventListener('blur', closePatientResults);
  // Klik/gulir di daftar hasil tidak boleh menutup daftarnya lebih dulu
  $('rec-patient-results').addEventListener('mousedown', (e) => e.preventDefault());
  $('rec-jumlah-sesi').addEventListener('change', handleSessionCountChange);
  $('rec-mulai-sesi').addEventListener('change', rebuildSessions);
  $('form-record').addEventListener('change', (e) => {
    if (e.target.name === 'rec-kategori') handleKategoriChange();
    if (e.target.name === 'rec-hari') rebuildSessions();
    if (e.target.dataset.sessionIndex !== undefined && e.target.value) {
      e.target.closest('li').querySelector('.session-label').textContent = formatSessionDate(e.target.value);
    }
  });
  $('form-record').addEventListener('focusout', (e) => {
    if (e.target.dataset.sessionIndex !== undefined && e.target.isConnected) commitSessionDate(e.target);
  });
  // Memilih jenis tindakan mengisi terapisnya dengan akun yang sedang masuk (bisa diganti)
  [1, 2].forEach(n => $(`rec-tindakan-${n}`).addEventListener('change', () => {
    const ter = $(`rec-tindakan-terapis-${n}`);
    if (!$(`rec-tindakan-${n}`).value) ter.value = '';
    else if (!ter.value) ter.value = defaultTerapisName();
  }));
  $('rec-gula-jenis').addEventListener('change', updateLabStatuses);
  document.addEventListener('input', (e) => {
    if (e.target.classList && e.target.classList.contains('lab-input')) updateLabStatuses();
  });

  // Pencarian
  $('btn-search-records').addEventListener('click', () => {
    refreshAll($('search-records').value.trim());
  });
  $('search-records').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      refreshAll($('search-records').value.trim());
    }
  });
  $('search-patients').addEventListener('input', () => {
    if (!isConfigured()) return;
    cariPasien('menu', $('search-patients').value.trim(), (hasil, menunggu, galat) => renderPatients(menunggu, galat));
  });

  // Event delegation untuk aksi kartu (aman dari karakter kutip/XSS)
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const { action, id, to } = btn.dataset;
    if (action === 'visit-move') handleVisitMove(id, to, btn);
    if (action === 'visit-delete') handleVisitDelete(id, btn);
    if (action === 'visit-complete') openVisitRecord(id, btn, true);
    if (action === 'visit-view-record') openVisitRecord(id, btn, false);
    if (action === 'visit-record') startRecordFromVisit(id, btn);
    if (action === 'visit-create') createVisit(id, btn);
    if (action === 'steril-open') openSterilForm(id);
    if (action === 'booking-new') openBookingForm({ tanggal: state.jadwal.tanggal, jam: to });
    if (action === 'booking-new-patient') openBookingForPatient(id);
    if (action === 'booking-pick') pickBookingPatient(id);
    if (action === 'booking-status') setBookingStatus(id, to, btn);
    if (action === 'booking-move') openBookingForm({ mode: 'pindah', booking: findBooking(id) });
    if (action === 'booking-edit') openBookingForm({ mode: 'ubah', booking: findBooking(id) });
    if (action === 'terapis-libur') toggleTerapisLibur(id, btn);
    if (action === 'kerja-hari') openKerjaHari(id, to);
    if (action === 'kerja-pola') openKerjaPola(id);
    if (action === 'kerja-open-booking') {
      state.jadwalDate = id === todayISO() ? '' : id;
      state.jadwal = null;
      setJadwalView('booking');
    }
    if (action === 'libur-hapus') setKlinikLibur(id, false, btn);
    if (action === 'steril-edit') editSteril(Number(btn.dataset.idx));
    if (action === 'steril-save') saveSteril(Number(btn.dataset.idx), btn);
    if (action === 'pick-patient') pickRecordPatient(id);
    if (action === 'detail-record') openRecordPrint(id);
    if (action === 'send-wa') handleSendWaForRecord(id, btn);
    if (action === 'delete-record') handleDeleteRecord(id);
    if (action === 'edit-record') startEditRecord(id);
    if (action === 'edit-patient') startEditPatient(id);
    if (action === 'delete-patient') handleDeletePatient(id, btn);
    if (action === 'print-ldp') openLdp(id, '', btn);
    if (action === 'visit-ldp') openLdp('', id, btn);
    if (action === 'laporan-periode') setLaporanPeriode(id);
    if (action === 'crm-bagian') setCrmBagian(id);
    if (action === 'pengaturan-bagian') setPengaturanBagian(id);
    if (action === 'pesan-buka') openPesan({ booking_id: id }, btn);
    if (action === 'crm-pesan') openPesan(crmRef(btn), btn, btn.dataset.jenis);
    if (action === 'crm-tandai') handleTandaiPesan(btn);
    if (action === 'template-kata') sisipKata(id);
    if (action === 'upah-tanggal') loadUpah(id, btn);
    if (action === 'upah-bayar') openBayarUpah(id);
    if (action === 'upah-slip') printSlipUpah(id);
    if (action === 'upah-batal') handleBatalUpah(id, btn);
    if (action === 'laporan-pasien') setLaporanPasien(id);
    if (action === 'laporan-bagian') {
      state.laporanBagian = id;
      renderLaporan();
    }
    if (action === 'edit-user') openUserModal(id);
    if (action === 'user-access') {
      pickLevel(id).then(ok => { if (ok) setPengaturanBagian('hak'); });
    }
    if (action === 'level-pick') pickLevel(id);
    if (action === 'reset-pin') handleResetPin(id);
    if (action === 'toggle-user') handleToggleUser(id);
    if (action === 'new-rm-for-patient') {
      // Keluar dari mode edit dulu agar RM baru tidak menimpa RM yang sedang diedit
      if (state.editingRecordId || state.recordVisit) resetRecordForm();
      renderPatientOptions(id);
      loadActiveProgram(id);
      switchTab('input');
    }
  });

  // Jalankan pemuatan awal
  localStorage.removeItem(STORAGE_KEYS.legacyToken);
  state.user = getConfig().token ? loadStoredUser() : null;
  applyRole();
  if (state.user) {
    hideLogin();
    refreshAll();
  } else {
    clearSession();
    showLogin();
  }
});