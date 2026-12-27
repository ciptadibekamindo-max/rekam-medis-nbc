const test = require('node:test');
const assert = require('node:assert/strict');
const { USER_HEADERS, userRow, withUsers, login, rowObj } = require('./user-helpers');

// Satu admin (adm / 222222) dan satu terapis (ani / 111111)
function setup() {
  const gas = withUsers(g => [
    userRow(g, { id: 'u-adm', nama: 'Bu Admin', username: 'adm', pin: '222222', pin_salt: 'salt-adm', role: 'admin', jenis: 'tetap', tampil_terapis: false }),
    userRow(g)
  ], { APP_API_TOKEN: '' });
  const admin = login(gas, 'adm', '222222').data.token;
  const terapis = login(gas, 'ani', '111111').data.token;
  return { gas, admin, terapis };
}

const newUser = (over = {}) => ({
  nama: 'Budi Freelance', username: 'budi', pin: '333333', role: 'terapis',
  jenis: 'freelance', no_wa: '0812999', tampil_terapis: true, ...over
});

test('terapis tidak boleh mengelola pengguna atau menghapus RM', () => {
  const { gas, terapis } = setup();
  assert.equal(gas.post({ action: 'create_user', token: terapis, data: newUser() }).code, 'FORBIDDEN');
  assert.equal(gas.get({ action: 'list_users', token: terapis }).code, 'FORBIDDEN');
  assert.equal(gas.post({ action: 'update_user', token: terapis, id: 'u-ter', data: { nama: 'X' } }).code, 'FORBIDDEN');
  assert.equal(gas.post({ action: 'reset_pin', token: terapis, id: 'u-ter', pin: '444444' }).code, 'FORBIDDEN');
  assert.equal(gas.post({ action: 'delete_record', token: terapis, id: 'rec-1' }).code, 'FORBIDDEN');
});

test('terapis tetap boleh input RM dan daftar pasien', () => {
  const { gas, terapis } = setup();
  const p = gas.post({ action: 'create_patient', token: terapis, data: { nama: 'Siti', no_wa: '0811' } });
  assert.equal(p.ok, true, p.error);
  const r = gas.post({ action: 'create_record', token: terapis, data: { nama_pasien: 'Siti', keluhan_utama: 'Pusing', terapis: 'Ani' } });
  assert.equal(r.ok, true, r.error);
});

test('admin menambah pengguna lalu pengguna itu bisa masuk', () => {
  const { gas, admin } = setup();
  const res = gas.post({ action: 'create_user', token: admin, data: newUser() });
  assert.equal(res.ok, true, res.error);
  assert.equal(res.data.username, 'budi');
  assert.equal(res.data.no_wa, '62812999');
  assert.equal('pin_hash' in res.data, false);
  assert.equal(login(gas, 'budi', '333333').ok, true);
});

test('validasi username dan PIN saat menambah pengguna', () => {
  const { gas, admin } = setup();
  const post = (data) => gas.post({ action: 'create_user', token: admin, data: newUser(data) });
  assert.equal(post({ username: 'ANI' }).error, 'Nama pengguna sudah dipakai.');
  assert.equal(post({ username: 'ab' }).error, 'Nama pengguna 3–30 karakter, diawali huruf: huruf kecil, angka, titik, atau garis bawah.');
  assert.equal(post({ username: 'budi santoso' }).error, 'Nama pengguna 3–30 karakter, diawali huruf: huruf kecil, angka, titik, atau garis bawah.');
  assert.equal(post({ pin: '12345' }).error, 'PIN harus 6 digit angka.');
  assert.equal(post({ pin: '12a456' }).error, 'PIN harus 6 digit angka.');
  assert.equal(post({ nama: '  ' }).error, 'Nama wajib diisi.');
});

test('list_users tanpa data PIN, list_terapis hanya yang aktif dan tampil', () => {
  const { gas, admin, terapis } = setup();
  gas.post({ action: 'create_user', token: admin, data: newUser({ username: 'off', nama: 'Nonaktif' }) });
  const off = gas.get({ action: 'list_users', token: admin }).data.find(u => u.username === 'off');
  gas.post({ action: 'update_user', token: admin, id: off.id, data: { aktif: false } });

  const users = gas.get({ action: 'list_users', token: admin });
  assert.equal(users.ok, true);
  assert.equal(users.data.length, 3);
  users.data.forEach(u => { assert.equal('pin_hash' in u, false); assert.equal('pin_salt' in u, false); });

  const ter = gas.get({ action: 'list_terapis', token: terapis });
  assert.equal(ter.ok, true, ter.error);
  assert.deepEqual(ter.data.map(t => t.nama), ['Ani Terapis']);
  assert.deepEqual(Object.keys(ter.data[0]).sort(), ['id', 'jenis', 'nama']);
});

test('menonaktifkan pengguna memutus sesinya', () => {
  const { gas, admin, terapis } = setup();
  const res = gas.post({ action: 'update_user', token: admin, id: 'u-ter', data: { aktif: false } });
  assert.equal(res.ok, true, res.error);
  assert.equal(gas.get({ action: 'dashboard', token: terapis }).code, 'AUTH');
  assert.equal(login(gas, 'ani', '111111').error, 'Akun nonaktif. Hubungi admin.');
});

test('update_user mengubah data tanpa menyentuh PIN', () => {
  const { gas, admin } = setup();
  const res = gas.post({ action: 'update_user', token: admin, id: 'u-ter', data: { nama: 'Ani S.', jenis: 'tetap', tampil_terapis: false, username: 'anis' } });
  assert.equal(res.ok, true, res.error);
  const sheet = gas.sheet('Pengguna');
  const u = rowObj(sheet[0], sheet.find(r => r[0] === 'u-ter'));
  assert.equal(u.nama, 'Ani S.');
  assert.equal(u.username, 'anis');
  assert.equal(u.tampil_terapis, false);
  assert.equal(login(gas, 'anis', '111111').ok, true);
});

test('update_user menolak username yang sudah dipakai pengguna lain', () => {
  const { gas, admin } = setup();
  const res = gas.post({ action: 'update_user', token: admin, id: 'u-ter', data: { username: 'ADM' } });
  assert.equal(res.error, 'Nama pengguna sudah dipakai.');
});

test('reset PIN memutus sesi lama dan PIN baru bisa dipakai', () => {
  const { gas, admin, terapis } = setup();
  assert.equal(gas.post({ action: 'reset_pin', token: admin, id: 'u-ter', pin: '12' }).error, 'PIN harus 6 digit angka.');
  const res = gas.post({ action: 'reset_pin', token: admin, id: 'u-ter', pin: '555555' });
  assert.equal(res.ok, true, res.error);
  assert.equal(gas.get({ action: 'dashboard', token: terapis }).code, 'AUTH');
  assert.equal(login(gas, 'ani', '111111').ok, false);
  assert.equal(login(gas, 'ani', '555555').ok, true);
});

test('admin aktif terakhir tidak bisa dinonaktifkan atau diturunkan', () => {
  const { gas, admin } = setup();
  const off = gas.post({ action: 'update_user', token: admin, id: 'u-adm', data: { aktif: false } });
  assert.equal(off.ok, false);
  assert.equal(off.error, 'Harus ada minimal satu Administrator aktif.');
  const demote = gas.post({ action: 'update_user', token: admin, id: 'u-adm', data: { role: 'terapis' } });
  assert.equal(demote.error, 'Harus ada minimal satu Administrator aktif.');
  // Setelah ada admin kedua, boleh
  gas.post({ action: 'create_user', token: admin, data: newUser({ username: 'adm2', role: 'administrator' }) });
  assert.equal(gas.post({ action: 'update_user', token: admin, id: 'u-adm', data: { role: 'terapis' } }).ok, true);
});

test('pengguna tidak ditemukan → error', () => {
  const { gas, admin } = setup();
  assert.equal(gas.post({ action: 'update_user', token: admin, id: 'nope', data: { nama: 'X' } }).error, 'Pengguna tidak ditemukan.');
  assert.equal(gas.post({ action: 'reset_pin', token: admin, id: 'nope', pin: '123456' }).error, 'Pengguna tidak ditemukan.');
});

test('nilai boolean teks dari Sheets terbaca benar di list_terapis', () => {
  const gas = withUsers(g => [
    userRow(g, { id: 'a', username: 'a1', tampil_terapis: 'TRUE', aktif: 'TRUE' }),
    userRow(g, { id: 'b', username: 'b1', nama: 'B', tampil_terapis: 'FALSE', aktif: 'TRUE' })
  ]);
  const ter = gas.get({ action: 'list_terapis', token: 't' });
  assert.deepEqual(ter.data.map(t => t.id), ['a']);
});

test('admin boleh menghapus RM', () => {
  const { gas, admin } = setup();
  assert.equal(gas.post({ action: 'delete_record', token: admin, id: 'rec-x' }).ok, true);
});

void USER_HEADERS;

// ---------------- Perbaikan review akhir ----------------
test('token lama tidak boleh mengelola pengguna, tapi tetap boleh hapus RM', () => {
  const gas = withUsers(g => [userRow(g)]);
  const c = gas.post({ action: 'create_user', token: 't', data: newUser({ role: 'admin' }) });
  assert.equal(c.code, 'FORBIDDEN');
  assert.equal(c.error, 'Token lama tidak boleh mengelola pengguna. Masuk dengan akun Administrator.');
  assert.equal(gas.get({ action: 'list_users', token: 't' }).code, 'FORBIDDEN');
  assert.equal(gas.post({ action: 'update_user', token: 't', id: 'u-ter', data: { role: 'admin' } }).code, 'FORBIDDEN');
  assert.equal(gas.post({ action: 'reset_pin', token: 't', id: 'u-ter', pin: '123456' }).code, 'FORBIDDEN');
  assert.equal(gas.post({ action: 'delete_record', token: 't', id: 'rec-x' }).ok, true);
});

test('nama pengguna harus diawali huruf (Sheets tidak mengubahnya jadi angka)', () => {
  const { gas, admin } = setup();
  const msg = 'Nama pengguna 3–30 karakter, diawali huruf: huruf kecil, angka, titik, atau garis bawah.';
  assert.equal(gas.post({ action: 'create_user', token: admin, data: newUser({ username: '007' }) }).error, msg);
  assert.equal(gas.post({ action: 'create_user', token: admin, data: newUser({ username: '1e5' }) }).error, msg);
  assert.equal(gas.post({ action: 'create_user', token: admin, data: newUser({ username: 'budi.2' }) }).ok, true);
});

test('kolom username di sheet Pengguna diformat teks', () => {
  const { gas, admin } = setup();
  gas.post({ action: 'create_user', token: admin, data: newUser() });
  assert.ok(gas.formats.some(f => f.sheet === 'Pengguna' && f.col === USER_HEADERS.indexOf('username') + 1 && f.format === '@'));
});

test('nomor ID: tersimpan sebagai teks, unik, opsional, kosong untuk Administrator', () => {
  const { gas, admin } = setup();
  const create = d => gas.post({ action: 'create_user', token: admin, data: newUser(d) });
  const update = (id, data) => gas.post({ action: 'update_user', token: admin, id, data });
  const res = create({ no_id: ' 007 ' });
  assert.equal(res.data.no_id, '007');
  const sheet = gas.sheet('Pengguna');
  assert.deepEqual(Array.from(sheet[0].slice(-2)), ['no_id', 'freelance_sejak']);
  assert.equal(sheet.at(-1)[sheet[0].indexOf('no_id')], '007');

  assert.equal(update('u-ter', { no_id: '007' }).error, 'Nomor ID 007 sudah dipakai Budi Freelance.');
  assert.match(update('u-ter', { no_id: '<b>' }).error, /Nomor ID maksimal 20/);
  assert.match(update('u-ter', { no_id: '1'.repeat(21) }).error, /Nomor ID maksimal 20/);
  assert.equal(update('u-ter', { no_id: 'NBC-01' }).data.no_id, 'NBC-01');
  assert.match(create({ username: 'cici', no_id: 'nbc-01' }).error, /sudah dipakai/);
  // Tidak dikirim = tetap; menyimpan nomornya sendiri boleh; kosong boleh lebih dari satu
  assert.equal(update('u-ter', { nama: 'Ani S.' }).data.no_id, 'NBC-01');
  assert.equal(update('u-ter', { no_id: 'NBC-01' }).ok, true);
  assert.equal(create({ username: 'dedi' }).data.no_id, '');
  assert.equal(create({ username: 'eko', no_id: '' }).ok, true);

  assert.equal(update('u-adm', { no_id: '99' }).data.no_id, '');
  assert.equal(create({ username: 'own2', role: 'administrator', no_id: '99' }).data.no_id, '');
  assert.equal(update('u-ter', { role: 'administrator' }).data.no_id, '');
});

test('nomor ID yang terbaca sebagai angka dari Sheets tetap dikenali ganda', () => {
  const { gas, admin } = setup();
  const post = (id, no_id) => gas.post({ action: 'update_user', token: admin, id, data: { no_id } });
  post('u-ter', '12');
  gas.sheet('Pengguna')[2][gas.sheet('Pengguna')[0].indexOf('no_id')] = 12;
  assert.match(gas.post({ action: 'create_user', token: admin, data: newUser({ no_id: '12' }) }).error, /sudah dipakai/);
});

test('daftar terapis urut nomor ID di formulir, booking, dan jadwal kerja; tanpa nomor di akhir', () => {
  const gas = withUsers(g => [userRow(g, { id: 'own', nama: 'Pemilik', username: 'own', role: 'administrator', tampil_terapis: false })]);
  const token = login(gas, 'own', '111111').data.token;
  [['Zaki', ''], ['Citra', 'T10'], ['Umar', 't2'], ['Bilal', ''], ['Dewi', 'T1']].forEach(([nama, no_id], i) => {
    const r = gas.post({ action: 'create_user', token, data: { nama, no_id, username: `user${i}`, pin: '444444', role: 'terapis' } });
    assert.equal(r.ok, true, r.error);
  });
  const urut = ['Dewi', 'Umar', 'Citra', 'Bilal', 'Zaki'];
  assert.deepEqual(gas.get({ action: 'list_terapis', token }).data.map(t => t.nama), urut);
  assert.deepEqual(gas.get({ action: 'list_bookings', token }).data.terapis, urut);
  assert.deepEqual(gas.get({ action: 'list_jadwal_kerja', token }).data.staf.map(s => s.nama), urut);
});
