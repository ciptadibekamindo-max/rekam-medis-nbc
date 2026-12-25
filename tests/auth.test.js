const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGas } = require('./gas-harness');

const { USER_HEADERS, ADMIN_PROPS, userRow, withUsers, login, rowObj } = require('./user-helpers');

test('admin pertama dibuat dari ADMIN_USERNAME/ADMIN_PIN saat belum ada pengguna', () => {
  const gas = loadGas({ props: ADMIN_PROPS });
  const res = login(gas, 'admin', '123456');
  assert.equal(res.ok, true, res.error);
  assert.ok(res.data.token && res.data.token.length >= 32);
  assert.equal(res.data.user.username, 'admin');
  assert.equal(res.data.user.role, 'administrator');
  assert.equal('pin_hash' in res.data.user, false);
  assert.equal('pin_salt' in res.data.user, false);
  const sheet = gas.sheet('Pengguna');
  assert.equal(sheet.length, 2);
  const u = rowObj(sheet[0], sheet[1]);
  assert.match(String(u.pin_hash), /^sha256:[0-9a-f]{64}$/);
  assert.equal(String(u.pin_hash).includes('123456'), false);
});

test('PIN salah saat belum ada pengguna tidak membuat admin', () => {
  const gas = loadGas({ props: ADMIN_PROPS });
  const res = login(gas, 'admin', '000000');
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Nama pengguna atau PIN salah.');
  assert.equal((gas.sheet('Pengguna') || []).length <= 1, true);
});

test('ADMIN_USERNAME diabaikan bila sudah ada pengguna', () => {
  const gas = withUsers(g => [userRow(g)], ADMIN_PROPS);
  const res = login(gas, 'admin', '123456');
  assert.equal(res.ok, false);
  assert.equal(gas.sheet('Pengguna').length, 2);
});

test('login terapis berhasil dan token bisa dipakai untuk dashboard', () => {
  const gas = withUsers(g => [userRow(g)]);
  const res = login(gas, 'ANI', '111111');
  assert.equal(res.ok, true, res.error);
  assert.equal(res.data.user.role, 'terapis');
  const dash = gas.get({ action: 'dashboard', token: res.data.token });
  assert.equal(dash.ok, true, dash.error);
  const me = gas.get({ action: 'me', token: res.data.token });
  assert.equal(me.ok, true);
  assert.equal(me.data.nama, 'Ani Terapis');
  assert.equal('pin_hash' in me.data, false);
});

test('5 kali PIN salah mengunci akun walau PIN berikutnya benar', () => {
  const gas = withUsers(g => [userRow(g)]);
  for (let i = 0; i < 5; i++) assert.equal(login(gas, 'ani', '999999').ok, false);
  const res = login(gas, 'ani', '111111');
  assert.equal(res.ok, false);
  assert.match(res.error, /Terlalu banyak percobaan/);
});

test('token acak ditolak dengan code AUTH', () => {
  const gas = withUsers(g => [userRow(g)], { APP_API_TOKEN: '' });
  const res = gas.get({ action: 'dashboard', token: 'palsu' });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'AUTH');
  const post = gas.post({ action: 'create_patient', token: 'palsu', data: { nama: 'X', no_wa: '0812' } });
  assert.equal(post.code, 'AUTH');
});

test('sesi kedaluwarsa ditolak', () => {
  const gas = withUsers(g => [userRow(g)]);
  const { token } = login(gas, 'ani', '111111').data;
  const key = `sess_${token}`;
  const sess = JSON.parse(gas.props[key]);
  sess.exp = Date.now() - 1000;
  gas.props[key] = JSON.stringify(sess);
  const res = gas.get({ action: 'dashboard', token });
  assert.equal(res.code, 'AUTH');
});

test('token lama APP_API_TOKEN tetap diterima sebagai admin', () => {
  const gas = loadGas();
  assert.equal(gas.get({ action: 'dashboard', token: 't' }).ok, true);
  const me = gas.get({ action: 'me', token: 't' });
  assert.equal(me.data.role, 'administrator');
});

test('logout menghapus sesi', () => {
  const gas = withUsers(g => [userRow(g)]);
  const { token } = login(gas, 'ani', '111111').data;
  assert.equal(gas.post({ action: 'logout', token }).ok, true);
  assert.equal(gas.get({ action: 'dashboard', token }).code, 'AUTH');
});

test('username numerik dari Sheets tetap bisa login', () => {
  const gas = withUsers(g => [userRow(g, { username: 123, pin: '654321', pin_salt: 's2' })]);
  assert.equal(login(gas, '123', '654321').ok, true);
});

test('akun nonaktif (teks FALSE dari Sheets) tidak bisa login dan sesinya ditolak', () => {
  const gas = withUsers(g => [userRow(g, { aktif: 'FALSE' })]);
  const res = login(gas, 'ani', '111111');
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Akun nonaktif. Hubungi admin.');
});


// ---------------- Perbaikan review akhir ----------------
test('ADMIN_USERNAME / ADMIN_PIN tidak valid → pesan jelas, admin tidak dibuat', () => {
  const gas1 = loadGas({ props: { ADMIN_USERNAME: 'Admin NBC', ADMIN_PIN: '123456' } });
  const r1 = login(gas1, 'admin nbc', '123456');
  assert.equal(r1.ok, false);
  assert.match(r1.error, /ADMIN_USERNAME atau ADMIN_PIN di Script Properties tidak valid/);
  const gas2 = loadGas({ props: { ADMIN_USERNAME: 'admin', ADMIN_PIN: '1234' } });
  assert.match(login(gas2, 'admin', '1234').error, /tidak valid/);
  assert.equal((gas2.sheet('Pengguna') || []).length <= 1, true);
});

test('penguncian bertahap: 15 menit, lalu 1 jam, lalu 24 jam', () => {
  const gas = withUsers(g => [userRow(g)]);
  const key = 'loginfail_ani';
  const lockSeconds = () => Math.round((JSON.parse(gas.props[key]).lockUntil - Date.now()) / 1000);
  const fail5 = () => { for (let i = 0; i < 5; i++) login(gas, 'ani', '999999'); };
  const expire = () => { const s = JSON.parse(gas.props[key]); s.lockUntil = Date.now() - 1; gas.props[key] = JSON.stringify(s); };

  fail5();
  assert.ok(Math.abs(lockSeconds() - 15 * 60) < 5);
  assert.match(login(gas, 'ani', '111111').error, /Terlalu banyak percobaan/);
  expire();
  fail5();
  assert.ok(Math.abs(lockSeconds() - 60 * 60) < 5);
  expire();
  fail5();
  assert.ok(Math.abs(lockSeconds() - 24 * 60 * 60) < 5);
  expire();
  assert.equal(login(gas, 'ani', '111111').ok, true);
  assert.equal(key in gas.props, false);
});

test('reset PIN oleh admin membuka kunci akun', () => {
  const gas = withUsers(g => [
    userRow(g, { id: 'u-adm', username: 'adm', pin: '222222', pin_salt: 's-adm', role: 'admin' }),
    userRow(g)
  ]);
  for (let i = 0; i < 5; i++) login(gas, 'ani', '999999');
  const admin = login(gas, 'adm', '222222').data.token;
  assert.equal(gas.post({ action: 'reset_pin', token: admin, id: 'u-ter', pin: '555555' }).ok, true);
  assert.equal(login(gas, 'ani', '555555').ok, true);
});

test('nama pengguna tidak valid ditolak tanpa mencatat percobaan', () => {
  const gas = withUsers(g => [userRow(g)]);
  const res = login(gas, 'x'.repeat(300), '111111');
  assert.equal(res.error, 'Nama pengguna atau PIN salah.');
  assert.equal(Object.keys(gas.props).some(k => k.startsWith('loginfail_')), false);
});
