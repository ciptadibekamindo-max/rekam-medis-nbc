// Level akun (Administrator/Admin/Terapis) & hak akses per akun
process.env.TZ = 'Asia/Jakarta';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { userRow, withUsers, login, rowObj } = require('./user-helpers');

const PATIENT = { nama: 'Siti', no_wa: '0811111111' };
const REC = {
  patient_id: 'p1', no_rm: '000001', nama_pasien: 'Siti', no_wa: '0811111111', keluhan_utama: 'Pegal', terapis: 'Ani Terapis', vital_tensi: '120/80',
  tcm_wang_lidah: 'merah', prognosis: 'Baik', thibun_mizaj: 'x', layanan: 'Gurah', titik_terapi: 'BL23', jadwal_kontrol: '2027-01-01'
};

// Administrator dari baris lama (role admin, tanpa hak_akses), Admin baru, Terapis lama
function setup() {
  const gas = withUsers(g => [
    userRow(g, { id: 'u-own', nama: 'Pemilik', username: 'own', pin: '222222', pin_salt: 's1', role: 'admin' }),
    userRow(g)
  ], { APP_API_TOKEN: '' });
  const own = login(gas, 'own', '222222').data.token;
  const c = gas.post({ action: 'create_user', token: own, data: { nama: 'Admin Depan', username: 'depan', pin: '333333', role: 'admin' } });
  assert.equal(c.ok, true, c.error);
  return { gas, own, adm: login(gas, 'depan', '333333').data.token, admId: c.data.id, ter: login(gas, 'ani', '111111').data.token };
}
const rows = (gas, name) => gas.sheet(name).slice(1).map(r => rowObj(gas.sheet(name)[0], r));
const setHak = (s, id, hak) => s.gas.post({ action: 'update_user', token: s.own, id, data: { hak } });

test('admin lama menjadi Administrator; akun Admin baru tetap Admin; terapis lama dapat hak bawaan', () => {
  const s = setup();
  const me = (t) => s.gas.get({ action: 'me', token: t }).data;
  assert.equal(me(s.own).role, 'administrator');
  assert.equal(me(s.own).hak.length, 9);
  assert.equal(me(s.adm).role, 'admin');
  assert.deepEqual([...me(s.adm).hak].sort(), ['antrean', 'hapus_antrean', 'hapus_rm', 'import_pasien', 'kirim_wa', 'pasien', 'rm_awal']);
  assert.deepEqual([...me(s.ter).hak].sort(), ['antrean', 'kirim_wa', 'pasien', 'rm_awal', 'rm_tcm', 'rm_tindakan']);
});

test('hanya Administrator yang mengelola pengguna; Admin tidak bisa menaikkan levelnya sendiri', () => {
  const s = setup();
  for (const t of [s.adm, s.ter]) {
    assert.equal(s.gas.get({ action: 'list_users', token: t }).code, 'FORBIDDEN');
    assert.equal(s.gas.post({ action: 'update_user', token: t, id: s.admId, data: { role: 'administrator' } }).code, 'FORBIDDEN');
    assert.equal(s.gas.post({ action: 'reset_pin', token: t, id: 'u-own', pin: '999999' }).code, 'FORBIDDEN');
  }
});

test('Admin membuat RM: data awal tersimpan, TCM & Tindakan dikosongkan', () => {
  const s = setup();
  assert.equal(s.gas.post({ action: 'create_record', token: s.adm, data: REC }).ok, true);
  const r = rows(s.gas, 'RekamMedis')[0];
  assert.deepEqual([r.keluhan_utama, r.vital_tensi], ['Pegal', '120/80']);
  for (const k of ['tcm_wang_lidah', 'prognosis', 'thibun_mizaj', 'layanan', 'titik_terapi', 'jadwal_kontrol']) assert.equal(r[k], '', k);
});

test('Admin mengedit RM: isian Terapis tidak berubah', () => {
  const s = setup();
  const id = s.gas.post({ action: 'create_record', token: s.ter, data: REC }).data.id;
  const res = s.gas.post({ action: 'update_record', token: s.adm, id, data: { ...REC, keluhan_utama: 'baru', tcm_wang_lidah: 'diubah', layanan: '', prognosis: '' } });
  assert.equal(res.ok, true, res.error);
  const r = rows(s.gas, 'RekamMedis')[0];
  assert.deepEqual([r.keluhan_utama, r.tcm_wang_lidah, r.layanan, r.prognosis], ['baru', 'merah', 'Gurah', 'Baik']);
});

test('hak per akun: dicabut langsung berlaku di server', () => {
  const s = setup();
  const P = (body) => s.gas.post({ token: s.ter, ...body });
  assert.equal(setHak(s, 'u-ter', ['rm_tcm']).ok, true);
  assert.equal(P({ action: 'create_patient', data: PATIENT }).code, 'FORBIDDEN');
  assert.equal(P({ action: 'update_patient', id: 'x', data: PATIENT }).code, 'FORBIDDEN');
  assert.equal(P({ action: 'create_visit', patient_id: 'p1' }).code, 'FORBIDDEN');
  assert.equal(P({ action: 'move_visit', id: 'x', from: 'registrasi', to: 'konsultasi' }).code, 'FORBIDDEN');
  assert.equal(P({ action: 'delete_visit', id: 'x' }).code, 'FORBIDDEN');
  assert.equal(P({ action: 'create_record', data: REC }).code, 'FORBIDDEN');
  assert.equal(P({ action: 'notify_wa', target: '0811', message: 'x' }).code, 'FORBIDDEN');
  assert.equal(P({ action: 'delete_record', id: 'x' }).code, 'FORBIDDEN');
  assert.equal(P({ action: 'import_patients', rows: [PATIENT] }).code, 'FORBIDDEN');
  // hanya TCM: bagian lain tidak ikut berubah
  const id = s.gas.post({ action: 'create_record', token: s.own, data: REC }).data.id;
  assert.equal(P({ action: 'update_record', id, data: { tcm_wang_lidah: 'pucat', keluhan_utama: '', layanan: 'x' } }).ok, true);
  const r = rows(s.gas, 'RekamMedis')[0];
  assert.deepEqual([r.tcm_wang_lidah, r.keluhan_utama, r.layanan, r.nama_pasien], ['pucat', 'Pegal', 'Gurah', 'Siti']);
  assert.equal(setHak(s, 'u-ter', []).ok, true);
  assert.equal(P({ action: 'update_record', id, data: REC }).code, 'FORBIDDEN');
});

test('hak bisa ditambah (Terapis hapus RM); hak terkunci untuk Admin tidak bisa dibuka', () => {
  const s = setup();
  assert.deepEqual(setHak(s, 'u-ter', ['hapus_rm', 'ngawur']).data.hak, ['hapus_rm']);
  assert.equal(s.gas.post({ action: 'delete_record', token: s.ter, id: 'x' }).ok, true);
  assert.deepEqual(setHak(s, s.admId, ['pasien', 'rm_tcm', 'rm_tindakan']).data.hak, ['pasien']);
  assert.deepEqual(setHak(s, s.admId, []).data.hak, []);
  assert.equal(s.gas.get({ action: 'me', token: s.adm }).data.role, 'admin'); // hak kosong ≠ Administrator
});

test('ganti level mengembalikan hak ke bawaan; edit nama tidak mengubah hak', () => {
  const s = setup();
  const upd = (id, data) => s.gas.post({ action: 'update_user', token: s.own, id, data });
  setHak(s, 'u-ter', ['rm_tcm']);
  assert.deepEqual(upd('u-ter', { nama: 'Ani B', role: 'terapis' }).data.hak, ['rm_tcm']);
  assert.ok(!upd('u-ter', { role: 'admin' }).data.hak.includes('rm_tcm'));
  assert.equal(upd('u-ter', { role: 'raja' }).ok, false);
  assert.equal(upd('u-ter', { role: 'administrator' }).data.hak.length, 9);
});

test('Administrator aktif terakhir tidak bisa diturunkan atau dinonaktifkan', () => {
  const s = setup();
  for (const data of [{ role: 'admin' }, { aktif: false }]) {
    const res = s.gas.post({ action: 'update_user', token: s.own, id: 'u-own', data });
    assert.equal(res.error, 'Harus ada minimal satu Administrator aktif.');
  }
});

test('WA saat simpan RM tidak dikirim bila akun tidak berhak, RM tetap tersimpan', () => {
  const s = setup();
  setHak(s, 'u-ter', ['rm_awal']);
  const res = s.gas.post({ action: 'create_record', token: s.ter, sendWa: true, waMessage: 'x', data: REC });
  assert.equal(res.ok, true);
  assert.equal(res.waResult.ok, false);
  assert.equal(s.gas.fetchCalls.length, 0);
});

test('antrean: data awal oleh Admin → Konsultasi; dilengkapi Terapis → Tindakan Terapi', () => {
  const s = setup();
  const p = s.gas.post({ action: 'create_patient', token: s.adm, data: PATIENT }).data;
  const v = s.gas.post({ action: 'create_visit', token: s.adm, patient_id: p.id }).data;
  const id = s.gas.post({ action: 'create_record', token: s.adm, visit_id: v.id, data: { ...REC, patient_id: p.id } }).data.id;
  let k = rows(s.gas, 'Kunjungan')[0];
  assert.deepEqual([k.status, k.record_id, k.terapis, k.jam_terapi], ['konsultasi', id, 'Ani Terapis', '']);
  assert.ok(k.jam_konsultasi);
  // edit oleh Admin tidak memajukan pasien
  s.gas.post({ action: 'update_record', token: s.adm, id, visit_id: v.id, data: REC });
  assert.equal(rows(s.gas, 'Kunjungan')[0].status, 'konsultasi');
  // RM lain tidak boleh menggeser kunjungan ini
  const lain = s.gas.post({ action: 'create_record', token: s.ter, data: REC }).data.id;
  s.gas.post({ action: 'update_record', token: s.ter, id: lain, visit_id: v.id, data: REC });
  assert.equal(rows(s.gas, 'Kunjungan')[0].status, 'konsultasi');
  s.gas.post({ action: 'update_record', token: s.ter, id, visit_id: v.id, data: REC });
  k = rows(s.gas, 'Kunjungan')[0];
  assert.deepEqual([k.status, k.record_id], ['terapi', id]);
  assert.ok(k.jam_terapi);
});

test('app.js: daftar hak, bawaan & kunci sama dengan server; can() mengikuti hak', () => {
  const app = { console, document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
  vm.createContext(app);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8') + '\n;globalThis.__x = { state, HAK, HAK_BAWAAN, HAK_TERKUNCI };', app);
  const { gas } = setup();
  const server = JSON.parse(vm.runInContext('JSON.stringify({ HAK, HAK_BAWAAN, HAK_TERKUNCI })', gas.ctx));
  assert.deepEqual(JSON.parse(JSON.stringify({ HAK: app.__x.HAK, HAK_BAWAAN: app.__x.HAK_BAWAAN, HAK_TERKUNCI: app.__x.HAK_TERKUNCI })), server);
  const as = (user) => { app.__x.state.user = user; return (h) => app.can(h); };
  assert.equal(as(null)('pasien'), false);
  assert.equal(as({ role: 'administrator', hak: [] })('rm_tcm'), true);
  assert.equal(as({ role: 'admin', hak: ['pasien'] })('rm_tcm'), false);
  assert.equal(as({ role: 'terapis', hak: ['rm_tcm'] })('rm_tcm'), true);
});

test('tombol Selesai: hanya yang berhak Tindakan Terapi (Terapis/Administrator), Admin ditolak', () => {
  const s = setup();
  const p = s.gas.post({ action: 'create_patient', token: s.adm, data: PATIENT }).data;
  const v = s.gas.post({ action: 'create_visit', token: s.adm, patient_id: p.id }).data;
  const move = (token, from, to) => s.gas.post({ action: 'move_visit', token, id: v.id, from, to });
  assert.equal(move(s.adm, 'registrasi', 'konsultasi').ok, true);
  assert.equal(move(s.adm, 'konsultasi', 'terapi').ok, true);
  const no = move(s.adm, 'terapi', 'selesai');
  assert.equal(no.code, 'FORBIDDEN');
  assert.match(no.error, /Terapis/);
  assert.equal(rows(s.gas, 'Kunjungan')[0].status, 'terapi');
  assert.equal(move(s.ter, 'terapi', 'selesai').ok, true);
  assert.equal(move(s.own, 'selesai', 'terapi').ok, true);
  assert.equal(move(s.own, 'terapi', 'selesai').ok, true);
});

test('app.js: kartu antrean menampilkan tombol Selesai hanya untuk Terapis/Administrator', () => {
  const app = { console, document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
  vm.createContext(app);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8') + '\n;globalThis.__x = { state, HAK_BAWAAN };', app);
  const card = (role, status) => {
    app.__x.state.user = { role, hak: app.__x.HAK_BAWAAN[role] || [] };
    return app.renderVisitCard({ id: 'v1', status, nama_pasien: 'Siti', no_rm: '000001', jam_registrasi: '2026-12-25T01:00:00.000Z' });
  };
  assert.ok(!card('admin', 'terapi').includes('data-to="selesai"'));
  for (const st of ['konsultasi', 'terapi', 'selesai']) {
    assert.ok(!card('admin', st).includes('← Kembali'), st);
    assert.ok(card('terapis', st).includes('← Kembali'), st);
    assert.ok(card('administrator', st).includes('← Kembali'), st);
  }
  assert.ok(card('admin', 'konsultasi').includes('data-to="terapi"'));
  assert.ok(card('terapis', 'terapi').includes('data-to="selesai"'));
  assert.ok(card('administrator', 'terapi').includes('data-to="selesai"'));
});

test('Terapis tanpa hak Atur antrean tetap bisa menekan Selesai, tapi tidak bisa memindah tahap lain', () => {
  const s = setup();
  const p = s.gas.post({ action: 'create_patient', token: s.adm, data: PATIENT }).data;
  const v = s.gas.post({ action: 'create_visit', token: s.adm, patient_id: p.id }).data;
  const move = (token, from, to) => s.gas.post({ action: 'move_visit', token, id: v.id, from, to });
  setHak(s, 'u-ter', ['rm_awal', 'rm_tcm', 'rm_tindakan']);
  assert.equal(move(s.ter, 'registrasi', 'konsultasi').code, 'FORBIDDEN');
  assert.equal(move(s.adm, 'registrasi', 'konsultasi').ok, true);
  assert.equal(move(s.ter, 'konsultasi', 'selesai').ok, false); // tidak bisa melompati Tindakan Terapi
  assert.equal(move(s.adm, 'konsultasi', 'terapi').ok, true);
  assert.equal(move(s.ter, 'terapi', 'selesai').ok, true);
  assert.equal(move(s.ter, 'selesai', 'terapi').code, 'FORBIDDEN');

  const app = { console, document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
  vm.createContext(app);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8') + '\n;globalThis.__x = { state };', app);
  app.__x.state.user = { role: 'terapis', hak: ['rm_tindakan'] };
  const html = app.renderVisitCard({ id: 'v1', status: 'terapi', nama_pasien: 'Siti', jam_registrasi: '2026-12-25T01:00:00.000Z' });
  assert.ok(html.includes('data-to="selesai"'));
  assert.ok(!html.includes('data-to="konsultasi"'));
});

test('Admin bisa memajukan antrean tapi tidak bisa mengembalikan ke tahap sebelumnya', () => {
  const s = setup();
  const p = s.gas.post({ action: 'create_patient', token: s.adm, data: PATIENT }).data;
  const v = s.gas.post({ action: 'create_visit', token: s.adm, patient_id: p.id }).data;
  const move = (token, from, to) => s.gas.post({ action: 'move_visit', token, id: v.id, from, to });
  const status = () => rows(s.gas, 'Kunjungan')[0].status;
  const ditolak = (from, to) => {
    const r = move(s.adm, from, to);
    assert.equal(r.code, 'FORBIDDEN');
    assert.match(r.error, /mengembalikan/);
    assert.equal(status(), from);
  };
  assert.equal(move(s.adm, 'registrasi', 'konsultasi').ok, true);
  ditolak('konsultasi', 'registrasi');
  assert.equal(move(s.adm, 'konsultasi', 'terapi').ok, true);
  ditolak('terapi', 'konsultasi');
  assert.equal(move(s.ter, 'terapi', 'selesai').ok, true);
  ditolak('selesai', 'terapi');
  assert.equal(move(s.ter, 'selesai', 'terapi').ok, true);
  assert.equal(move(s.own, 'terapi', 'konsultasi').ok, true);
});
