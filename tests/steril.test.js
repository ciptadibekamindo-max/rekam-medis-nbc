// Catatan sterilisasi per tindakan (sheet Sterilisasi, terpisah dari RM)
process.env.TZ = 'Asia/Jakarta';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { userRow, withUsers, login, rowObj } = require('./user-helpers');

const ISI = { alat: 'Alat disterilkan, jarum sekali pakai & dibuang', pakaian: 'Diganti bersih', tempat: 'Sudah dibersihkan' };
const rows = (gas, name) => (gas.sheet(name) || []).slice(1).map(r => rowObj(gas.sheet(name)[0], r));

// Kunjungan dengan 2 tindakan, masih di tahap Tindakan Terapi
function setup() {
  const gas = withUsers(g => [
    userRow(g),
    userRow(g, { id: 'u2', nama: 'Budi', username: 'budi', pin: '222222', pin_salt: 's2' }),
    userRow(g, { id: 'own', nama: 'Pemilik', username: 'own', pin: '333333', pin_salt: 's3', role: 'administrator' })
  ]);
  const own = login(gas, 'own', '333333').data.token;
  gas.post({ action: 'create_user', token: own, data: { nama: 'Depan', username: 'depan', pin: '444444', role: 'admin' } });
  const t = { ani: login(gas, 'ani', '111111').data.token, budi: login(gas, 'budi', '222222').data.token, own, depan: login(gas, 'depan', '444444').data.token };
  const p = gas.post({ action: 'create_patient', token: own, data: { nama: 'Siti', no_wa: '0811111111' } }).data;
  const v = gas.post({ action: 'create_visit', token: t.depan, patient_id: p.id }).data;
  const rec = gas.post({ action: 'create_record', token: t.ani, visit_id: v.id, data: { patient_id: p.id, no_rm: p.no_rm,
    nama_pasien: 'Siti', keluhan_utama: 'Pegal', terapis: 'Ani', layanan: 'Bekam Basah, Ruqyah', terapis_tindakan_1: 'Budi', terapis_tindakan_2: 'Ani' } }).data;
  const save = (token, tindakan, data = ISI, visit_id = v.id) => gas.post({ action: 'save_steril', token, visit_id, tindakan, data });
  const finish = () => gas.post({ action: 'move_visit', token: t.ani, id: v.id, from: 'terapi', to: 'selesai' });
  const list = (tanggal = '') => gas.get({ action: 'list_visits', token: t.ani, tanggal });
  return { gas, t, v, rec, save, finish, list };
}

test('pengingat muncul setelah Selesai, berkurang per tindakan, hilang bila lengkap', () => {
  const { t, save, finish, list } = setup();
  assert.deepEqual(list().sterilBelum, []);
  assert.equal(save(t.budi, 'Bekam Basah').ok, true); // boleh sebelum Selesai
  assert.equal(finish().ok, true); // tidak menahan Selesai
  const belum = list().sterilBelum;
  assert.deepEqual([belum.length, belum[0].steril.map(s => s.tindakan)], [1, ['Bekam Basah']]);
  assert.equal(save(t.depan, 'Ruqyah', { ...ISI, alat: 'Tidak memakai alat', pakaian: 'Tidak dipakai' }).ok, true); // Admin boleh
  assert.deepEqual(list().sterilBelum, []);
  assert.deepEqual(list().data[0].steril.map(s => s.petugas), ['Budi', 'Depan']);
});

test('sisa hari sebelumnya tetap diingatkan; kunjungan lama & Selesai yang dibatalkan tidak', () => {
  const { gas, t, v, finish, list } = setup();
  finish();
  const sheet = gas.sheet('Kunjungan'), col = h => sheet[0].indexOf(h);
  sheet[1][col('tanggal')] = '2026-12-01';
  assert.equal(list().data.length, 0);
  assert.equal(list().sterilBelum.length, 1);
  assert.equal(list('2026-12-01').data.length, 1);
  gas.post({ action: 'move_visit', token: t.ani, id: v.id, from: 'selesai', to: 'terapi' });
  assert.equal(list().sterilBelum.length, 0);
  sheet[1][col('status')] = 'selesai'; // data lama: wajib_steril kosong
  assert.equal(list().sterilBelum.length, 0);
});

test('isian wajib lengkap & tindakan harus ada di RM', () => {
  const { gas, t, save } = setup();
  assert.match(save(t.ani, 'Bekam Basah', { ...ISI, alat: '' }).error, /alat/);
  assert.match(save(t.ani, 'Bekam Basah', { ...ISI, pakaian: 'x' }).error, /pakaian/);
  assert.match(save(t.ani, 'Bekam Basah', { ...ISI, tempat: '' }).error, /Tempat/);
  assert.match(save(t.ani, 'Gurah').error, /tidak ada di rekam medis/);
  assert.match(save(t.ani, 'Bekam Basah', ISI, 'x').error, /tidak ditemukan/);
  assert.equal(save('salah', 'Bekam Basah').code, 'AUTH');
  assert.equal(gas.sheet('Sterilisasi') || undefined, undefined);
});

test('alat: satu pilihan per tindakan; nama lama dari halaman lama masih diterima', () => {
  const { t, save } = setup();
  const alat = a => save(t.ani, 'Bekam Basah', { ...ISI, alat: a });
  assert.match(alat('Jarum sekali pakai & dibuang, Tidak memakai alat').error, /alat/);
  for (const a of ['Disterilkan', 'Tidak memakai alat', 'Jarum sekali pakai & dibuang']) assert.equal(alat(a).data.alat, a);
});

test('perbaikan hanya oleh pengisi atau Administrator; pengisi & jam pertama tetap', () => {
  const { gas, t, save } = setup();
  const first = save(t.budi, 'Bekam Basah').data;
  const other = save(t.ani, 'Bekam Basah', { ...ISI, catatan: 'x' });
  assert.deepEqual([other.ok, other.code, other.data.petugas], [false, 'CONFLICT', 'Budi']);
  assert.equal(save(t.budi, 'Bekam Basah', { ...ISI, alat: 'Jarum sekali pakai & dibuang' }).ok, true);
  assert.equal(save(t.own, 'Bekam Basah', { ...ISI, catatan: 'dicek' }).ok, true);
  const all = rows(gas, 'Sterilisasi');
  assert.equal(all.length, 1);
  assert.deepEqual([all[0].petugas, all[0].jam, all[0].catatan, all[0].diubah_oleh, all[0].terapis], ['Budi', first.jam, 'dicek', 'Pemilik', 'Budi']);
});

test('RM tidak tersentuh; catatan tetap ada setelah antrean dan RM dihapus', () => {
  const { gas, t, v, rec, save } = setup();
  const before = JSON.stringify(gas.sheet('RekamMedis'));
  save(t.ani, 'Bekam Basah');
  assert.equal(JSON.stringify(gas.sheet('RekamMedis')), before);
  gas.post({ action: 'delete_visit', token: t.own, id: v.id });
  gas.post({ action: 'delete_record', token: t.own, id: rec.id });
  assert.equal(rows(gas, 'Sterilisasi').length, 1);
});

test('pilihan sterilisasi di app.js sama dengan Code.gs', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  for (const name of ['STERIL_ALAT', 'STERIL_PAKAIAN', 'STERIL_TEMPAT']) {
    const pick = f => read(f).match(new RegExp(`(?:var|const) ${name} = (.*);`))[1];
    assert.equal(pick('app.js'), pick('backend/Code.gs'));
  }
});
