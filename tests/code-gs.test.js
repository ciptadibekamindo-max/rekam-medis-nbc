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
  const call = gas.fetchCalls[0];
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
