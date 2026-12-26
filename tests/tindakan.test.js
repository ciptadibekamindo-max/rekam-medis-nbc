// Terapis konsultasi + maksimal 2 tindakan dengan terapis masing-masing
process.env.TZ = 'Asia/Jakarta';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadGas } = require('./gas-harness');
const { userRow, withUsers, login, rowObj } = require('./user-helpers');

const REC = { patient_id: 'p1', no_rm: '000001', nama_pasien: 'Siti', no_wa: '0811111111', keluhan_utama: 'Pegal', terapis: 'Ani' };
const T = (layanan, t1 = '', t2 = '') => ({ ...REC, layanan, terapis_tindakan_1: t1, terapis_tindakan_2: t2 });
const rows = (gas, name) => gas.sheet(name).slice(1).map(r => rowObj(gas.sheet(name)[0], r));
const create = (gas, data, extra = {}) => gas.post({ action: 'create_record', token: 't', data, ...extra });
const update = (gas, id, data, extra = {}) => gas.post({ action: 'update_record', token: 't', id, data, ...extra });

test('simpan 2 tindakan oleh terapis berbeda; kolom baru di ujung kanan', () => {
  const gas = loadGas();
  assert.equal(create(gas, T('Akupunktur, Bekam Basah', 'Ani', 'Budi')).ok, true);
  const r = rows(gas, 'RekamMedis')[0];
  assert.deepEqual([r.terapis, r.layanan, r.terapis_tindakan_1, r.terapis_tindakan_2], ['Ani', 'Akupunktur, Bekam Basah', 'Ani', 'Budi']);
  assert.deepEqual(gas.sheet('RekamMedis')[0].slice(-2), ['terapis_tindakan_1', 'terapis_tindakan_2']);
  assert.equal(create(gas, T('Gurah, Ruqyah', 'Ani', 'Ani')).ok, true); // terapis sama boleh
  assert.equal(create(gas, T('')).ok, true); // boleh diisi nanti
});

test('ditolak: 3 tindakan, jenis sama, terapis kosong', () => {
  const gas = loadGas();
  assert.match(create(gas, T('Gurah, Ruqyah, Akupunktur', 'A', 'B')).error, /Maksimal 2/);
  assert.match(create(gas, T('Gurah, Gurah', 'A', 'B')).error, /sama/);
  assert.match(create(gas, T('Gurah, Ruqyah', 'A')).error, /terapis untuk Ruqyah/);
  assert.match(create(gas, { ...REC, layanan: 'Gurah, Ruqyah, Akupunktur' }).error, /Maksimal 2/); // aplikasi lama
  assert.equal(create(gas, { ...REC, layanan: 'Gurah' }).ok, true);
  assert.equal(rows(gas, 'RekamMedis').length, 1);
});

test('terapis tanpa tindakan tidak ikut tersimpan', () => {
  const gas = loadGas();
  create(gas, T('Gurah', 'Ani', 'Budi'));
  assert.equal(rows(gas, 'RekamMedis')[0].terapis_tindakan_2, '');
});

test('RM lama >2 layanan boleh diedit selama tindakannya tidak diubah', () => {
  const gas = loadGas({ sheets: { RekamMedis: [
    ['id', 'nama_pasien', 'keluhan_utama', 'layanan'],
    ['r1', 'Siti', 'Pegal', 'Gurah, Ruqyah, Full Body Massage']
  ] } });
  assert.equal(update(gas, 'r1', { ...T('Gurah, Ruqyah, Full Body Massage'), keluhan_utama: 'baru' }).ok, true);
  assert.deepEqual([rows(gas, 'RekamMedis')[0].keluhan_utama, rows(gas, 'RekamMedis')[0].layanan], ['baru', 'Gurah, Ruqyah, Full Body Massage']);
  assert.match(update(gas, 'r1', T('Gurah, Ruqyah, Akupunktur')).error, /Maksimal 2/);
  assert.match(update(gas, 'r1', T('Gurah')).error, /terapis untuk Gurah/);
  assert.equal(update(gas, 'r1', T('Gurah', 'Ani')).ok, true);
});

test('aplikasi lama: layanan sama → terapis tindakan tetap; layanan berubah → dikosongkan', () => {
  const gas = loadGas();
  const id = create(gas, T('Gurah, Ruqyah', 'Ani', 'Budi')).data.id;
  update(gas, id, { ...REC, layanan: 'Gurah, Ruqyah' });
  assert.equal(rows(gas, 'RekamMedis')[0].terapis_tindakan_2, 'Budi');
  update(gas, id, { ...REC, layanan: 'Ruqyah' });
  assert.deepEqual([rows(gas, 'RekamMedis')[0].terapis_tindakan_1, rows(gas, 'RekamMedis')[0].terapis_tindakan_2], ['', '']);
});

test('konsultasi oleh Ani, tindakan oleh Budi; antrean menampilkan keduanya; Admin tidak bisa mengubah', () => {
  const gas = withUsers(g => [userRow(g), userRow(g, { id: 'u2', nama: 'Budi', username: 'budi', pin: '222222', pin_salt: 's2' })]);
  const ani = login(gas, 'ani', '111111').data.token, budi = login(gas, 'budi', '222222').data.token;
  const p = gas.post({ action: 'create_patient', token: ani, data: { nama: 'Siti', no_wa: '0811111111' } }).data;
  const v = gas.post({ action: 'create_visit', token: ani, patient_id: p.id }).data;
  const id = create(gas, { ...T(''), patient_id: p.id }, { token: ani, visit_id: v.id }).data.id;
  const list = () => gas.get({ action: 'list_visits', token: ani }).data[0];
  assert.deepEqual([list().status, list().terapis, list().tindakan], ['konsultasi', 'Ani', []]);
  assert.equal(update(gas, id, T('Bekam Basah', 'Budi'), { token: budi, visit_id: v.id }).ok, true);
  assert.deepEqual([list().status, list().terapis, list().tindakan], ['terapi', 'Ani', [{ jenis: 'Bekam Basah', terapis: 'Budi' }]]);
  assert.equal(gas.post({ action: 'move_visit', token: ani, id: v.id, from: 'terapi', to: 'selesai' }).ok, true);

  gas.post({ action: 'login', username: 'x', pin: '1' });
  gas.sheet('Pengguna')[1][gas.sheet('Pengguna')[0].indexOf('role')] = 'admin';
  gas.sheet('Pengguna')[0][11] = 'hak_akses'; gas.sheet('Pengguna')[1][11] = 'v1:rm_awal';
  assert.equal(update(gas, id, T('Gurah, Ruqyah, Akupunktur', 'X', 'Y'), { token: ani }).ok, true);
  const r = rows(gas, 'RekamMedis')[0];
  assert.deepEqual([r.layanan, r.terapis_tindakan_1], ['Bekam Basah', 'Budi']);
});

// ---------------- app.js ----------------
const app = { console, document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
vm.createContext(app);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8') + '\n;globalThis.__x = { state };', app);
const plain = (x) => JSON.parse(JSON.stringify(x));
const row = (jenis, terapis) => ({ jenis, terapis });

test('collectTindakan: rapikan baris, tolak yang tidak lengkap, biarkan data lama', () => {
  const c = (rowsIn, old = '') => plain(app.collectTindakan(rowsIn, old));
  assert.deepEqual(c([row('Gurah', 'Ani'), row('Ruqyah', 'Budi')]), { layanan: 'Gurah, Ruqyah', terapis_tindakan_1: 'Ani', terapis_tindakan_2: 'Budi' });
  assert.deepEqual(c([row('', ''), row('Ruqyah', 'Budi')]), { layanan: 'Ruqyah', terapis_tindakan_1: 'Budi', terapis_tindakan_2: '' });
  assert.deepEqual(c([row('', ''), row('', '')]), { layanan: '', terapis_tindakan_1: '', terapis_tindakan_2: '' });
  assert.match(c([row('Gurah', '')]).error, /terapis untuk Gurah/);
  assert.match(c([row('', 'Ani')]).error, /jenis tindakan/);
  assert.match(c([row('Gurah', 'A'), row('Gurah', 'B')]).error, /sama/);
  assert.equal(c([row('', ''), row('', '')], 'A, B, C').layanan, 'A, B, C');
  assert.equal(c([row('Gurah', ''), row('', '')], 'Gurah').layanan, 'Gurah');
  assert.match(c([row('Ruqyah', ''), row('', '')], 'Gurah').error, /terapis/);
});

test('Riwayat/antrean menampilkan terapis per tindakan; WA hanya jenis', () => {
  const rec = { ...T('Gurah, Bekam Basah', 'Ani', 'Budi'), tanggal_kunjungan: '2026-12-25' };
  assert.equal(app.tindakanText(rec), 'Gurah (Ani), Bekam Basah (Budi)');
  assert.equal(app.tindakanText({ layanan: 'A, B, C' }), 'A, B, C');
  const wa = app.buildWaMessage(rec);
  assert.match(wa, /Layanan: Gurah, Bekam Basah/);
  assert.ok(!wa.includes('Budi'));
  app.__x.state.user = { role: 'terapis', hak: [] };
  const html = app.renderVisitCard({ id: 'v', status: 'terapi', nama_pasien: 'Siti', terapis: 'Ani', tindakan: [row('Gurah', '<b>Budi')] });
  assert.match(html, /Konsultasi: Ani/);
  assert.match(html, /Gurah: &lt;b&gt;Budi/);
});
