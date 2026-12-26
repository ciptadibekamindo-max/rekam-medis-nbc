const test = require('node:test');
const assert = require('node:assert/strict');
const { userRow, withUsers, login, rowObj, tandaiRm } = require('./user-helpers');

const PATIENT_HEADERS = ['id', 'no_rm', 'created_at', 'nama', 'no_wa', 'jenis_kelamin', 'tgl_lahir', 'alamat', 'riwayat_alergi'];
const VISIT_HEADERS = ['id', 'created_at', 'tanggal', 'patient_id', 'no_rm', 'nama_pasien', 'status', 'terapis',
  'record_id', 'jam_registrasi', 'jam_konsultasi', 'jam_terapi', 'jam_selesai', 'diubah_oleh',
  'oleh_registrasi', 'oleh_selesai', 'wajib_steril'];

// Sama dengan Utilities.formatDate tiruan di harness
const today = () => new Date().toISOString().slice(0, 10);

function setup() {
  const gas = withUsers(g => [userRow(g)]);
  const ss = gas.ctx.SpreadsheetApp.getActiveSpreadsheet();
  ss.insertSheet('Pasien');
  const p = gas.sheet('Pasien');
  p.push(PATIENT_HEADERS.slice());
  p.push(PATIENT_HEADERS.map(h => ({ id: 'p1', no_rm: '000001', nama: 'Siti', no_wa: '62811' })[h] ?? ''));
  p.push(PATIENT_HEADERS.map(h => ({ id: 'p2', no_rm: '000002', nama: 'Budi', no_wa: '62812' })[h] ?? ''));
  const terapis = login(gas, 'ani', '111111').data.token;
  return { gas, terapis };
}

const create = (gas, patient_id, token = 't') => gas.post({ action: 'create_visit', token, patient_id });
const moveRaw = (gas, id, from, to, extra = {}, token = 't') => gas.post({ action: 'move_visit', token, id, from, to, ...extra });
const move = (gas, id, from, ...rest) => {
  if (from === 'registrasi') tandaiRm(gas, id); // data awal RM dianggap sudah diisi
  return moveRaw(gas, id, from, ...rest);
};
const list = (gas, extra = {}) => gas.get({ action: 'list_visits', token: 't', ...extra });
const visitRows = (gas) => (gas.sheet('Kunjungan') || []).slice(1).map(r => rowObj(gas.sheet('Kunjungan')[0], r));

test('create_visit memasukkan pasien ke Registrasi dengan jam & petugas', () => {
  const { gas, terapis } = setup();
  const res = create(gas, 'p1', terapis);
  assert.equal(res.ok, true, res.error);
  const v = res.data;
  assert.equal(v.status, 'registrasi');
  assert.equal(v.tanggal, today());
  assert.equal(v.patient_id, 'p1');
  assert.equal(v.no_rm, '000001');
  assert.equal(v.nama_pasien, 'Siti');
  assert.ok(v.jam_registrasi);
  assert.equal(v.diubah_oleh, 'Ani Terapis');
  assert.deepEqual(gas.sheet('Kunjungan')[0], VISIT_HEADERS);
  const fmtCols = gas.formats.filter(f => f.sheet === 'Kunjungan' && f.format === '@').map(f => f.col);
  assert.ok(fmtCols.includes(VISIT_HEADERS.indexOf('tanggal') + 1));
  assert.ok(fmtCols.includes(VISIT_HEADERS.indexOf('no_rm') + 1));
});

test('create_visit: pasien tidak ada → error', () => {
  const { gas } = setup();
  const res = create(gas, 'p-x');
  assert.equal(res.ok, false);
  assert.match(res.error, /tidak ditemukan/);
});

test('create_visit: pasien masih di antrean hari ini → ditolak; setelah Selesai boleh lagi', () => {
  const { gas } = setup();
  const v = create(gas, 'p1').data;
  const dup = create(gas, 'p1');
  assert.equal(dup.ok, false);
  assert.match(dup.error, /sudah ada di antrean/);
  move(gas, v.id, 'registrasi', 'konsultasi');
  move(gas, v.id, 'konsultasi', 'terapi');
  assert.equal(move(gas, v.id, 'terapi', 'selesai').ok, true);
  assert.equal(create(gas, 'p1').ok, true);
});

test('list_visits hanya hari ini, urut jam datang; tanggal berupa Date dari Sheets dikenali', () => {
  const { gas } = setup();
  create(gas, 'p1');
  create(gas, 'p2');
  const sheet = gas.sheet('Kunjungan');
  const old = VISIT_HEADERS.map(h => ({ id: 'old', tanggal: '2020-01-01', status: 'selesai', nama_pasien: 'Lama', created_at: '2020-01-01T01:00:00.000Z' })[h] ?? '');
  sheet.push(old);
  // Sheets bisa mengubah teks tanggal menjadi Date
  sheet[1][VISIT_HEADERS.indexOf('tanggal')] = new Date(today() + 'T00:00:00.000Z');
  const res = list(gas);
  assert.equal(res.ok, true, res.error);
  assert.deepEqual(res.data.map(v => v.nama_pasien), ['Siti', 'Budi']);
  assert.equal(res.data[0].tanggal, today());
  assert.deepEqual(list(gas, { tanggal: '2020-01-01' }).data.map(v => v.id), ['old']);
});

test('move_visit maju mengisi jam tahap & terapis; mundur mengosongkan jam tahap yang ditinggal', () => {
  const { gas, terapis } = setup();
  const v = create(gas, 'p1').data;
  const r1 = move(gas, v.id, 'registrasi', 'konsultasi', { terapis: 'Ani Terapis' }, terapis);
  assert.equal(r1.ok, true, r1.error);
  assert.equal(r1.data.status, 'konsultasi');
  assert.equal(r1.data.terapis, 'Ani Terapis');
  assert.ok(r1.data.jam_konsultasi);
  assert.equal(r1.data.diubah_oleh, 'Ani Terapis');
  const r2 = move(gas, v.id, 'konsultasi', 'registrasi');
  assert.equal(r2.data.status, 'registrasi');
  assert.equal(r2.data.jam_konsultasi, '');
  assert.equal(r2.data.terapis, 'Ani Terapis');
  const row = visitRows(gas)[0];
  assert.equal(row.status, 'registrasi');
  assert.equal(row.jam_konsultasi, '');
  assert.equal(row.diubah_oleh, 'Admin (token lama)');
});

test('petugas registrasi tidak pernah tertimpa; petugas selesai dicatat dan dikosongkan bila mundur', () => {
  const { gas, terapis } = setup();
  const v = create(gas, 'p1').data; // didaftarkan "Admin (token lama)"
  assert.deepEqual([v.oleh_registrasi, v.oleh_selesai], ['Admin (token lama)', '']);
  move(gas, v.id, 'registrasi', 'konsultasi', {}, terapis);
  move(gas, v.id, 'konsultasi', 'registrasi', {}, terapis);
  move(gas, v.id, 'registrasi', 'konsultasi', {}, terapis);
  move(gas, v.id, 'konsultasi', 'terapi', {}, terapis);
  assert.equal(visitRows(gas)[0].oleh_selesai, '');
  assert.equal(move(gas, v.id, 'terapi', 'selesai', {}, terapis).data.oleh_selesai, 'Ani Terapis');
  const done = list(gas).data[0];
  assert.deepEqual([done.oleh_registrasi, done.oleh_selesai], ['Admin (token lama)', 'Ani Terapis']);
  move(gas, v.id, 'selesai', 'terapi');
  const row = visitRows(gas)[0];
  assert.deepEqual([row.oleh_registrasi, row.oleh_selesai], ['Admin (token lama)', '']);
});

test('sheet Kunjungan lama: kolom petugas ditambah di ujung kanan, data lama utuh', () => {
  const { gas, terapis } = setup();
  gas.ctx.SpreadsheetApp.getActiveSpreadsheet().insertSheet('Kunjungan');
  const old = VISIT_HEADERS.slice(0, -3);
  gas.sheet('Kunjungan').push(old.slice());
  gas.sheet('Kunjungan').push(old.map(h => ({ id: 'v0', tanggal: today(), nama_pasien: 'Lama', status: 'terapi', diubah_oleh: 'X' })[h] ?? ''));
  assert.equal(list(gas).ok, true);
  assert.equal(move(gas, 'v0', 'terapi', 'selesai', {}, terapis).ok, true);
  assert.deepEqual(gas.sheet('Kunjungan')[0], VISIT_HEADERS);
  const row = visitRows(gas)[0];
  assert.deepEqual([row.nama_pasien, row.oleh_registrasi || '', row.oleh_selesai], ['Lama', '', 'Ani Terapis']);
});

test('move_visit menolak loncat dua tahap dan status tak dikenal', () => {
  const { gas } = setup();
  const v = create(gas, 'p1').data;
  assert.equal(move(gas, v.id, 'registrasi', 'terapi').ok, false);
  assert.equal(move(gas, v.id, 'registrasi', 'pulang').ok, false);
  assert.equal(visitRows(gas)[0].status, 'registrasi');
});

test('move_visit dengan status lama (diubah petugas lain) → CONFLICT', () => {
  const { gas } = setup();
  const v = create(gas, 'p1').data;
  assert.equal(move(gas, v.id, 'registrasi', 'konsultasi').ok, true);
  const late = move(gas, v.id, 'registrasi', 'konsultasi');
  assert.equal(late.ok, false);
  assert.equal(late.code, 'CONFLICT');
  assert.match(late.error, /petugas lain/);
  assert.equal(visitRows(gas)[0].status, 'konsultasi');
});

test('move_visit: kunjungan tidak ada → error', () => {
  const { gas } = setup();
  assert.equal(move(gas, 'nope', 'registrasi', 'konsultasi').ok, false);
});

test('delete_visit khusus admin', () => {
  const { gas, terapis } = setup();
  const v = create(gas, 'p1').data;
  assert.equal(gas.post({ action: 'delete_visit', token: terapis, id: v.id }).code, 'FORBIDDEN');
  const res = gas.post({ action: 'delete_visit', token: 't', id: v.id });
  assert.equal(res.ok, true, res.error);
  assert.equal(visitRows(gas).length, 0);
});

const saveRm = (gas, id) => gas.post({ action: 'create_record', token: 't', visit_id: id,
    data: { patient_id: 'p1', no_rm: '000001', nama_pasien: 'Siti', keluhan_utama: 'Pegal', terapis: 'Ani', layanan: 'Gurah' } });

test('create_record dengan visit_id saat Konsultasi → pindah ke Tindakan Terapi & menautkan RM', () => {
  const { gas } = setup();
  const v = create(gas, 'p1').data;
  move(gas, v.id, 'registrasi', 'konsultasi');
  // RM-nya dihapus: kartu ditawarkan isi RM lagi dan tidak bisa langsung ke Tindakan Terapi
  gas.post({ action: 'delete_record', token: 't', id: visitRows(gas)[0].record_id });
  assert.equal(list(gas).data[0].record_id, '');
  assert.match(move(gas, v.id, 'konsultasi', 'terapi').error, /Lengkapi RM Siti dulu/);
  const rec = saveRm(gas, v.id);
  assert.equal(rec.ok, true, rec.error);
  const row = visitRows(gas)[0];
  assert.equal(row.status, 'terapi');
  assert.equal(row.record_id, rec.data.id);
  assert.ok(row.jam_terapi);
  assert.equal(row.jam_selesai, '');
});

test('create_record dengan visit_id saat Registrasi → Tindakan Terapi, jam konsultasi ikut terisi', () => {
  const { gas } = setup();
  const v = create(gas, 'p1').data;
  saveRm(gas, v.id);
  const row = visitRows(gas)[0];
  assert.equal(row.status, 'terapi');
  assert.ok(row.jam_konsultasi);
  assert.ok(row.jam_terapi);
});

test('create_record dengan visit_id saat sudah Tindakan Terapi/Selesai → status tetap, RM tertaut', () => {
  const { gas } = setup();
  const v = create(gas, 'p1').data;
  move(gas, v.id, 'registrasi', 'konsultasi');
  move(gas, v.id, 'konsultasi', 'terapi');
  move(gas, v.id, 'terapi', 'selesai');
  const jamSelesai = visitRows(gas)[0].jam_selesai;
  gas.post({ action: 'delete_record', token: 't', id: visitRows(gas)[0].record_id });
  const rec = saveRm(gas, v.id);
  const row = visitRows(gas)[0];
  assert.equal(row.status, 'selesai');
  assert.equal(row.jam_selesai, jamSelesai);
  assert.equal(row.record_id, rec.data.id);
});

const rm = (gas, data = {}, token = 't') => gas.post({ action: 'create_record', token,
  data: { patient_id: 'p1', no_rm: '000001', nama_pasien: 'Siti', keluhan_utama: 'Pegal', terapis: 'Ani', layanan: 'Gurah', tanggal_kunjungan: today(), ...data } });

test('RM hari ini tanpa visit_id memakai kartu yang sudah ada, tidak dobel', () => {
  const { gas } = setup();
  create(gas, 'p1');
  const rec = rm(gas);
  assert.equal(rec.antrean, 'tertaut');
  const rows = visitRows(gas);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].record_id, rows[0].status], [rec.data.id, 'terapi']);
  // Masih aktif dan sudah punya RM: RM kedua tidak menimpa atau menambah kartu
  assert.equal(rm(gas).antrean, '');
  assert.deepEqual(visitRows(gas).map(r => r.record_id), [rec.data.id]);
});

test('RM hari ini tanpa antrean → pasien masuk antrean dan tertaut', () => {
  const { gas, terapis } = setup();
  const rec = rm(gas, { terapis: 'Ani' }, terapis);
  assert.equal(rec.antrean, 'masuk');
  const rows = visitRows(gas);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].record_id, rows[0].status, rows[0].terapis, rows[0].tanggal], [rec.data.id, 'terapi', 'Ani', today()]);
  assert.equal(list(gas).data.length, 1);
  // Kunjungan pertama selesai, pasien datang lagi → kartu baru
  move(gas, rows[0].id, 'terapi', 'selesai');
  assert.equal(rm(gas).antrean, 'masuk');
  assert.equal(visitRows(gas).length, 2);
});

test('RM hari ini dengan visit_id yang kartunya sudah dihapus tetap masuk antrean', () => {
  const { gas } = setup();
  const v = create(gas, 'p1').data;
  gas.post({ action: 'delete_visit', token: 't', id: v.id });
  assert.equal(saveRm(gas, v.id).antrean, 'masuk');
});

test('RM tanggal lampau atau tanpa pasien terdaftar tidak menyentuh antrean', () => {
  const { gas } = setup();
  create(gas, 'p1');
  const before = JSON.stringify(gas.sheet('Kunjungan'));
  assert.equal(rm(gas, { tanggal_kunjungan: '2026-01-05' }).antrean, '');
  assert.equal(rm(gas, { patient_id: null }).antrean, '');
  assert.match(gas.post({ action: 'create_record', token: 't', data: { patient_id: 'tidak-ada', nama_pasien: 'X', keluhan_utama: 'Pegal', terapis: 'Ani' } }).error, /sudah dihapus/);
  assert.equal(JSON.stringify(gas.sheet('Kunjungan')), before);
});

test('RM otomatis masuk antrean: Admin sampai Konsultasi; tanpa hak antrean tidak membuat kartu', () => {
  const { gas } = setup();
  gas.sheet('Pengguna').push(userRow(gas, { id: 'own', nama: 'Pemilik', username: 'own', pin: '333333', pin_salt: 's3', role: 'administrator' }));
  const admin = login(gas, 'own', '333333').data.token;
  const akun = (username, role) => {
    const r = gas.post({ action: 'create_user', token: admin, data: { nama: username, username, pin: '444444', role } });
    assert.equal(r.ok, true, r.error);
    return login(gas, username, '444444').data.token;
  };
  const level = gas.post({ action: 'create_level', token: admin, data: { nama: 'Pencatat', kelompok: '', hak: ['rm_awal'] } });
  assert.equal(rm(gas, {}, akun('pencatat', level.data.id)).antrean, '');
  assert.equal(visitRows(gas).length, 0);
  assert.equal(rm(gas, {}, akun('depan', 'admin')).antrean, 'masuk');
  assert.equal(visitRows(gas)[0].status, 'konsultasi');
});

test('gangguan pada antrean tidak menggagalkan RM yang sudah tersimpan', () => {
  const { gas } = setup();
  gas.ctx.autoVisitRecord_ = () => { throw new Error('rusak'); };
  const rec = rm(gas);
  assert.equal(rec.ok, true);
  assert.equal(rec.antrean, 'gagal');
});

test('belumSelesai: kunjungan sebelum hari ini yang belum selesai, bisa diselesaikan tanpa mengubah tanggal', () => {
  const { gas } = setup();
  const v = create(gas, 'p1').data;
  assert.deepEqual(list(gas).belumSelesai, []);
  const sheet = gas.sheet('Kunjungan');
  sheet[1][sheet[0].indexOf('tanggal')] = '2026-01-05';
  create(gas, 'p2');
  const r = list(gas);
  assert.deepEqual(r.belumSelesai.map(x => x.id), [v.id]);
  assert.deepEqual(r.data.map(x => x.nama_pasien), ['Budi']);
  move(gas, v.id, 'registrasi', 'konsultasi');
  move(gas, v.id, 'konsultasi', 'terapi');
  assert.equal(move(gas, v.id, 'terapi', 'selesai').ok, true);
  assert.deepEqual(list(gas).belumSelesai, []);
  assert.equal(visitRows(gas)[0].tanggal, '2026-01-05');
});

test('antrean hanya untuk mode Google Sheets', () => {
  const { gas } = setup();
  gas.props.DB_MODE = 'supabase';
  assert.match(list(gas).error, /Google Sheets/);
  assert.match(create(gas, 'p1').error, /Google Sheets/);
});

test('Registrasi → Konsultasi ditolak sebelum data awal RM diisi, untuk semua akun', () => {
  const { gas, terapis } = setup();
  const v = create(gas, 'p1').data;
  for (const token of ['t', terapis]) {
    const r = moveRaw(gas, v.id, 'registrasi', 'konsultasi', { terapis: 'Ani' }, token);
    assert.equal(r.ok, false);
    assert.match(r.error, /data awal RM Siti/);
  }
  assert.equal(visitRows(gas)[0].status, 'registrasi');
  // Dikembalikan ke Registrasi setelah punya RM → boleh maju lagi
  saveRm(gas, v.id);
  moveRaw(gas, v.id, 'terapi', 'konsultasi');
  moveRaw(gas, v.id, 'konsultasi', 'registrasi');
  assert.equal(moveRaw(gas, v.id, 'registrasi', 'konsultasi').ok, true);
});

test('RM baru wajib terapis konsultasi', () => {
  const { gas } = setup();
  const r = rm(gas, { terapis: ' ' });
  assert.equal(r.ok, false);
  assert.match(r.error, /terapis konsultasi/);
  assert.equal((gas.sheet('RekamMedis') || [[]]).length, 1);
});

test('kunjungan yang sudah punya RM tidak bisa ditimpa RM kedua', () => {
  const { gas } = setup();
  const v = create(gas, 'p1').data;
  const pertama = saveRm(gas, v.id).data.id;
  const kedua = saveRm(gas, v.id);
  assert.equal(kedua.ok, false);
  assert.match(kedua.error, /sudah diisi petugas lain/);
  assert.equal(gas.sheet('RekamMedis').length, 2);
  assert.equal(visitRows(gas)[0].record_id, pertama);
  // RM pertama dihapus → boleh diisi lagi
  gas.post({ action: 'delete_record', token: 't', id: pertama });
  assert.equal(saveRm(gas, v.id).ok, true);
});

test('kartu dihapus lalu pasien dimasukkan lagi: RM hari ini dipakai kembali', () => {
  const { gas } = setup();
  const v = create(gas, 'p1').data;
  const id = saveRm(gas, v.id).data.id;
  gas.post({ action: 'delete_visit', token: 't', id: v.id });
  const baru = create(gas, 'p1').data;
  assert.deepEqual([baru.status, baru.record_id, baru.terapis], ['registrasi', id, 'Ani']);
  // RM yang sudah tertaut tidak dipakai kunjungan berikutnya
  moveRaw(gas, baru.id, 'registrasi', 'konsultasi');
  moveRaw(gas, baru.id, 'konsultasi', 'terapi');
  moveRaw(gas, baru.id, 'terapi', 'selesai');
  assert.equal(create(gas, 'p1').data.record_id, '');
});

test('kunjungan hari sebelumnya: RM bertanggal asli menautkan dan memindahkannya', () => {
  const { gas } = setup();
  const v = create(gas, 'p1').data;
  const s = gas.sheet('Kunjungan');
  s[1][s[0].indexOf('tanggal')] = '2026-01-05';
  const r = gas.post({ action: 'create_record', token: 't', visit_id: v.id,
    data: { patient_id: 'p1', no_rm: '000001', nama_pasien: 'Siti', keluhan_utama: 'Pegal', terapis: 'Ani', tanggal_kunjungan: '2026-01-05' } });
  assert.equal(r.antrean, 'tertaut');
  assert.deepEqual([visitRows(gas).length, visitRows(gas)[0].record_id, visitRows(gas)[0].tanggal], [1, r.data.id, '2026-01-05']);
});

test('RM tanpa tindakan tidak membawa pasien ke Tindakan Terapi, juga lewat RM tanpa kartu', () => {
  const { gas, terapis } = setup();
  const rec = rm(gas, { layanan: '' }, terapis);
  const v = visitRows(gas)[0];
  assert.deepEqual([rec.antrean, v.status, v.jam_terapi], ['masuk', 'konsultasi', '']);
  assert.match(move(gas, v.id, 'konsultasi', 'terapi', {}, terapis).error, /isi Tindakan Terapi/);
  assert.equal(visitRows(gas)[0].status, 'konsultasi');
});
