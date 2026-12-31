// Kategori pasien (Perawatan/Pengobatan) & jadwal sesi: backend dan fungsi murni app.js
process.env.TZ = 'Asia/Jakarta';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadGas } = require('./gas-harness');

const RECORD = { no_rm: '000001', nama_pasien: 'Siti', no_wa: '0812345678', keluhan_utama: 'Pegal', terapis: 'Ani' };
const DATES = ['2026-12-28', '2026-12-31', '2027-01-04', '2027-01-07', '2027-01-11', '2027-01-14', '2027-01-18'];
const PROGRAM = { kategori_pasien: 'pengobatan', jumlah_sesi: '7', jadwal_sesi: DATES.join(',') };
const create = (gas, extra) => gas.post({ action: 'create_record', token: 't', data: { ...RECORD, ...extra } });
const rows = (gas) => {
  const [head, ...data] = gas.sheet('RekamMedis');
  return data.map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
};

test('create_record menyimpan kategori & jadwal di kolom baru sebelah kanan', () => {
  const gas = loadGas({ sheets: { RekamMedis: [['id', 'keluhan_utama'], ['lama', 'x']] } });
  const res = create(gas, PROGRAM);
  assert.equal(res.ok, true, res.error);
  const sheet = gas.sheet('RekamMedis');
  assert.deepEqual(sheet[0].slice(0, 2), ['id', 'keluhan_utama']);
  assert.deepEqual(sheet[0].slice(-7, -4), ['kategori_pasien', 'jumlah_sesi', 'jadwal_sesi']);
  const row = rows(gas)[1];
  assert.equal(row.kategori_pasien, 'pengobatan');
  assert.strictEqual(row.jumlah_sesi, 7);
  assert.equal(row.jadwal_sesi, DATES.join(','));
});

test('create_record menerima 3 sesi, jumlah paling sedikit', () => {
  const gas = loadGas({});
  const res = create(gas, { ...PROGRAM, jumlah_sesi: '3', jadwal_sesi: DATES.slice(0, 3).join(',') });
  assert.equal(res.ok, true, res.error);
  assert.strictEqual(rows(gas)[0].jumlah_sesi, 3);
});

const bad = [
  ['2 sesi', { ...PROGRAM, jumlah_sesi: 2, jadwal_sesi: DATES.slice(0, 2).join(',') }, /3.*21/],
  ['22 sesi', { ...PROGRAM, jumlah_sesi: 22 }, /3.*21/],
  ['jumlah tidak sama dengan jadwal', { ...PROGRAM, jumlah_sesi: 8 }, /jadwal/i],
  ['tanggal ganda', { ...PROGRAM, jadwal_sesi: [...DATES.slice(0, 6), DATES[0]].join(',') }, /jadwal/i],
  ['tanggal mustahil', { ...PROGRAM, jadwal_sesi: [...DATES.slice(0, 6), '2027-02-31'].join(',') }, /jadwal/i],
  ['kategori asing', { kategori_pasien: 'lain' }, /kategori/i]
];
for (const [nama, extra, re] of bad) {
  test(`create_record menolak ${nama} tanpa menyimpan`, () => {
    const gas = loadGas({});
    const res = create(gas, extra);
    assert.equal(res.ok, false);
    assert.match(res.error, re);
    assert.ok((gas.sheet('RekamMedis') || [[]]).length <= 1);
  });
}

test('Perawatan: jumlah sesi & jadwal dikosongkan', () => {
  const gas = loadGas({});
  assert.equal(create(gas, { ...PROGRAM, kategori_pasien: 'perawatan' }).ok, true);
  const row = rows(gas)[0];
  assert.deepEqual([row.kategori_pasien, row.jumlah_sesi, row.jadwal_sesi], ['perawatan', '', '']);
});

test('update_record tanpa field kategori (aplikasi versi lama) tidak menghapus jadwal', () => {
  const gas = loadGas({});
  const id = create(gas, PROGRAM).data.id;
  const upd = (extra) => gas.post({ action: 'update_record', token: 't', id, data: { ...RECORD, ...extra } });
  assert.equal(upd({ keluhan_utama: 'baru' }).ok, true);
  assert.equal(rows(gas)[0].jadwal_sesi, DATES.join(','));
  assert.equal(rows(gas)[0].keluhan_utama, 'baru');
  assert.equal(upd({ ...PROGRAM, jumlah_sesi: 5 }).ok, false);
  assert.equal(upd({ kategori_pasien: 'perawatan' }).ok, true);
  assert.equal(rows(gas)[0].jadwal_sesi, '');
});

// ---------------- Fungsi murni app.js ----------------
const app = { console, document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
vm.createContext(app);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8'), app, { filename: 'app.js' });
const plain = (v) => JSON.parse(JSON.stringify(v));

test('generateSessions: Senin & Kamis melewati pergantian tahun', () => {
  assert.deepEqual(plain(app.generateSessions('2026-12-28', 7, [1, 4])), DATES);
});
test('generateSessions: tanggal mulai bukan hari praktik → sesi 1 di hari praktik berikutnya', () => {
  assert.equal(app.generateSessions('2026-12-29', 7, [1, 4])[0], '2026-12-31');
});
test('generateSessions: 21 sesi setiap hari; tanpa hari/tanggal → kosong', () => {
  const all = app.generateSessions('2027-02-20', 21, [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(all.length, 21);
  assert.equal(all[20], '2027-03-12');
  assert.deepEqual(plain(app.generateSessions('2026-12-28', 7, [])), []);
  assert.deepEqual(plain(app.generateSessions('', 7, [1])), []);
  assert.deepEqual(plain(app.generateSessions('2026-12-28', 0, [1])), []);
});
test('resizeSessions mempertahankan tanggal yang sudah diubah', () => {
  const manual = ['2026-12-29', ...DATES.slice(1)];
  const lebih = plain(app.resizeSessions(manual, 9, [1, 4]));
  assert.deepEqual(lebih, [...manual, '2027-01-21', '2027-01-25']);
  assert.deepEqual(plain(app.resizeSessions(lebih, 7, [1, 4])), manual);
});
test('replaceSession mengurutkan ulang; ganda/kosong → null', () => {
  assert.deepEqual(plain(app.replaceSession(['2026-12-28', '2026-12-31', '2027-01-04'], 0, '2027-01-02')), ['2026-12-31', '2027-01-02', '2027-01-04']);
  assert.equal(app.replaceSession(['2026-12-28', '2026-12-31'], 0, '2026-12-31'), null);
  assert.equal(app.replaceSession(['2026-12-28', '2026-12-31'], 0, ''), null);
});
test('formatSessionDate menulis hari dan tanggal', () => {
  assert.equal(app.formatSessionDate('2026-12-28'), 'Senin, 28 Desember 2026');
});
test('findActiveProgram: program terbaru yang belum lewat', () => {
  const lama = { id: 1, kategori_pasien: 'pengobatan', tanggal_kunjungan: '2026-12-01', jadwal_sesi: DATES.join(',') };
  const baru = { id: 2, kategori_pasien: 'pengobatan', tanggal_kunjungan: '2026-12-28', jadwal_sesi: DATES.join(',') };
  const rawat = { id: 3, kategori_pasien: 'perawatan', tanggal_kunjungan: '2026-12-30', jadwal_sesi: '' };
  assert.equal(app.findActiveProgram([lama, rawat, baru], '2027-01-18').id, 2);
  assert.equal(app.findActiveProgram([lama, rawat, baru], '2027-01-19'), null);
  assert.equal(app.findActiveProgram([rawat], '2026-12-30'), null);
});
test('buildWaMessage memuat kategori & jadwal; RM lama tidak berubah', () => {
  const rec = { nama_pasien: 'Siti', no_rm: '000001', tanggal_kunjungan: '2026-12-28', layanan: 'Gurah' };
  const msg = app.buildWaMessage({ ...rec, ...PROGRAM });
  assert.match(msg, /Kategori: Pengobatan \(7 sesi\)/);
  assert.match(msg, /1\. Senin, 28 Desember 2026/);
  assert.match(msg, /7\. Senin, 18 Januari 2027/);
  assert.doesNotMatch(app.buildWaMessage(rec), /Kategori|sesi/);
});
