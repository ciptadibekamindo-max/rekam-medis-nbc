// No RM manual, pencarian pasien, diagnosa dokter & prognosis
process.env.TZ = 'Asia/Jakarta';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadGas } = require('./gas-harness');

const addPatient = (gas, data) => gas.post({ action: 'create_patient', token: 't', data: { nama: 'Siti', no_wa: '0812345678', ...data } });
const RECORD = { patient_id: 'p1', no_rm: '000001', nama_pasien: 'Siti', no_wa: '0812345678', keluhan_utama: 'Pegal', terapis: 'Ani' };
const lastRow = (gas) => {
  const s = gas.sheet('RekamMedis');
  return Object.fromEntries(s[0].map((h, i) => [h, s[s.length - 1][i]]));
};

test('create_patient memakai No RM yang diketik, dilengkapi menjadi 6 digit', () => {
  const gas = loadGas({});
  assert.equal(addPatient(gas, { no_rm: ' 4522 ' }).data.no_rm, '004522');
  assert.equal(addPatient(gas, { no_rm: '' }).data.no_rm, '004523');
  assert.equal(addPatient(gas, {}).data.no_rm, '004524');
});

test('create_patient menolak No RM yang sudah dipakai, menyebut pemiliknya, tanpa menyimpan', () => {
  const gas = loadGas({});
  addPatient(gas, { nama: 'Budi', no_rm: '4522' });
  const res = addPatient(gas, { no_rm: '004522' });
  assert.equal(res.ok, false);
  assert.match(res.error, /004522.*Budi/);
  assert.equal(gas.sheet('Pasien').length, 2);
});

for (const rm of ['1234567', '12A', '-5', '000000', '4.5']) {
  test(`create_patient menolak No RM "${rm}"`, () => {
    const gas = loadGas({});
    const res = addPatient(gas, { no_rm: rm });
    assert.equal(res.ok, false);
    assert.match(res.error, /Nomor RM/);
  });
}

test('create_patient mode Supabase memeriksa No RM ganda', () => {
  const gas = loadGas({ props: { DB_MODE: 'supabase', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SECRET_KEY: 'k' } });
  gas.onFetch((url) => ({ code: 200, body: url.includes('no_rm=eq.004522') ? '[{"nama":"Budi"}]' : '[]' }));
  const res = addPatient(gas, { no_rm: '4522' });
  assert.equal(res.ok, false);
  assert.match(res.error, /Budi/);
  assert.ok(gas.fetchCalls.every(c => c.opts.method !== 'POST'));
});

test('list_patients: cari dengan nama, No RM, dan WA berbagai penulisan', () => {
  const gas = loadGas({});
  addPatient(gas, { nama: 'Siti Aminah', no_wa: '081234567890', no_rm: '4522' });
  addPatient(gas, { nama: 'Budi', no_wa: '085700001111', no_rm: '77' });
  const cari = (q) => gas.get({ action: 'list_patients', token: 't', q }).data.map(p => p.nama);
  for (const q of ['aminah', '4522', '004522', '0812', '62812', '+62 812-3456', '0812 3456']) {
    assert.deepEqual(cari(q), ['Siti Aminah'], q);
  }
  assert.deepEqual(cari('xyz'), []);
});

test('create_record menyimpan diagnosa dokter & prognosis; pilihan asing dikosongkan', () => {
  const gas = loadGas({});
  const post = (extra) => gas.post({ action: 'create_record', token: 't', data: { ...RECORD, ...extra } });
  assert.equal(post({ diagnosa_dokter: ' HNP L4-L5 ', prognosis: 'Cenderung Baik' }).ok, true);
  assert.equal(lastRow(gas).diagnosa_dokter, 'HNP L4-L5');
  assert.equal(lastRow(gas).prognosis, 'Cenderung Baik');
  assert.deepEqual(gas.sheet('RekamMedis')[0].slice(-4, -2), ['diagnosa_dokter', 'prognosis']);
  post({ prognosis: 'lain' });
  assert.equal(lastRow(gas).prognosis, '');
  assert.equal(lastRow(gas).diagnosa_dokter, '');
});

test('update_record dari aplikasi versi lama tidak menghapus diagnosa & prognosis', () => {
  const gas = loadGas({});
  const id = gas.post({ action: 'create_record', token: 't', data: { ...RECORD, diagnosa_dokter: 'HNP', prognosis: 'Baik' } }).data.id;
  const upd = (extra) => gas.post({ action: 'update_record', token: 't', id, data: { ...RECORD, ...extra } });
  upd({});
  assert.deepEqual([lastRow(gas).diagnosa_dokter, lastRow(gas).prognosis], ['HNP', 'Baik']);
  upd({ diagnosa_dokter: '', prognosis: '' });
  assert.deepEqual([lastRow(gas).diagnosa_dokter, lastRow(gas).prognosis], ['', '']);
});

// ---------------- app.js ----------------
const app = { console, document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
vm.createContext(app);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8'), app, { filename: 'app.js' });

test('patientMatches: nama, No RM, WA dengan 0 / 62 / tanda baca', () => {
  const p = { nama: 'Siti Aminah', no_rm: '004522', no_wa: 6281234567890 };
  for (const q of ['', 'SITI', '4522', '0812', '+62 812', '0812-3456']) assert.equal(app.patientMatches(p, q), true, q);
  for (const q of ['budi', '0857', '9999']) assert.equal(app.patientMatches(p, q), false, q);
});

test('buildWaMessage tidak memuat prognosis & diagnosa dokter', () => {
  const msg = app.buildWaMessage({ nama_pasien: 'Siti', no_rm: '1', diagnosa_dokter: 'HNP', prognosis: 'Cenderung Buruk' });
  assert.doesNotMatch(msg, /HNP|Buruk/);
});

test('visiblePatients: tanpa pencarian hanya 10 teratas; saat mencari semua yang cocok', () => {
  const all = Array.from({ length: 25 }, (_, i) => ({ nama: `Pasien ${i}`, no_rm: String(i).padStart(6, '0'), no_wa: '62811' }));
  assert.deepEqual(app.visiblePatients(all, '  ').map(p => p.nama), all.slice(0, 10).map(p => p.nama));
  assert.equal(app.visiblePatients(all, 'pasien').length, 25);
  assert.equal(app.visiblePatients(all, 'Pasien 24').length, 1);
  assert.equal(all.length, 25);
});
