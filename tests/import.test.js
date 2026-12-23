const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGas } = require('./gas-harness');
const { userRow, withUsers, login } = require('./user-helpers');

const PATIENT_HEADERS = ['id', 'no_rm', 'created_at', 'nama', 'no_wa', 'jenis_kelamin', 'tgl_lahir', 'alamat', 'riwayat_alergi'];

function patientRow(over = {}) {
  const base = {
    id: 'p-' + Math.random().toString(36).slice(2), no_rm: '000001', created_at: '2026-01-01T00:00:00.000Z',
    nama: 'Siti', no_wa: '62811', jenis_kelamin: 'P', tgl_lahir: '', alamat: '', riwayat_alergi: '', ...over
  };
  return PATIENT_HEADERS.map(h => base[h]);
}

function gasWithPatients(rows) {
  return loadGas({ sheets: { Pasien: [PATIENT_HEADERS.slice(), ...rows] } });
}

const imp = (gas, rows, dryRun = false) => gas.post({ action: 'import_patients', token: 't', rows, dryRun });
const patients = (gas) => gas.get({ action: 'list_patients', token: 't' }).data;

// ---------------- nomor RM 6 digit ----------------
test('pasien baru pertama mendapat nomor RM 000001', () => {
  const gas = gasWithPatients([]);
  const res = gas.post({ action: 'create_patient', token: 't', data: { nama: 'Ani', no_wa: '0811' } });
  assert.equal(res.ok, true, res.error);
  assert.equal(res.data.no_rm, '000001');
});

test('nomor RM baru = RM 6 digit terbesar + 1, mengabaikan format NBC-…', () => {
  const gas = gasWithPatients([
    patientRow({ no_rm: '004521' }),
    patientRow({ no_rm: 123 }),
    patientRow({ no_rm: 'NBC-20261201-ABCD' })
  ]);
  const res = gas.post({ action: 'create_patient', token: 't', data: { nama: 'Ani', no_wa: '0811' } });
  assert.equal(res.data.no_rm, '004522');
});

test('nomor RM angka dari Sheets (123) dibaca sebagai 000123', () => {
  const gas = gasWithPatients([patientRow({ no_rm: 123, nama: 'Lama' })]);
  assert.equal(patients(gas)[0].no_rm, '000123');
});

// ---------------- import_patients ----------------
test('dryRun hanya memberi status tanpa menyimpan', () => {
  const gas = gasWithPatients([]);
  const res = imp(gas, [{ no_rm: '12', nama: 'Budi', no_wa: '0812345678' }], true);
  assert.equal(res.ok, true, res.error);
  assert.deepEqual(res.data.counts, { ok: 1, skip: 0, error: 0 });
  assert.equal(res.data.results[0].no_rm, '000012');
  assert.equal(gas.sheet('Pasien').length, 1);
});

test('import menyimpan, melengkapi nol RM, dan merapikan WA', () => {
  const gas = gasWithPatients([]);
  const res = imp(gas, [
    { no_rm: '000123', nama: 'Budi', no_wa: '0812345678', jenis_kelamin: 'L', tgl_lahir: '1990-12-31', alamat: 'Bekasi', riwayat_alergi: 'madu' },
    { no_rm: '45', nama: 'Cici', no_wa: '' }
  ]);
  assert.deepEqual(res.data.counts, { ok: 2, skip: 0, error: 0 });
  const list = patients(gas);
  const budi = list.find(p => p.nama === 'Budi');
  assert.equal(budi.no_rm, '000123');
  assert.equal(budi.no_wa, '62812345678');
  assert.equal(budi.tgl_lahir, '1990-12-31');
  assert.equal(list.find(p => p.nama === 'Cici').no_rm, '000045');
  assert.equal(list.find(p => p.nama === 'Cici').no_wa, '');
});

test('RM yang sudah terdaftar dan RM ganda di file dilewati', () => {
  const gas = gasWithPatients([patientRow({ no_rm: '000007', nama: 'Lama' })]);
  const res = imp(gas, [
    { no_rm: '7', nama: 'Lama', no_wa: '0811111111' },
    { no_rm: '000008', nama: 'Dua', no_wa: '' },
    { no_rm: '8', nama: 'Dua Lagi', no_wa: '' }
  ]);
  assert.deepEqual(res.data.results.map(r => r.status), ['skip', 'ok', 'skip']);
  assert.match(res.data.results[0].message, /sudah terdaftar/);
  assert.match(res.data.results[2].message, /ganda di file/);
});

test('nama kosong dan WA tidak valid → error', () => {
  const gas = gasWithPatients([]);
  const res = imp(gas, [{ no_rm: '1', nama: ' ', no_wa: '' }, { no_rm: '2', nama: 'X', no_wa: '12' }], true);
  assert.deepEqual(res.data.results.map(r => r.status), ['error', 'error']);
  assert.equal(res.data.results[0].message, 'Nama kosong.');
  assert.equal(res.data.results[1].message, 'No WA tidak valid (harus 10–15 digit).');
});

test('anggota keluarga dengan WA sama tapi nama beda tetap masuk', () => {
  const gas = gasWithPatients([patientRow({ no_rm: '000001', nama: 'Bapak', no_wa: '62811111111' })]);
  const res = imp(gas, [{ nama: 'Anak', no_wa: '0811111111' }]);
  assert.equal(res.data.results[0].status, 'ok');
});

test('tanpa RM, nama + WA sama dengan pasien yang ada → dilewati', () => {
  const gas = gasWithPatients([patientRow({ no_rm: '000001', nama: 'Bapak Ali', no_wa: '62811111111' })]);
  const res = imp(gas, [{ nama: 'bapak  ali', no_wa: '0811111111' }]);
  assert.equal(res.data.results[0].status, 'skip');
});

test('baris tanpa RM diberi nomor setelah RM terbesar, meski urutannya di atas', () => {
  const gas = gasWithPatients([]);
  const res = imp(gas, [{ nama: 'Baru', no_wa: '' }, { no_rm: '000050', nama: 'Lama', no_wa: '' }]);
  assert.deepEqual(res.data.counts, { ok: 2, skip: 0, error: 0 });
  assert.equal(res.data.results[0].index, 0);
  assert.equal(res.data.results[0].no_rm, '000051');
  assert.equal(res.data.results[1].no_rm, '000050');
});

test('kelompok kedua melanjutkan nomor dari kelompok pertama', () => {
  const gas = gasWithPatients([]);
  imp(gas, [{ no_rm: '000010', nama: 'A', no_wa: '' }]);
  const res = imp(gas, [{ nama: 'B', no_wa: '' }]);
  assert.equal(res.data.results[0].no_rm, '000011');
});

test('import ulang file yang sama → semua dilewati', () => {
  const gas = gasWithPatients([]);
  const rows = [{ no_rm: '1', nama: 'A', no_wa: '' }, { nama: 'B', no_wa: '0812345678' }];
  imp(gas, rows);
  const res = imp(gas, rows);
  assert.deepEqual(res.data.counts, { ok: 0, skip: 2, error: 0 });
  assert.equal(gas.sheet('Pasien').length, 3);
});

test('kolom no_rm di sheet Pasien diformat teks', () => {
  const gas = gasWithPatients([]);
  imp(gas, [{ no_rm: '1', nama: 'A', no_wa: '' }]);
  assert.ok(gas.formats.some(f => f.sheet === 'Pasien' && f.col === 2 && f.format === '@'));
});

test('terapis tidak boleh import', () => {
  const gas = withUsers(g => [userRow(g)]);
  const token = login(gas, 'ani', '111111').data.token;
  const res = gas.post({ action: 'import_patients', token, rows: [{ nama: 'A' }] });
  assert.equal(res.code, 'FORBIDDEN');
});

test('rows wajib berupa daftar, maksimal 500 per kiriman', () => {
  const gas = gasWithPatients([]);
  assert.equal(imp(gas, null).error, 'Data import kosong.');
  const many = Array.from({ length: 501 }, (_, i) => ({ nama: 'P' + i }));
  assert.equal(imp(gas, many).error, 'Maksimal 500 baris per kiriman.');
});

test('pratinjau (dryRun) boleh sampai 5000 baris sekaligus', () => {
  const gas = gasWithPatients([]);
  const many = Array.from({ length: 1200 }, (_, i) => ({ nama: 'P' + i }));
  const res = imp(gas, many, true);
  assert.equal(res.ok, true, res.error);
  assert.equal(res.data.counts.ok, 1200);
  assert.equal(res.data.results[1199].no_rm, '001200');
  const tooMany = Array.from({ length: 5001 }, (_, i) => ({ nama: 'P' + i }));
  assert.equal(imp(gas, tooMany, true).error, 'Maksimal 5000 baris per file.');
});

// ---------------- Perbaikan review akhir ----------------
test('import tetap berhasil saat sheet Pasien hampir penuh (1000 baris)', () => {
  const existing = Array.from({ length: 995 }, (_, i) => patientRow({ no_rm: String(i + 1).padStart(6, '0'), nama: 'Lama ' + i }));
  const gas = gasWithPatients(existing);
  const rows = Array.from({ length: 200 }, (_, i) => ({ nama: 'Baru ' + i, no_wa: '' }));
  const res = imp(gas, rows);
  assert.equal(res.ok, true, res.error);
  assert.equal(res.data.counts.ok, 200);
  assert.equal(gas.sheet('Pasien').length, 1 + 995 + 200);
  // format teks diterapkan pada baris yang ditulis
  assert.ok(gas.formats.some(f => f.sheet === 'Pasien' && f.col === 2 && f.format === '@' && f.row <= 997 && f.row + f.numRows - 1 >= 1196));
});

test('daftar pasien lewat form tetap berhasil saat sheet penuh', () => {
  const existing = Array.from({ length: 999 }, (_, i) => patientRow({ no_rm: String(i + 1).padStart(6, '0'), nama: 'Lama ' + i }));
  const gas = gasWithPatients(existing);
  const r1 = gas.post({ action: 'create_patient', token: 't', data: { nama: 'A', no_wa: '0811' } });
  const r2 = gas.post({ action: 'create_patient', token: 't', data: { nama: 'B', no_wa: '0812' } });
  assert.equal(r1.ok, true, r1.error);
  assert.equal(r2.ok, true, r2.error);
  assert.equal(r2.data.no_rm, '001001');
});

test('No RM sama tapi nama berbeda → error, bukan dilewati diam-diam', () => {
  const gas = gasWithPatients([patientRow({ no_rm: '000012', nama: 'Pasien Baru Form' })]);
  const res = imp(gas, [{ no_rm: '12', nama: 'Pasien Lama Asli', no_wa: '' }, { no_rm: '000012', nama: 'pasien baru  form', no_wa: '' }]);
  assert.equal(res.data.results[0].status, 'error');
  assert.equal(res.data.results[0].message, 'No RM 000012 sudah dipakai pasien lain (Pasien Baru Form).');
  assert.equal(res.data.results[1].status, 'skip');
});

test('pasien NBC-… yang sama (nama + WA) di file ber-No RM dilewati', () => {
  const gas = gasWithPatients([patientRow({ no_rm: 'NBC-20261201-ABCD', nama: 'Siti', no_wa: '62811111111' })]);
  const res = imp(gas, [{ no_rm: '000500', nama: 'Siti', no_wa: '0811111111' }]);
  assert.equal(res.data.results[0].status, 'skip');
  assert.equal(res.data.results[0].message, 'Sudah terdaftar dengan No RM NBC-20261201-ABCD.');
});

test('No RM angka lebih dari 6 digit ditolak dan tidak menggeser urutan', () => {
  const gas = gasWithPatients([patientRow({ no_rm: '81234567890', nama: 'Salah Ketik' }), patientRow({ no_rm: '000010', nama: 'X' })]);
  const res = imp(gas, [{ no_rm: '81234567899', nama: 'A', no_wa: '' }, { nama: 'B', no_wa: '' }]);
  assert.equal(res.data.results[0].status, 'error');
  assert.equal(res.data.results[0].message, 'No RM angka maksimal 6 digit.');
  assert.equal(res.data.results[1].no_rm, '000011');
  const p = gas.post({ action: 'create_patient', token: 't', data: { nama: 'C', no_wa: '0811' } });
  assert.equal(p.data.no_rm, '000012');
});
