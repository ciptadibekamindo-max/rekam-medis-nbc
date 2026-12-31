// Level akun & hak akses per level
process.env.TZ = 'Asia/Jakarta';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { userRow, withUsers, login, rowObj, tandaiRm } = require('./user-helpers');

const PATIENT = { nama: 'Siti', no_wa: '0811111111' };
const REC = {
  no_rm: '000001', nama_pasien: 'Siti', no_wa: '0811111111', keluhan_utama: 'Pegal', terapis: 'Ani Terapis', vital_tensi: '120/80',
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
// Hak level diganti; mengembalikan jawaban update_level
const setHak = (s, id, hak, extra = {}) => s.gas.post({ action: 'update_level', token: s.own, id, data: { hak, ...extra } });
const addLevel = (s, data) => s.gas.post({ action: 'create_level', token: s.own, data });
const moveTo = (s, id, role) => s.gas.post({ action: 'update_user', token: s.own, id, data: { role } });
const HAK_ADMIN = ['antrean', 'atur_kerja', 'booking', 'hapus_antrean', 'hapus_rm', 'import_pasien', 'kirim_wa', 'lihat_antrean', 'lihat_booking',
  'lihat_kerja', 'lihat_pasien', 'lihat_rm', 'pasien', 'rm_awal', 'steril'];
const HAK_TERAPIS = ['antrean', 'booking', 'kirim_wa', 'lihat_antrean', 'lihat_booking', 'lihat_kerja', 'lihat_pasien', 'lihat_rm',
  'mundur_antrean', 'pasien', 'rm_awal', 'rm_tcm', 'rm_tindakan', 'selesai', 'steril'];

test('admin lama menjadi Administrator; akun Admin baru tetap Admin; terapis lama dapat hak bawaan', () => {
  const s = setup();
  const me = (t) => s.gas.get({ action: 'me', token: t }).data;
  assert.equal(me(s.own).role, 'administrator');
  assert.equal(me(s.own).hak.length, 28);
  assert.equal(me(s.adm).role, 'admin');
  assert.deepEqual([...me(s.adm).hak].sort(), HAK_ADMIN);
  assert.deepEqual([...me(s.ter).hak].sort(), HAK_TERAPIS);
  assert.deepEqual([me(s.own), me(s.adm), me(s.ter)].map(u => u.level_nama), ['Administrator', 'Admin', 'Terapis']);
});

test('hanya Administrator yang mengelola pengguna; Admin tidak bisa menaikkan levelnya sendiri', () => {
  const s = setup();
  for (const t of [s.adm, s.ter]) {
    assert.equal(s.gas.get({ action: 'list_users', token: t }).code, 'FORBIDDEN');
    assert.equal(s.gas.post({ action: 'update_user', token: t, id: s.admId, data: { role: 'administrator' } }).code, 'FORBIDDEN');
    assert.equal(s.gas.post({ action: 'reset_pin', token: t, id: 'u-own', pin: '999999' }).code, 'FORBIDDEN');
    for (const action of ['create_level', 'update_level', 'delete_level']) {
      assert.equal(s.gas.post({ action, token: t, id: 'admin', data: { nama: 'X', hak: ['pasien'] } }).code, 'FORBIDDEN');
    }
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

test('hak level: dicabut langsung berlaku di server untuk anggotanya', () => {
  const s = setup();
  const P = (body) => s.gas.post({ token: s.ter, ...body });
  assert.equal(setHak(s, 'terapis', ['rm_tcm']).ok, true);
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
  assert.equal(setHak(s, 'terapis', ['lihat_rm']).ok, true);
  assert.equal(P({ action: 'update_record', id, data: REC }).code, 'FORBIDDEN');
});

test('hak bisa ditambah termasuk TCM & Tindakan untuk Admin; syaratnya ikut tercentang; tidak boleh kosong', () => {
  const s = setup();
  assert.deepEqual(setHak(s, 'terapis', ['hapus_rm', 'ngawur']).data.hak, ['lihat_rm', 'hapus_rm']);
  assert.equal(s.gas.post({ action: 'delete_record', token: s.ter, id: 'x' }).ok, true);
  assert.equal(setHak(s, 'admin', ['rm_awal', 'rm_tcm', 'rm_tindakan']).ok, true);
  s.gas.post({ action: 'create_record', token: s.adm, data: REC });
  assert.equal(rows(s.gas, 'RekamMedis')[0].tcm_wang_lidah, 'merah');
  assert.match(setHak(s, 'admin', []).error, /minimal satu/);
  assert.equal(s.gas.get({ action: 'me', token: s.adm }).data.role, 'admin');
});

test('Administrator tidak bisa diubah; nama & kelompok level bawaan tetap; level bawaan tidak bisa dihapus', () => {
  const s = setup();
  assert.equal(setHak(s, 'administrator', ['pasien']).ok, false);
  const r = setHak(s, 'admin', ['pasien'], { nama: 'Diganti', kelompok: '' }).data;
  assert.deepEqual([r.nama, r.kelompok], ['Admin', 'admin']);
  setHak(s, 'admin', ['lihat_rm']);
  assert.equal(rows(s.gas, 'Level').length, 1);
  for (const id of ['administrator', 'admin', 'terapis']) assert.match(s.gas.post({ action: 'delete_level', token: s.own, id }).error, /tidak bisa dihapus/);
});

test('level tambahan: dibuat, dipakai, diganti nama, dihapus bila tanpa anggota', () => {
  const s = setup();
  const lv = addLevel(s, { nama: ' Kasir ', kelompok: '', hak: ['lihat_antrean'] }).data;
  assert.deepEqual([lv.nama, lv.kelompok, lv.hak, lv.bawaan], ['Kasir', '', ['lihat_antrean'], false]);
  assert.match(addLevel(s, { nama: 'kasir', hak: ['pasien'] }).error, /sudah dipakai/);
  assert.match(addLevel(s, { nama: 'ADMIN', hak: ['pasien'] }).error, /sudah dipakai/);
  assert.match(addLevel(s, { nama: '', hak: ['pasien'] }).error, /wajib diisi/);
  assert.match(addLevel(s, { nama: 'X', hak: [] }).error, /minimal satu/);
  assert.equal(addLevel(s, { nama: 'X', hak: ['pasien'], kelompok: 'raja' }).ok, false);
  assert.equal(moveTo(s, 'u-ter', lv.id).data.level_nama, 'Kasir');
  // Hanya antrean yang bisa dilihat; RM, pasien, dan jadwal tertutup di server
  const G = action => s.gas.get({ action, token: s.ter });
  assert.equal(G('list_visits').ok, true);
  for (const x of ['list_records', 'list_patients', 'list_bookings', 'list_jadwal_kerja', 'list_users']) assert.equal(G(x).code, 'FORBIDDEN', x);
  assert.equal(s.gas.post({ action: 'save_steril', token: s.ter }).code, 'FORBIDDEN');
  assert.match(s.gas.post({ action: 'delete_level', token: s.own, id: lv.id }).error, /1 anggota/);
  assert.equal(setHak(s, lv.id, ['lihat_kerja'], { nama: 'Kasir Depan', kelompok: 'admin' }).data.nama, 'Kasir Depan');
  assert.deepEqual(s.gas.get({ action: 'dashboard', token: s.ter }).data, { dbMode: 'sheets' });
  // Kelompok menentukan bagian di jadwal kerja
  const w = G('list_jadwal_kerja').data;
  assert.deepEqual(w.staf.map(x => [x.nama, x.role]), [['Admin Depan', 'admin'], ['Ani Terapis', 'admin']]);
  moveTo(s, 'u-ter', 'terapis');
  assert.equal(s.gas.post({ action: 'delete_level', token: s.own, id: lv.id }).ok, true);
  assert.equal(moveTo(s, 'u-ter', lv.id).ok, false);
  assert.deepEqual(s.gas.get({ action: 'list_users', token: s.own }).levels.map(l => l.nama), ['Administrator', 'Admin', 'Terapis']);
});

test('level yang barisnya hilang dari sheet = tanpa hak', () => {
  const s = setup();
  const lv = addLevel(s, { nama: 'Kasir', hak: ['lihat_rm'] }).data;
  moveTo(s, 'u-ter', lv.id);
  s.gas.sheet('Level').splice(1);
  assert.deepEqual(s.gas.get({ action: 'me', token: s.ter }).data.hak, []);
  assert.equal(s.gas.get({ action: 'list_records', token: s.ter }).code, 'FORBIDDEN');
});

test('ganti level mengikuti hak level barunya; hak khusus per akun yang lama tidak berlaku; hak per akun ditolak', () => {
  const s = setup();
  const sheet = s.gas.sheet('Pengguna');
  const col = sheet[0].indexOf('hak_akses');
  sheet.find(r => r[0] === s.admId)[col] = 'v1:pasien';
  assert.equal(s.gas.get({ action: 'me', token: s.adm }).data.hak.length, 15);
  assert.match(s.gas.post({ action: 'update_user', token: s.own, id: 'u-ter', data: { hak: ['pasien'] } }).error, /per level/);
  assert.deepEqual([...moveTo(s, 'u-ter', 'admin').data.hak].sort(), HAK_ADMIN);
  assert.equal(moveTo(s, 'u-ter', 'raja').ok, false);
  assert.equal(moveTo(s, 'u-ter', 'administrator').data.hak.length, 28);
});

test('jadwal: atur booking, jam klinik, dan jadwal kerja mengikuti hak; nama pasien bentrok hanya untuk yang boleh melihat booking', () => {
  const s = setup();
  const P = (token, body) => s.gas.post({ token, ...body });
  const libur = terapis => ({ action: 'set_libur', tanggal: '2030-01-07', terapis, libur: true });
  assert.equal(P(s.adm, libur('')).code, 'FORBIDDEN');
  setHak(s, 'admin', ['atur_klinik']);
  assert.equal(P(s.adm, libur('')).ok, true);
  assert.equal(P(s.adm, libur('Ani Terapis')).code, 'FORBIDDEN');
  assert.equal(P(s.adm, { action: 'save_pola_kerja' }).code, 'FORBIDDEN');
  assert.match(P(s.adm, { action: 'save_jadwal', data: {} }).error, /ruangan/);
  assert.equal(P(s.ter, { action: 'save_jadwal', data: {} }).code, 'FORBIDDEN');
  const p = P(s.own, { action: 'create_patient', data: PATIENT }).data;
  P(s.own, { action: 'save_booking', data: { patient_id: p.id, tanggal: '2030-01-08', jam: '09:00', terapis: 'Ani Terapis' } });
  P(s.own, { ...libur('Ani Terapis'), tanggal: '2030-01-08' });
  setHak(s, 'terapis', ['lihat_kerja']);
  assert.equal(s.gas.get({ action: 'list_jadwal_kerja', token: s.own }).data.bentrok.length, 1);
  assert.equal(s.gas.get({ action: 'list_jadwal_kerja', token: s.ter }).data.bentrok.length, 0);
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
  setHak(s, 'terapis', ['rm_awal']);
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

test('app.js: daftar hak, syarat & bawaan sama dengan server; can() mengikuti hak', () => {
  const app = { console, document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
  vm.createContext(app);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8') + '\n;globalThis.__x = { state, HAK, HAK_BAWAAN, HAK_SYARAT, HAK_GRUP };', app);
  const { gas } = setup();
  const server = JSON.parse(vm.runInContext('JSON.stringify({ HAK, HAK_BAWAAN, HAK_SYARAT })', gas.ctx));
  assert.deepEqual(JSON.parse(JSON.stringify({ HAK: app.__x.HAK, HAK_BAWAAN: app.__x.HAK_BAWAAN, HAK_SYARAT: app.__x.HAK_SYARAT })), server);
  assert.deepEqual([...app.__x.HAK_GRUP].flatMap(g => [...g[1]]).sort(), Object.keys(server.HAK).sort()); // semua hak tampil di layar
  // Syarat sudah lengkap: syarat dari syarat ikut terdaftar
  for (const [k, need] of Object.entries(server.HAK_SYARAT)) for (const n of need) for (const m of server.HAK_SYARAT[n] || []) assert.ok(need.includes(m), `${k} → ${m}`);
  assert.deepEqual([...app.toggleHak([], 'steril_lain', true)].sort(), ['lihat_antrean', 'steril', 'steril_lain']);
  assert.deepEqual([...app.toggleHak(['lihat_rm', 'rm_tcm', 'lihat_pasien'], 'lihat_rm', false)], ['lihat_pasien']);
  const as = (user) => { app.__x.state.user = user; return (h) => app.can(h); };
  assert.equal(as(null)('pasien'), false);
  assert.equal(as({ role: 'administrator', hak: [] })('rm_tcm'), true);
  assert.equal(as({ role: 'admin', hak: ['pasien'] })('rm_tcm'), false);
  assert.equal(as({ role: 'terapis', hak: ['rm_tcm'] })('rm_tcm'), true);
});

test('tombol Selesai: hanya yang berhak Tekan Selesai (bawaan Terapis/Administrator), Admin ditolak', () => {
  const s = setup();
  const p = s.gas.post({ action: 'create_patient', token: s.adm, data: PATIENT }).data;
  const v = s.gas.post({ action: 'create_visit', token: s.adm, patient_id: p.id }).data;
  tandaiRm(s.gas, v.id);
  const move = (token, from, to) => s.gas.post({ action: 'move_visit', token, id: v.id, from, to });
  assert.equal(move(s.adm, 'registrasi', 'konsultasi').ok, true);
  assert.equal(move(s.ter, 'konsultasi', 'terapi').ok, true);
  const no = move(s.adm, 'terapi', 'selesai');
  assert.equal(no.code, 'FORBIDDEN');
  assert.match(no.error, /Tekan Selesai/);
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
  assert.ok(card('terapis', 'terapi').includes('data-to="selesai"'));
  assert.ok(card('administrator', 'terapi').includes('data-to="selesai"'));
});

test('Terapis tanpa hak Atur antrean tetap bisa menekan Selesai, tapi tidak bisa memindah tahap lain', () => {
  const s = setup();
  const p = s.gas.post({ action: 'create_patient', token: s.adm, data: PATIENT }).data;
  const v = s.gas.post({ action: 'create_visit', token: s.adm, patient_id: p.id }).data;
  tandaiRm(s.gas, v.id);
  const move = (token, from, to) => s.gas.post({ action: 'move_visit', token, id: v.id, from, to });
  setHak(s, 'terapis', ['rm_awal', 'rm_tcm', 'rm_tindakan', 'selesai']);
  assert.equal(move(s.ter, 'registrasi', 'konsultasi').code, 'FORBIDDEN');
  assert.equal(move(s.adm, 'registrasi', 'konsultasi').ok, true);
  assert.equal(move(s.ter, 'konsultasi', 'selesai').ok, false); // tidak bisa melompati Tindakan Terapi
  assert.equal(move(s.ter, 'konsultasi', 'terapi').code, 'FORBIDDEN');
  assert.equal(move(s.own, 'konsultasi', 'terapi').ok, true);
  assert.equal(move(s.ter, 'terapi', 'selesai').ok, true);
  assert.equal(move(s.ter, 'selesai', 'terapi').code, 'FORBIDDEN');

  const app = { console, document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
  vm.createContext(app);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8') + '\n;globalThis.__x = { state };', app);
  app.__x.state.user = { role: 'terapis', hak: ['rm_tindakan', 'selesai'] };
  const html = app.renderVisitCard({ id: 'v1', status: 'terapi', nama_pasien: 'Siti', jam_registrasi: '2026-12-25T01:00:00.000Z' });
  assert.ok(html.includes('data-to="selesai"'));
  assert.ok(!html.includes('data-to="konsultasi"'));
});

test('Admin bisa memajukan antrean tapi tidak bisa mengembalikan ke tahap sebelumnya', () => {
  const s = setup();
  const p = s.gas.post({ action: 'create_patient', token: s.adm, data: PATIENT }).data;
  const v = s.gas.post({ action: 'create_visit', token: s.adm, patient_id: p.id }).data;
  tandaiRm(s.gas, v.id);
  const move = (token, from, to) => s.gas.post({ action: 'move_visit', token, id: v.id, from, to });
  const status = () => rows(s.gas, 'Kunjungan')[0].status;
  const ditolak = (from, to) => {
    const r = move(s.adm, from, to);
    assert.equal(r.code, 'FORBIDDEN');
    assert.match(r.error, /Kembalikan tahap/);
    assert.equal(status(), from);
  };
  assert.equal(move(s.adm, 'registrasi', 'konsultasi').ok, true);
  ditolak('konsultasi', 'registrasi');
  assert.equal(move(s.ter, 'konsultasi', 'terapi').ok, true);
  ditolak('terapi', 'konsultasi');
  assert.equal(move(s.ter, 'terapi', 'selesai').ok, true);
  ditolak('selesai', 'terapi');
  assert.equal(move(s.ter, 'selesai', 'terapi').ok, true);
  assert.equal(move(s.own, 'terapi', 'konsultasi').ok, true);
});

test('app.js: menu pertama yang boleh dibuka; tanpa hak melihat RM tidak ada tombol Lihat RM', () => {
  const app = { console, document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
  vm.createContext(app);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8') + '\n;globalThis.__x = { state };', app);
  const as = hak => { app.__x.state.user = { role: 'lv_x', hak }; };
  as(['lihat_kerja']); assert.equal(app.firstTab(), 'jadwal');
  as([]); assert.equal(app.firstTab(), 'kosong');
  assert.equal(app.tabAllowed('pengaturan'), false);
  app.__x.state.user = { role: 'administrator' };
  assert.equal(app.tabAllowed('pengaturan'), true);
  const v = { id: 'v1', status: 'selesai', nama_pasien: 'Siti', record_id: 'r1', jam_registrasi: '2026-12-25T01:00:00.000Z' };
  as(['lihat_antrean']); assert.ok(!app.renderVisitCard(v).includes('Lihat RM'));
  as(['lihat_antrean', 'lihat_rm']); assert.ok(app.renderVisitCard(v).includes('Lihat RM'));
});

test('app.js: kartu Registrasi tanpa RM menawarkan isi RM, bukan pindah ke Konsultasi', () => {
  const app = { console, document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
  vm.createContext(app);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8') + '\n;globalThis.__x = { state };', app);
  const card = (hak, v) => {
    app.__x.state.user = { role: 'admin', hak };
    return app.renderVisitCard({ id: 'v1', status: 'registrasi', nama_pasien: 'Siti', jam_registrasi: '2026-12-25T01:00:00.000Z', ...v });
  };
  const admin = card(['antrean', 'rm_awal'], {});
  assert.ok(admin.includes('Isi data awal RM') && !admin.includes('data-to="konsultasi"'));
  assert.ok(card(['antrean', 'rm_awal'], { record_id: 'r1' }).includes('data-to="konsultasi"'));
  const lain = card(['antrean'], {});
  assert.ok(lain.includes('Menunggu data awal RM') && !lain.includes('visit-record') && !lain.includes('data-to="konsultasi"'));
  assert.ok(card(['rm_awal', 'rm_tcm'], {}).includes('>Isi RM<'));
  // Sudah di Konsultasi tanpa RM (sebelum aturan ini): diisi dulu
  const lama = card(['antrean', 'rm_awal'], { status: 'konsultasi' });
  assert.ok(!lama.includes('data-to="terapi"') && lama.includes('visit-record'));
  // Konsultasi → Tindakan Terapi: Terapis setelah RM lengkap, Admin tidak pernah
  const ADMIN = ['antrean', 'lihat_rm', 'rm_awal'], TERAPIS = [...ADMIN, 'rm_tcm', 'rm_tindakan'];
  const awal = { status: 'konsultasi', record_id: 'r1', tindakan: [] }, lengkap = { ...awal, tindakan: [{ jenis: 'Gurah', terapis: 'Ani' }] };
  for (const v of [awal, lengkap]) assert.ok(!card(ADMIN, v).includes('data-to="terapi"'));
  assert.ok(card(ADMIN, awal).includes('Menunggu Terapis melengkapi RM'));
  assert.ok(!card(TERAPIS, awal).includes('data-to="terapi"') && card(TERAPIS, awal).includes('Lengkapi RM'));
  assert.ok(card(TERAPIS, lengkap).includes('data-to="terapi"'));
});

test('Konsultasi → Tindakan Terapi: Admin ditolak, Terapis hanya setelah tindakan diisi', () => {
  const s = setup();
  const p = s.gas.post({ action: 'create_patient', token: s.adm, data: PATIENT }).data;
  const v = s.gas.post({ action: 'create_visit', token: s.adm, patient_id: p.id }).data;
  const id = s.gas.post({ action: 'create_record', token: s.adm, visit_id: v.id, data: { ...REC, patient_id: p.id } }).data.id;
  const move = (token, from, to) => s.gas.post({ action: 'move_visit', token, id: v.id, from, to });
  const status = () => rows(s.gas, 'Kunjungan')[0].status;
  assert.equal(move(s.adm, 'konsultasi', 'terapi').code, 'FORBIDDEN');
  for (const t of [s.ter, s.own]) assert.match(move(t, 'konsultasi', 'terapi').error, /Lengkapi RM Siti dulu/);
  // Menyimpan tanpa tindakan tidak memindahkan
  s.gas.post({ action: 'update_record', token: s.ter, id, visit_id: v.id, data: { ...REC, layanan: '' } });
  assert.equal(status(), 'konsultasi');
  s.gas.post({ action: 'update_record', token: s.ter, id, visit_id: v.id, data: REC });
  assert.equal(status(), 'terapi');
  // Dikembalikan lalu dilanjutkan: Admin tetap ditolak walau RM sudah lengkap
  assert.equal(move(s.ter, 'terapi', 'konsultasi').ok, true);
  assert.equal(move(s.adm, 'konsultasi', 'terapi').code, 'FORBIDDEN');
  assert.equal(move(s.ter, 'konsultasi', 'terapi').ok, true);
});
