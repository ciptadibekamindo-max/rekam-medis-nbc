const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGas } = require('./gas-harness');

const PATIENT_HEADERS = ['id', 'no_rm', 'created_at', 'nama', 'no_wa', 'jenis_kelamin', 'tgl_lahir', 'alamat', 'riwayat_alergi'];
const RECORD_HEADERS = [
  'id', 'created_at', 'patient_id', 'no_rm', 'nama_pasien', 'no_wa',
  'tanggal_kunjungan', 'terapis', 'keluhan_utama',
  'tcm_wang_lidah', 'tcm_wen_suara', 'tcm_wen_tanya', 'tcm_qie_nadi',
  'tcm_diferensiasi_sindrom', 'thibun_mizaj',
  'vital_tensi', 'vital_nadi_bpm', 'layanan', 'titik_terapi',
  'resep_herbal', 'anjuran_edukasi', 'jadwal_kontrol', 'wa_terkirim'
];

function recordRow(overrides = {}, headers = RECORD_HEADERS) {
  const base = {
    id: 'rec-1', created_at: '2026-12-01T03:00:00.000Z', patient_id: 'pat-1', no_rm: 'NBC-20261201-AAAA',
    nama_pasien: 'Siti', no_wa: '62811', tanggal_kunjungan: '2026-12-01', terapis: 'Ani',
    keluhan_utama: 'lama', wa_terkirim: true, ...overrides
  };
  return headers.map(h => (base[h] === undefined ? '' : base[h]));
}

function patientRow(overrides = {}) {
  const base = {
    id: 'pat-1', no_rm: 'NBC-20261201-AAAA', created_at: '2026-12-01T02:00:00.000Z', nama: 'Siti',
    no_wa: '62811', jenis_kelamin: 'P', tgl_lahir: '', alamat: 'Bekasi', riwayat_alergi: '', ...overrides
  };
  return PATIENT_HEADERS.map(h => base[h]);
}

function rowObj(headers, row) {
  const o = {};
  headers.forEach((h, i) => { o[h] = row[i]; });
  return o;
}

const editData = (overrides = {}) => ({
  patient_id: 'pat-1', no_rm: 'NBC-20261201-AAAA', nama_pasien: 'Siti', no_wa: '62811',
  tanggal_kunjungan: '2026-12-02', terapis: 'Budi', keluhan_utama: 'baru', ...overrides
});

test('update_record mengubah field dan mempertahankan id, created_at, wa_terkirim', () => {
  const gas = loadGas({ sheets: { RekamMedis: [RECORD_HEADERS, recordRow()] } });
  const res = gas.post({ action: 'update_record', token: 't', id: 'rec-1', data: editData() });
  assert.equal(res.ok, true, res.error);
  const row = rowObj(RECORD_HEADERS, gas.sheet('RekamMedis')[1]);
  assert.equal(row.keluhan_utama, 'baru');
  assert.equal(row.terapis, 'Budi');
  assert.equal(row.tanggal_kunjungan, '2026-12-02');
  assert.equal(row.id, 'rec-1');
  assert.equal(row.created_at, '2026-12-01T03:00:00.000Z');
  assert.equal(row.wa_terkirim, true);
  assert.equal(gas.sheet('RekamMedis').length, 2);
});

test('update_record id tidak ada → error', () => {
  const gas = loadGas({ sheets: { RekamMedis: [RECORD_HEADERS, recordRow()] } });
  const res = gas.post({ action: 'update_record', token: 't', id: 'rec-x', data: editData() });
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Data tidak ditemukan.');
});

test('update_record tanpa keluhan → error validasi', () => {
  const gas = loadGas({ sheets: { RekamMedis: [RECORD_HEADERS, recordRow()] } });
  const res = gas.post({ action: 'update_record', token: 't', id: 'rec-1', data: editData({ keluhan_utama: '  ' }) });
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Nama pasien dan keluhan utama wajib diisi.');
  assert.equal(rowObj(RECORD_HEADERS, gas.sheet('RekamMedis')[1]).keluhan_utama, 'lama');
});

test('update_record menulis berdasarkan nama header', () => {
  const shuffled = [...RECORD_HEADERS].reverse().concat(['catatan']);
  const row = recordRow({ catatan: 'jangan diubah' }, shuffled);
  const gas = loadGas({ sheets: { RekamMedis: [shuffled, row] } });
  const res = gas.post({ action: 'update_record', token: 't', id: 'rec-1', data: editData() });
  assert.equal(res.ok, true, res.error);
  const saved = rowObj(shuffled, gas.sheet('RekamMedis')[1]);
  assert.equal(saved.keluhan_utama, 'baru');
  assert.equal(saved.terapis, 'Budi');
  assert.equal(saved.catatan, 'jangan diubah');
  assert.equal(saved.id, 'rec-1');
});

test('update_record token salah → ditolak', () => {
  const gas = loadGas({ sheets: { RekamMedis: [RECORD_HEADERS, recordRow()] } });
  const res = gas.post({ action: 'update_record', token: 'salah', id: 'rec-1', data: editData() });
  assert.equal(res.ok, false);
  assert.equal(rowObj(RECORD_HEADERS, gas.sheet('RekamMedis')[1]).keluhan_utama, 'lama');
});

test('update_record supabase: PATCH ke id ter-encode dengan header apikey', () => {
  const gas = loadGas({ props: { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_k' } });
  gas.onFetch(() => ({ code: 200, body: JSON.stringify([{ id: 'a b', keluhan_utama: 'baru' }]) }));
  const res = gas.post({ action: 'update_record', token: 't', id: 'a b', data: editData() });
  assert.equal(res.ok, true, res.error);
  const call = gas.fetchCalls.find(c => c.opts.method === 'PATCH');
  assert.equal(call.url, 'https://x.supabase.co/rest/v1/medical_records?id=eq.a%20b');
  assert.equal(call.opts.method, 'PATCH');
  assert.equal(call.opts.headers.apikey, 'sb_secret_k');
  const body = JSON.parse(call.opts.payload);
  assert.equal(body.keluhan_utama, 'baru');
  assert.equal('id' in body, false);
  assert.equal('created_at' in body, false);
  assert.equal('wa_terkirim' in body, false);
});

test('update_record supabase: id tidak ada → error', () => {
  const gas = loadGas({ props: { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_k' } });
  gas.onFetch(() => ({ code: 200, body: '[]' }));
  const res = gas.post({ action: 'update_record', token: 't', id: 'nope', data: editData() });
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Data tidak ditemukan.');
});

test('create_record tetap berfungsi (regresi)', () => {
  const gas = loadGas({ sheets: { RekamMedis: [RECORD_HEADERS] } });
  const res = gas.post({ action: 'create_record', token: 't', data: editData() });
  assert.equal(res.ok, true, res.error);
  const row = rowObj(RECORD_HEADERS, gas.sheet('RekamMedis')[1]);
  assert.equal(row.keluhan_utama, 'baru');
  assert.equal(row.wa_terkirim, false);
});

module.exports = { PATIENT_HEADERS, RECORD_HEADERS, recordRow, patientRow, rowObj };

// ---------------- update_patient ----------------
const patData = (overrides = {}) => ({
  nama: 'Siti Aminah', no_wa: '0812345', jenis_kelamin: 'P', tgl_lahir: '1990-01-02',
  alamat: 'Serang Baru', riwayat_alergi: 'madu', ...overrides
});

test('update_patient mengubah data dan mempertahankan no_rm', () => {
  const gas = loadGas({ sheets: { Pasien: [PATIENT_HEADERS, patientRow()] } });
  const res = gas.post({ action: 'update_patient', token: 't', id: 'pat-1', data: patData({ no_rm: 'NBC-HACK' }) });
  assert.equal(res.ok, true, res.error);
  const row = rowObj(PATIENT_HEADERS, gas.sheet('Pasien')[1]);
  assert.equal(row.nama, 'Siti Aminah');
  assert.equal(row.no_wa, '62812345');
  assert.equal(row.alamat, 'Serang Baru');
  assert.equal(row.riwayat_alergi, 'madu');
  assert.equal(row.tgl_lahir, '1990-01-02');
  assert.equal(row.no_rm, 'NBC-20261201-AAAA');
  assert.equal(row.created_at, '2026-12-01T02:00:00.000Z');
});

test('update_patient menyalin nama & WA ke rekam medis miliknya saja', () => {
  const gas = loadGas({
    sheets: {
      Pasien: [PATIENT_HEADERS, patientRow(), patientRow({ id: 'pat-2', nama: 'Budi', no_rm: 'NBC-B' })],
      RekamMedis: [
        RECORD_HEADERS,
        recordRow({ id: 'r1' }),
        recordRow({ id: 'r2', patient_id: 'pat-2', nama_pasien: 'Budi', no_wa: '62899' }),
        recordRow({ id: 'r3' })
      ]
    }
  });
  const res = gas.post({ action: 'update_patient', token: 't', id: 'pat-1', data: patData() });
  assert.equal(res.ok, true, res.error);
  assert.equal(res.recordsUpdated, 2);
  const recs = gas.sheet('RekamMedis').slice(1).map(r => rowObj(RECORD_HEADERS, r));
  assert.deepEqual(recs.map(r => [r.id, r.nama_pasien, r.no_wa]), [
    ['r1', 'Siti Aminah', '62812345'],
    ['r2', 'Budi', '62899'],
    ['r3', 'Siti Aminah', '62812345']
  ]);
  assert.equal(recs[0].keluhan_utama, 'lama');
});

test('update_patient tanpa nama → error validasi', () => {
  const gas = loadGas({ sheets: { Pasien: [PATIENT_HEADERS, patientRow()] } });
  const res = gas.post({ action: 'update_patient', token: 't', id: 'pat-1', data: patData({ nama: ' ' }) });
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Nama dan nomor WhatsApp wajib diisi.');
  assert.equal(rowObj(PATIENT_HEADERS, gas.sheet('Pasien')[1]).nama, 'Siti');
});

test('update_patient id tidak ada → error', () => {
  const gas = loadGas({ sheets: { Pasien: [PATIENT_HEADERS, patientRow()] } });
  const res = gas.post({ action: 'update_patient', token: 't', id: 'pat-x', data: patData() });
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Data tidak ditemukan.');
});

test('update_patient supabase: PATCH pasien lalu rekam medis miliknya', () => {
  const gas = loadGas({ props: { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_k' } });
  gas.onFetch((url) => url.includes('/patients')
    ? { code: 200, body: JSON.stringify([{ id: 'p 1', nama: 'Siti Aminah' }]) }
    : { code: 200, body: JSON.stringify([{ id: 'r1' }, { id: 'r2' }]) });
  const res = gas.post({ action: 'update_patient', token: 't', id: 'p 1', data: patData() });
  assert.equal(res.ok, true, res.error);
  assert.equal(res.recordsUpdated, 2);
  assert.equal(gas.fetchCalls[0].url, 'https://x.supabase.co/rest/v1/patients?id=eq.p%201');
  assert.equal(gas.fetchCalls[0].opts.method, 'PATCH');
  const pBody = JSON.parse(gas.fetchCalls[0].opts.payload);
  assert.equal('no_rm' in pBody, false);
  assert.equal(gas.fetchCalls[1].url, 'https://x.supabase.co/rest/v1/medical_records?patient_id=eq.p%201');
  assert.deepEqual(JSON.parse(gas.fetchCalls[1].opts.payload), { nama_pasien: 'Siti Aminah', no_wa: '62812345' });
});

// ---------------- cek darah (kolom lab_*) ----------------
const LAB_HEADERS = ['lab_gula_darah', 'lab_gula_jenis', 'lab_asam_urat', 'lab_kolesterol', 'lab_hemoglobin'];
const PROGRAM_HEADERS = ['kategori_pasien', 'jumlah_sesi', 'jadwal_sesi', 'diagnosa_dokter', 'prognosis', 'terapis_tindakan_1', 'terapis_tindakan_2'];

test('create_record pada sheet lama 23 kolom menambah kolom baru di kanan', () => {
  const oldRow = recordRow();
  const gas = loadGas({ sheets: { RekamMedis: [RECORD_HEADERS.slice(), oldRow.slice()] } });
  const res = gas.post({ action: 'create_record', token: 't', data: editData({ lab_gula_darah: '210', lab_gula_jenis: 'sewaktu' }) });
  assert.equal(res.ok, true, res.error);
  const sheet = gas.sheet('RekamMedis');
  assert.deepEqual(sheet[0], RECORD_HEADERS.concat(LAB_HEADERS, PROGRAM_HEADERS));
  assert.deepEqual(sheet[1].slice(0, RECORD_HEADERS.length), oldRow);
  const row = rowObj(sheet[0], sheet[2]);
  assert.strictEqual(row.lab_gula_darah, 210);
  assert.equal(row.lab_gula_jenis, 'sewaktu');
  assert.equal(row.keluhan_utama, 'baru');
});

test('create_record menulis berdasarkan header aktual', () => {
  const shuffled = RECORD_HEADERS.concat(LAB_HEADERS).reverse();
  const gas = loadGas({ sheets: { RekamMedis: [shuffled.slice()] } });
  const res = gas.post({ action: 'create_record', token: 't', data: editData({ lab_kolesterol: '245' }) });
  assert.equal(res.ok, true, res.error);
  const row = rowObj(shuffled, gas.sheet('RekamMedis')[1]);
  assert.equal(row.keluhan_utama, 'baru');
  assert.strictEqual(row.lab_kolesterol, 245);
  assert.equal(row.terapis, 'Budi');
});

test('update_record mengisi kolom lab dan menambah kolom bila belum ada', () => {
  const gas = loadGas({ sheets: { RekamMedis: [RECORD_HEADERS.slice(), recordRow()] } });
  const res = gas.post({ action: 'update_record', token: 't', id: 'rec-1', data: editData({ lab_hemoglobin: '11.5', lab_asam_urat: '7,5' }) });
  assert.equal(res.ok, true, res.error);
  const sheet = gas.sheet('RekamMedis');
  assert.deepEqual(sheet[0], RECORD_HEADERS.concat(LAB_HEADERS, PROGRAM_HEADERS));
  const row = rowObj(sheet[0], sheet[1]);
  assert.strictEqual(row.lab_hemoglobin, 11.5);
  assert.strictEqual(row.lab_asam_urat, 7.5);
  assert.equal(row.id, 'rec-1');
});

test('lab_gula_jenis hanya sewaktu/puasa/2jpp dan kosong bila gula kosong', () => {
  const gas = loadGas({ sheets: { RekamMedis: [RECORD_HEADERS.concat(LAB_HEADERS)] } });
  gas.post({ action: 'create_record', token: 't', data: editData({ lab_gula_darah: '95', lab_gula_jenis: 'acak' }) });
  gas.post({ action: 'create_record', token: 't', data: editData({ lab_gula_darah: '', lab_gula_jenis: 'puasa' }) });
  gas.post({ action: 'create_record', token: 't', data: editData({ lab_gula_darah: ' 130 ', lab_gula_jenis: '2jpp' }) });
  const sheet = gas.sheet('RekamMedis');
  const rows = sheet.slice(1).map(r => rowObj(sheet[0], r));
  assert.deepEqual(rows.map(r => [r.lab_gula_darah, r.lab_gula_jenis]), [[95, ''], ['', ''], [130, '2jpp']]);
});

test('nilai cek darah disimpan sebagai angka (aman dari locale Sheets)', () => {
  const gas = loadGas({ sheets: { RekamMedis: [RECORD_HEADERS.concat(LAB_HEADERS)] } });
  const res = gas.post({ action: 'create_record', token: 't', data: editData({ lab_gula_darah: '130', lab_gula_jenis: 'puasa', lab_asam_urat: '5,6', lab_kolesterol: ' 245 ', lab_hemoglobin: '12.5' }) });
  assert.equal(res.ok, true, res.error);
  const sheet = gas.sheet('RekamMedis');
  const row = rowObj(sheet[0], sheet[1]);
  assert.strictEqual(row.lab_gula_darah, 130);
  assert.strictEqual(row.lab_asam_urat, 5.6);
  assert.strictEqual(row.lab_kolesterol, 245);
  assert.strictEqual(row.lab_hemoglobin, 12.5);
  assert.strictEqual(row.lab_gula_jenis, 'puasa');
});

test('nilai cek darah bukan angka tetap disimpan sebagai teks', () => {
  const gas = loadGas({ sheets: { RekamMedis: [RECORD_HEADERS.concat(LAB_HEADERS)] } });
  gas.post({ action: 'create_record', token: 't', data: editData({ lab_hemoglobin: 'hemolisis', lab_kolesterol: '' }) });
  const sheet = gas.sheet('RekamMedis');
  const row = rowObj(sheet[0], sheet[1]);
  assert.strictEqual(row.lab_hemoglobin, 'hemolisis');
  assert.strictEqual(row.lab_kolesterol, '');
});

test('keluhan & tindakan yang diinginkan: tersimpan saat registrasi, bisa diedit, tidak hilang oleh halaman versi lama', () => {
  // Sheet lama belum punya kedua kolom: ditambahkan di ujung kanan
  const gas = loadGas({ sheets: { Pasien: [PATIENT_HEADERS.slice(0, 9), patientRow().slice(0, 9)] } });
  const isi = { keluhan_utama: ' Pusing ', tindakan_diinginkan: 'Sesuai Hasil Konsultasi / Arahan Terapis' };
  const res = gas.post({ action: 'create_patient', token: 't', data: patData(isi) });
  assert.equal(res.ok, true, res.error);
  assert.deepEqual(gas.sheet('Pasien')[0].slice(-2), ['keluhan_utama', 'tindakan_diinginkan']);
  const get = () => { const p = gas.sheet('Pasien'); const r = rowObj(p[0], p[2]); return [r.keluhan_utama, r.tindakan_diinginkan, r.riwayat_alergi]; };
  assert.deepEqual(get(), ['Pusing', isi.tindakan_diinginkan, 'madu']);
  const edit = d => assert.equal(gas.post({ action: 'update_patient', token: 't', id: res.data.id, data: patData(d) }).ok, true);
  edit({});
  assert.deepEqual(get(), ['Pusing', isi.tindakan_diinginkan, 'madu']);
  edit({ keluhan_utama: '', tindakan_diinginkan: 'Gurah' });
  assert.deepEqual(get(), ['', 'Gurah', 'madu']);
});
