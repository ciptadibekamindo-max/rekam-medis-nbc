// Uji fungsi murni di app.js (dimuat di vm dengan stub browser minimal).
process.env.TZ = 'Asia/Jakarta';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadApp() {
  const ctx = {
    console,
    document: { addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {} }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8'), ctx, { filename: 'app.js' });
  return ctx;
}

const app = loadApp();

test('toInputDate mengubah ISO UTC dari Sheets ke tanggal lokal WIB', () => {
  assert.equal(app.toInputDate('2026-12-22T17:00:00.000Z'), '2026-12-23');
});

test('toInputDate membiarkan format yyyy-MM-dd apa adanya', () => {
  assert.equal(app.toInputDate('2026-05-01'), '2026-05-01');
});

test('toInputDate nilai kosong/tidak valid → string kosong', () => {
  assert.equal(app.toInputDate(''), '');
  assert.equal(app.toInputDate(null), '');
  assert.equal(app.toInputDate(undefined), '');
  assert.equal(app.toInputDate('bukan tanggal'), '');
});

// ---------------- labStatus ----------------
const cases = [
  // [kind, value, opts, expected]
  ['gula', '69', { jenis: 'sewaktu' }, 'rendah'],
  ['gula', '70', { jenis: 'sewaktu' }, 'normal'],
  ['gula', '199', { jenis: 'sewaktu' }, 'normal'],
  ['gula', '200', { jenis: 'sewaktu' }, 'tinggi'],
  ['gula', '99', { jenis: 'puasa' }, 'normal'],
  ['gula', '100', { jenis: 'puasa' }, 'batas'],
  ['gula', '125', { jenis: 'puasa' }, 'batas'],
  ['gula', '126', { jenis: 'puasa' }, 'tinggi'],
  ['gula', '69', { jenis: 'puasa' }, 'rendah'],
  ['gula', '139', { jenis: '2jpp' }, 'normal'],
  ['gula', '140', { jenis: '2jpp' }, 'batas'],
  ['gula', '199', { jenis: '2jpp' }, 'batas'],
  ['gula', '200', { jenis: '2jpp' }, 'tinggi'],
  ['asam_urat', '7', { jk: 'L' }, 'normal'],
  ['asam_urat', '7.1', { jk: 'L' }, 'tinggi'],
  ['asam_urat', '6', { jk: 'P' }, 'normal'],
  ['asam_urat', '6.1', { jk: 'P' }, 'tinggi'],
  ['asam_urat', '6.5', { jk: '' }, 'normal'],
  ['kolesterol', '199', {}, 'normal'],
  ['kolesterol', '200', {}, 'batas'],
  ['kolesterol', '239', {}, 'batas'],
  ['kolesterol', '240', {}, 'tinggi'],
  ['hemoglobin', '12.9', { jk: 'L' }, 'rendah'],
  ['hemoglobin', '13', { jk: 'L' }, 'normal'],
  ['hemoglobin', '17', { jk: 'L' }, 'normal'],
  ['hemoglobin', '17.1', { jk: 'L' }, 'tinggi'],
  ['hemoglobin', '11.9', { jk: 'P' }, 'rendah'],
  ['hemoglobin', '12', { jk: 'P' }, 'normal'],
  ['hemoglobin', '15.1', { jk: 'P' }, 'tinggi'],
  ['hemoglobin', '12.5', { jk: '' }, 'normal'],
  ['asam_urat', '7,5', { jk: 'L' }, 'tinggi'],
  ['kolesterol', '', {}, ''],
  ['kolesterol', 'abc', {}, ''],
  ['gula', '150', {}, 'normal']
];
for (const [kind, value, opts, expected] of cases) {
  test(`labStatus ${kind} ${JSON.stringify(value)} ${JSON.stringify(opts)} → ${expected || "''"}`, () => {
    assert.equal(app.labStatus(kind, value, opts), expected);
  });
}

// ---------------- formatLabSummary ----------------
test('formatLabSummary merangkum hanya nilai yang diisi, dengan status', () => {
  const rec = { lab_gula_darah: '130', lab_gula_jenis: 'puasa', lab_asam_urat: '7.5', lab_kolesterol: '', lab_hemoglobin: '' };
  assert.equal(app.formatLabSummary(rec, 'L'), 'Gula darah puasa 130 mg/dL (Tinggi); Asam urat 7.5 mg/dL (Tinggi)');
});

test('formatLabSummary menerima angka dari Sheets dan jenis 2jpp', () => {
  const rec = { lab_gula_darah: 150, lab_gula_jenis: '2jpp', lab_kolesterol: 180, lab_hemoglobin: 11.5 };
  assert.equal(app.formatLabSummary(rec, 'P'), 'Gula darah 2 jam PP 150 mg/dL (Batas); Kolesterol 180 mg/dL (Normal); Hb 11.5 g/dL (Rendah)');
});

test('formatLabSummary kosong bila tidak ada cek darah', () => {
  assert.equal(app.formatLabSummary({}, 'L'), '');
  assert.equal(app.formatLabSummary({ lab_gula_darah: '', lab_hemoglobin: null }, 'L'), '');
});

// ---------------- Import pasien: pemetaan kolom & normalisasi ----------------
test('mapImportHeaders mengenali sinonim judul kolom', () => {
  const map = app.mapImportHeaders(['No. RM', 'Nama Pasien', 'No HP', 'L/P', 'Tgl Lahir', 'Alamat', 'Alergi', 'Catatan']);
  assert.deepEqual(JSON.parse(JSON.stringify(map)), { no_rm: 0, nama: 1, no_wa: 2, jenis_kelamin: 3, tgl_lahir: 4, alamat: 5, riwayat_alergi: 6 });
  const map2 = app.mapImportHeaders(['NAMA', 'Nomor WhatsApp', 'Jenis Kelamin', 'Tanggal Lahir', 'Riwayat Alergi / Kontraindikasi', 'Nomor RM']);
  assert.deepEqual(JSON.parse(JSON.stringify(map2)), { nama: 0, no_wa: 1, jenis_kelamin: 2, tgl_lahir: 3, riwayat_alergi: 4, no_rm: 5 });
});

test('parseImportSheet menemukan baris judul dan melewati baris kosong', () => {
  const aoa = [
    ['DAFTAR PASIEN KLINIK'],
    [],
    ['No RM', 'Nama', 'No WA'],
    [123, 'Budi', 81234567890],
    ['', '', ''],
    ['000045', '  Siti   Aminah ', '0812-3456-789']
  ];
  const res = app.parseImportSheet(aoa);
  assert.equal(res.error, undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(res.items)), [
    { line: 4, data: { no_rm: '000123', nama: 'Budi', no_wa: '81234567890', jenis_kelamin: '', tgl_lahir: '', alamat: '', riwayat_alergi: '' } },
    { line: 6, data: { no_rm: '000045', nama: 'Siti Aminah', no_wa: '0812-3456-789', jenis_kelamin: '', tgl_lahir: '', alamat: '', riwayat_alergi: '' } }
  ]);
});

test('parseImportSheet tanpa kolom Nama → pesan error', () => {
  assert.equal(app.parseImportSheet([['A', 'B'], [1, 2]]).error, 'Kolom "Nama" tidak ditemukan. Gunakan template atau beri judul kolom "Nama".');
  assert.equal(app.parseImportSheet([['Nama'], ['']]).error, 'Tidak ada baris data pasien di file.');
});

test('normalizeImportRow: jenis kelamin', () => {
  const map = { nama: 0, jenis_kelamin: 1 };
  const jk = (v) => app.normalizeImportRow(['A', v], map).jenis_kelamin;
  assert.deepEqual(['L', 'lk', 'Laki-laki', 'PRIA', 'P', 'pr', 'Perempuan', 'wanita', 'x', ''].map(jk), ['L', 'L', 'L', 'L', 'P', 'P', 'P', 'P', '', '']);
});

test('normalizeImportRow: tanggal lahir', () => {
  const map = { nama: 0, tgl_lahir: 1 };
  const tgl = (v) => app.normalizeImportRow(['A', v], map).tgl_lahir;
  assert.equal(tgl(new Date(1990, 11, 31)), '1990-12-31');
  assert.equal(tgl('31/12/1990'), '1990-12-31');
  assert.equal(tgl('1-2-1985'), '1985-02-01');
  assert.equal(tgl('1990-12-31'), '1990-12-31');
  assert.equal(tgl('31.12.1990'), '1990-12-31');
  assert.equal(tgl('31/02/1990'), '');
  assert.equal(tgl('kemarin'), '');
  assert.equal(tgl(''), '');
});

test('normalizeImportRow: No RM angka panjang tidak dipotong, teks lain dibiarkan', () => {
  const map = { no_rm: 0, nama: 1 };
  assert.equal(app.normalizeImportRow([1234567, 'A'], map).no_rm, '1234567');
  assert.equal(app.normalizeImportRow(['RM-77', 'A'], map).no_rm, 'RM-77');
  assert.equal(app.normalizeImportRow([45.0, 'A'], map).no_rm, '000045');
});

test('buildImportBatches: baris ber-No RM dulu, dibagi per ukuran kelompok', () => {
  const items = [
    { line: 2, data: { nama: 'A', no_rm: '' } },
    { line: 3, data: { nama: 'B', no_rm: '000009' } },
    { line: 4, data: { nama: 'C', no_rm: '' } },
    { line: 5, data: { nama: 'D', no_rm: '000003' } }
  ];
  const batches = app.buildImportBatches(items, 3);
  assert.deepEqual(JSON.parse(JSON.stringify(batches.map(b => b.map(x => x.line)))), [[3, 5, 2], [4]]);
});

// ---------------- Antrean kunjungan ----------------
test('VISIT_STEPS & label berurutan Registrasi → Selesai', () => {
  assert.deepEqual(Array.from(app.VISIT_STEPS), ['registrasi', 'konsultasi', 'terapi', 'selesai']);
  assert.equal(app.VISIT_LABEL.terapi, 'Tindakan Terapi');
});

test('visitNeighbors memberi tahap sebelum & sesudah (null di ujung)', () => {
  const n = (s) => JSON.parse(JSON.stringify(app.visitNeighbors(s)));
  assert.deepEqual(n('registrasi'), { prev: null, next: 'konsultasi' });
  assert.deepEqual(n('terapi'), { prev: 'konsultasi', next: 'selesai' });
  assert.deepEqual(n('selesai'), { prev: 'terapi', next: null });
  assert.deepEqual(n('aneh'), { prev: null, next: null });
});

test('visitTimeline: petugas per tahap yang sudah dilalui; data lama "tidak tercatat"', () => {
  const lines = (v) => JSON.parse(JSON.stringify(app.visitTimeline(v))).map(l => `${l.tahap}: ${l.oleh}`);
  const jam = '2026-12-24T01:15:00.000Z';
  assert.deepEqual(lines({ status: 'selesai', jam_registrasi: jam, jam_konsultasi: jam, jam_terapi: jam, jam_selesai: jam,
    oleh_registrasi: 'Siti', terapis: 'Ani', oleh_selesai: 'Budi',
    tindakan: [{ jenis: 'Bekam', terapis: 'Budi' }, { jenis: 'Akupresure', terapis: '' }] }),
  ['Registrasi: Siti', 'Konsultasi: Ani', 'Tindakan: Bekam (Budi), Akupresure', 'Selesai: Budi']);
  assert.deepEqual(lines({ status: 'selesai', created_at: jam }), ['Registrasi: tidak tercatat', 'Selesai: tidak tercatat']);
  assert.deepEqual(lines({ status: 'terapi', oleh_registrasi: 'Siti', jam_konsultasi: jam, jam_terapi: jam, tindakan: [] }),
    ['Registrasi: Siti', 'Konsultasi: belum ditentukan', 'Tindakan: belum diisi']);
  assert.equal(app.visitTimeline({ status: 'registrasi', jam_registrasi: jam })[0].jam, '08.15');
});

test('sterilisasi: hitungan, ringkasan, dan baris riwayat', () => {
  const note = { tindakan: 'Bekam', alat: 'Sekali pakai, dibuang', pakaian: 'Tidak dipakai', petugas: 'Budi', jam: '2026-12-25T02:55:00.000Z' };
  const v = { status: 'selesai', wajib_steril: 'ya', tanggal: '2026-12-24', oleh_registrasi: 'Siti', oleh_selesai: 'Ani',
    tindakan: [{ jenis: 'Bekam', terapis: 'Budi' }, { jenis: 'Ruqyah', terapis: 'Ani' }], steril: [note] };
  assert.equal(app.sterilPendingCount([v, { ...v, steril: [] }]), 3);
  const lines = JSON.parse(JSON.stringify(app.visitTimeline(v))).filter(l => l.tahap === 'Sterilisasi').map(l => l.oleh);
  assert.match(lines[0], /^Bekam: alat sekali pakai, dibuang, tanpa kain, tempat dibersihkan \(Budi, 25 Des 2026\)$/);
  assert.equal(lines[1], 'Ruqyah: belum diisi');
  assert.match(app.sterilSummary({ alat: 'Alat disterilkan, jarum sekali pakai & dibuang', pakaian: 'Diganti bersih' }), /^alat disterilkan, jarum sekali pakai & dibuang, kain diganti bersih/);
  assert.equal(app.visitTimeline({ ...v, wajib_steril: '', steril: [] }).filter(l => l.tahap === 'Sterilisasi').length, 0);
});

test('slotInfo & jadwalSlots: sisa ruangan, terapis sibuk, jam lewat, jam di luar jam buka', () => {
  const day = { tanggal: '2026-12-26', hariIni: '2026-12-26', jamSekarang: '10:30', ruangan: 2, slots: ['09:00', '10:00', '11:00'], bookings: [
    { id: 'a', jam: '10:00', status: 'Terjadwal', terapis: 'Ani' }, { id: 'b', jam: '10:00', status: 'Datang', terapis: '' },
    { id: 'c', jam: '10:00', status: 'Batal', terapis: 'Budi' }, { id: 'd', jam: '08:00', status: 'Terkonfirmasi', terapis: '' }] };
  const s = (jam, ig) => { const x = app.slotInfo(day, jam, ig); return [x.sisa, x.sibuk.join(), x.lewat]; };
  assert.deepEqual(s('10:00'), [0, 'Ani', false]);
  assert.deepEqual(s('10:00', 'a'), [1, '', false]);
  assert.deepEqual(s('09:00'), [2, '', true]);
  assert.equal(app.jadwalSlots(day).join(), '08:00,09:00,10:00,11:00');
});

test('groupVisits mengelompokkan per status, status tak dikenal → registrasi', () => {
  const g = app.groupVisits([
    { id: 1, status: 'konsultasi' }, { id: 2, status: 'registrasi' },
    { id: 3, status: 'x' }, { id: 4, status: 'selesai' }
  ]);
  assert.deepEqual(Array.from(Object.keys(g)), ['registrasi', 'konsultasi', 'terapi', 'selesai']);
  assert.deepEqual(Array.from(g.registrasi, v => v.id), [2, 3]);
  assert.deepEqual(Array.from(g.konsultasi, v => v.id), [1]);
  assert.equal(g.terapi.length, 0);
  assert.equal(app.groupVisits(null).selesai.length, 0);
});

test('formatTimeId menampilkan jam:menit WIB', () => {
  assert.equal(app.formatTimeId('2026-12-23T02:05:00.000Z'), '09.05');
  assert.equal(app.formatTimeId(''), '');
  assert.equal(app.formatTimeId('bukan'), '');
});

test('shouldPollVisits hanya saat masuk, terlihat, di Dashboard, dan tidak sibuk', () => {
  const ok = { loggedIn: true, visible: true, tab: 'dashboard', busy: false };
  assert.equal(app.shouldPollVisits(ok), true);
  assert.equal(app.shouldPollVisits({ ...ok, loggedIn: false }), false);
  assert.equal(app.shouldPollVisits({ ...ok, visible: false }), false);
  assert.equal(app.shouldPollVisits({ ...ok, tab: 'riwayat' }), false);
  assert.equal(app.shouldPollVisits({ ...ok, busy: true }), false);
});

test('gangguan koneksi dibedakan dari penolakan server (tautan Pengaturan di halaman Masuk)', async () => {
  const kirim = (fetch) => { const a = loadApp(); a.fetch = fetch; return a.apiPost({ action: 'login' }); };
  await assert.rejects(kirim(async () => { throw new TypeError('Failed to fetch'); }), e => e.koneksi === true && /internet/.test(e.message));
  await assert.rejects(kirim(async () => ({ text: async () => '<html>' })), e => e.koneksi === true);
  const salah = await kirim(async () => ({ text: async () => '{"ok":false,"error":"Nama pengguna atau PIN salah."}' }));
  assert.equal(salah.error, 'Nama pengguna atau PIN salah.');
});

test('menu Pengaturan hanya untuk Administrator dan tersembunyi sejak awal', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  ['btn-open-settings', 'btn-open-settings-hp', 'btn-setup-alert-open'].forEach(id =>
    assert.match(html, new RegExp(`id="${id}"[^>]*class="admin-only hidden `), id));
  assert.match(html, /id="btn-login-settings"[^>]*class="hidden /);
  // Pengguna & Hak Akses menjadi bagian Pengaturan, bukan menu sendiri
  assert.doesNotMatch(html, /data-tab="(pengguna|hak)"/);
  const isi = html.slice(html.indexOf('id="tab-pengaturan"'), html.indexOf('id="tab-kosong"'));
  ['users-list', 'form-access', 'btn-koneksi-ubah'].forEach(id => assert.ok(isi.includes(`id="${id}"`), id));
});

test('pilihan tindakan: nilai lama di luar daftar tetap ada dan di-escape', () => {
  assert.equal((app.tindakanOptions(['Gurah'], 'Gurah').match(/<option/g) || []).length, 2);
  assert.match(app.tindakanOptions(['Gurah'], '<b>'), /value="&lt;b&gt;"/);
});
