// Jadwal kerja staf (sheet PolaKerja & UbahKerja) dan pengaruhnya ke booking
process.env.TZ = 'Asia/Jakarta';
const test = require('node:test');
const assert = require('node:assert/strict');
const { userRow, withUsers, login, rowObj } = require('./user-helpers');

const rows = (gas, name) => (gas.sheet(name) || []).slice(1).map(r => rowObj(gas.sheet(name)[0], r));
const iso = d => d.toISOString().slice(0, 10);
const today = () => iso(new Date());
const plus = (t, n) => iso(new Date(Date.parse(t) + n * 864e5));
let d0 = new Date(Date.now() + 7 * 864e5);
while (d0.getUTCDay() !== 1) d0 = new Date(d0.getTime() + 864e5);
const SENIN = iso(d0), JUMAT = plus(SENIN, 4), AHAD = plus(SENIN, 6);
const pola = (kode, over = {}) => ({ 1: kode, 2: kode, 3: kode, 4: kode, 5: 'masuk', 6: kode, 0: 'libur', ...over });

function setup() {
  const gas = withUsers(g => [
    userRow(g, { nama: 'Ani' }),
    userRow(g, { id: 'u2', nama: 'Budi', username: 'budi', pin: '222222', pin_salt: 's2' }),
    userRow(g, { id: 'own', nama: 'Pemilik', username: 'own', pin: '333333', pin_salt: 's3', role: 'administrator', tampil_terapis: false })
  ]);
  const own = login(gas, 'own', '333333').data.token;
  const adm = gas.post({ action: 'create_user', token: own, data: { nama: 'Depan', username: 'depan', pin: '444444', role: 'admin' } }).data.id;
  const depan = login(gas, 'depan', '444444').data.token;
  const ani = login(gas, 'ani', '111111').data.token;
  const p = ['Siti', 'Ahmad', 'Rina'].map((nama, i) => gas.post({ action: 'create_patient', token: own, data: { nama, no_wa: `081111111${i}` } }).data);
  const week = (tanggal = SENIN, token = depan) => gas.get({ action: 'list_jadwal_kerja', token, tanggal }).data;
  const setPola = (id, hari, mulai = today(), token = depan) => gas.post({ action: 'save_pola_kerja', token, user_id: id, mulai, hari });
  const setHari = (id, tanggal, kode, token = depan, catatan = '') => gas.post({ action: 'save_hari_kerja', token, user_id: id, tanggal, kode, catatan });
  const book = (i, tanggal, jam, terapis) => gas.post({ action: 'save_booking', token: depan, data: { patient_id: p[i].id, tanggal, jam, terapis } });
  const day = tanggal => gas.get({ action: 'list_bookings', token: depan, tanggal }).data;
  const libur = (tanggal, terapis, on, token = depan) => gas.post({ action: 'set_libur', token, tanggal, terapis, libur: on });
  const staf = (w, id) => w.staf.find(s => s.id === id);
  return { gas, own, depan, ani, adm, p, week, setPola, setHari, book, day, libur, staf };
}

test('pilihan shift per hari & bawaan terapis mengikuti jam operasional', () => {
  const w = setup().week();
  assert.equal(w.mulai, SENIN);
  assert.deepEqual(w.hari.map(h => h.pilihan.join()), ['s1,s2,s3', 's1,s2,s3', 's1,s2,s3', 's1,s2,s3', 'masuk', 's1,s2,s3', 's1,s2']);
  assert.deepEqual(w.hari.map(h => h.bawaan.join()), ['s1,s3', 's1,s3', 's1,s3', 's1,s3', 'masuk', 's1,s3', 's1,s2']);
  assert.deepEqual(w.staf.map(s => [s.nama, s.role]), [['Depan', 'admin'], ['Ani', 'terapis'], ['Budi', 'terapis']]); // tanpa Administrator
});

test('minggu dimulai Senin, juga bila tanggal yang diminta hari Ahad', () => {
  assert.equal(setup().week(AHAD).mulai, SENIN);
});

test('Admin & Administrator boleh mengatur, Terapis hanya melihat', () => {
  const { own, ani, week, setPola, setHari } = setup();
  assert.equal(setPola('u2', pola('s1'), today(), ani).code, 'FORBIDDEN');
  assert.equal(setHari('u2', SENIN, 's1', ani).code, 'FORBIDDEN');
  assert.equal(week(SENIN, ani).staf.length, 3);
  assert.equal(setPola('u2', pola('s1')).ok, true);
  assert.equal(setHari('u2', SENIN, 's2', own).ok, true);
});

test('pola berulang tiap minggu; jam mengikuti shift dan jam buka Jumat', () => {
  const { gas, week, setPola, staf } = setup();
  assert.equal(setPola('u2', pola('s3')).ok, true);
  for (const t of [SENIN, plus(SENIN, 70)]) {
    const h = staf(week(t), 'u2').hari;
    assert.deepEqual([h[0].kode, h[0].jam, h[4].kode, h[4].jam, h[6].kode, h[6].jam],
      ['s3', ['13:00', '21:00'], 'masuk', ['14:00', '17:00'], 'libur', null]);
  }
  assert.equal(rows(gas, 'PolaKerja')[0].diubah_oleh, 'Depan');
});

test('pola baru tidak mengubah jadwal sebelum tanggal mulainya', () => {
  const { gas, week, setPola, staf } = setup();
  setPola('u2', pola('s1'));
  const nanti = plus(SENIN, 7);
  setPola('u2', pola('s3'), nanti);
  assert.equal(staf(week(SENIN), 'u2').hari[0].kode, 's1');
  assert.equal(staf(week(nanti), 'u2').hari[0].kode, 's3');
  assert.deepEqual(staf(week(), 'u2').pola.map(x => x.mulai), [today(), nanti]);
  setPola('u2', pola('s2')); // mulai hari ini dan seterusnya: pola yang direncanakan ikut diganti
  assert.equal(staf(week(nanti), 'u2').hari[0].kode, 's2');
  assert.equal(rows(gas, 'PolaKerja').length, 1);
});

test('pola ditolak: shift tidak tersedia, hari kosong, tanggal lewat, akun di luar daftar; semua kosong = tanpa pola', () => {
  const { setPola, week, staf } = setup();
  assert.match(setPola('u2', pola('s1', { 0: 's3' })).error, /Ahad/);
  assert.match(setPola('u2', pola('s1', { 5: 's1' })).error, /Jumat/);
  assert.match(setPola('u2', pola('s1', { 3: '' })).error, /Rabu/);
  assert.match(setPola('u2', pola('s1', { 3: 'izin' })).error, /Rabu/);
  assert.match(setPola('u2', pola('s1'), '2020-01-06').error, /hari ini/);
  assert.match(setPola('own', pola('s1')).error, /tidak ditemukan/);
  assert.match(setPola('u2', undefined).error, /Senin|kosong/i);
  setPola('u2', pola('s1'));
  assert.equal(setPola('u2', { 0: '', 1: '', 2: '', 3: '', 4: '', 5: '', 6: '' }).ok, true);
  assert.equal(staf(week(), 'u2').hari[0].kode, '');
});

test('perubahan satu tanggal menimpa pola hanya hari itu; bisa dikembalikan ke pola', () => {
  const { gas, week, setPola, setHari, staf } = setup();
  setPola('u2', pola('s1'));
  assert.equal(setHari('u2', SENIN, 'izin', undefined, 'Acara keluarga').ok, true);
  let h = staf(week(), 'u2').hari;
  assert.deepEqual([h[0].kode, h[0].jam, h[0].ubah, h[0].catatan, h[0].oleh, h[1].kode, h[1].ubah], ['izin', null, true, 'Acara keluarga', 'Depan', 's1', false]);
  setHari('u2', SENIN, 's3');
  assert.equal(rows(gas, 'UbahKerja').length, 1);
  assert.equal(setHari('u2', SENIN, '').ok, true);
  h = staf(week(), 'u2').hari;
  assert.deepEqual([h[0].kode, h[0].ubah], ['s1', false]);
  assert.match(setHari('u2', '2020-01-06', 's1').error, /sudah lewat/);
  assert.match(setHari('u2', AHAD, 's3').error, /tidak tersedia/);
  assert.match(setHari('own', SENIN, 's1').error, /tidak ditemukan/);
});

test('booking hanya di jam kerja; sesi harus selesai sebelum shift berakhir', () => {
  const { setPola, setHari, book, day } = setup();
  setPola('u2', pola('s1'));
  assert.equal(book(0, SENIN, '16:00', 'Budi').ok, true);
  assert.match(book(1, SENIN, '17:00', 'Budi').error, /Budi bekerja pukul 09\.00–17\.00/);
  assert.match(book(1, AHAD, '09:00', 'Budi').error, /Budi libur/);
  assert.equal(book(1, SENIN, '20:00', 'Ani').ok, true); // belum diisi: sepanjang jam buka
  setHari('u2', SENIN, 'sakit');
  assert.match(book(2, SENIN, '10:00', 'Budi').error, /Budi sakit/);
  const x = day(SENIN);
  assert.deepEqual(x.terapisLibur, ['Budi']);
  assert.deepEqual(x.terapisKerja.Budi, { kode: 'sakit', jam: null, kunci: false });
  assert.deepEqual(day(plus(SENIN, 1)).terapisKerja.Budi, { kode: 's1', jam: ['09:00', '17:00'], kunci: false });
});

test('booking lama tidak dibatalkan, tetapi masuk daftar bentrok', () => {
  const { gas, week, setPola, setHari, book } = setup();
  book(0, SENIN, '18:00', 'Budi');
  book(1, SENIN, '10:00', 'Budi');
  assert.equal(setPola('u2', pola('s1')).terdampak, 1);
  assert.deepEqual(week(today()).bentrok.map(b => [b.nama_pasien, b.tanggal, b.jam, b.terapis]), [['Siti', SENIN, '18:00', 'Budi']]);
  assert.equal(setHari('u2', SENIN, 'libur').terdampak, 2);
  assert.deepEqual(rows(gas, 'Booking').map(b => b.status), ['Terjadwal', 'Terjadwal']);
});

test('tombol libur di Booking tampil di jadwal kerja, dan sebaliknya', () => {
  const { gas, week, setPola, setHari, day, libur, staf } = setup();
  setPola('u2', pola('s1'));
  setHari('u2', SENIN, 's3');
  libur(SENIN, 'Budi', true);
  assert.deepEqual([staf(week(), 'u2').hari[0].kode, staf(week(), 'u2').hari[0].ubah], ['libur', true]);
  libur(SENIN, 'Budi', false);
  assert.equal(staf(week(), 'u2').hari[0].kode, 's3'); // kembali ke perubahan sebelumnya
  libur(SENIN, 'Budi', true);
  setHari('u2', SENIN, 's2'); // diatur lagi dari jadwal kerja: tanda libur hilang
  assert.deepEqual(day(SENIN).terapisLibur, []);
  assert.equal(rows(gas, 'Libur').length, 0);
  setHari('u2', SENIN, 'izin');
  libur(SENIN, 'Budi', false);
  assert.equal(staf(week(), 'u2').hari[0].kode, 's1');
  // Libur menurut pola tidak bisa dibuka dari Booking karena shiftnya belum diketahui
  assert.equal(day(AHAD).terapisKerja.Budi.kunci, true);
  assert.match(libur(AHAD, 'Budi', false).error, /Jadwal Kerja/);
});

test('peringatan: shift bawaan tanpa terapis & jam buka tanpa admin', () => {
  const { adm, week, setPola } = setup();
  assert.deepEqual(week().hari.map(h => [h.tanpaTerapis.length, h.tanpaAdmin.length]), Array(7).fill([0, 0])); // belum ada yang diisi
  setPola('u2', pola('s1'));
  setPola(adm, pola('s2'));
  let h = week().hari;
  assert.deepEqual([h[0].tanpaTerapis, h[0].tanpaAdmin], [['s3'], [['09:00', '11:00'], ['19:00', '21:00']]]);
  assert.deepEqual([h[4].tanpaTerapis, h[4].tanpaAdmin], [[], []]);
  assert.deepEqual([h[6].tanpaTerapis, h[6].tanpaAdmin], [['s1', 's2'], [['09:00', '19:00']]]);
  setPola('u-ter', pola('s3', { 0: 's2' }));
  h = week().hari;
  assert.deepEqual([h[0].tanpaTerapis, h[6].tanpaTerapis], [[], ['s1']]);
});

test('libur klinik: tidak ada peringatan dan tidak bisa diubah per staf', () => {
  const { own, week, setPola, setHari, libur, staf } = setup();
  setPola('u2', pola('s1'));
  libur(SENIN, '', true, own);
  const w = week();
  assert.deepEqual([w.hari[0].buka, w.hari[0].tanpaTerapis, staf(w, 'u2').hari[0].kode], [null, [], 'tutup']);
  assert.match(setHari('u2', SENIN, 's1').error, /libur/);
});

test('akun nonaktif hilang dari jadwal; nama kembar tidak saling memblokir', () => {
  const { gas, own, week, setPola, book } = setup();
  gas.post({ action: 'update_user', token: own, id: 'u2', data: { nama: 'Ani' } });
  setPola('u2', pola('s1'));
  assert.equal(book(0, SENIN, '20:00', 'Ani').ok, true); // Ani yang lain belum diisi polanya
  gas.post({ action: 'update_user', token: own, id: 'u2', data: { aktif: false } });
  assert.deepEqual(week().staf.map(s => s.id === 'u2'), [false, false]);
});

// ---------------- Fungsi murni app.js ----------------
const app = (() => {
  const vm = require('node:vm');
  const ctx = { console, document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
  vm.createContext(ctx);
  vm.runInContext(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'app.js'), 'utf8'), ctx);
  return ctx;
})();
const plain = x => JSON.parse(JSON.stringify(x));

test('jam shift di app.js sama dengan Code.gs', () => {
  const code = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'backend', 'Code.gs'), 'utf8');
  const def = /const SHIFT_KERJA = (\{.*\});/.exec(code)[1];
  assert.deepEqual(plain(app.SHIFT_KERJA), Function(`return ${def}`)());
});

test('alasan terapis di formulir booking', () => {
  const day = { terapisLibur: ['Ani'], terapisKerja: { Ani: { kode: 'izin', jam: null }, Budi: { kode: 's1', jam: ['09:00', '17:00'] }, Cici: { kode: '', jam: null } } };
  assert.equal(app.terapisOffReason(day, 'Ani', '10:00'), 'izin');
  assert.equal(app.terapisOffReason(day, 'Budi', '16:00'), '');
  assert.equal(app.terapisOffReason(day, 'Budi', '17:00'), 'bekerja 09.00–17.00');
  assert.equal(app.terapisOffReason(day, 'Cici', '20:00'), '');
  assert.equal(app.terapisOffReason({ terapisLibur: ['Ani'] }, 'Ani', '10:00'), 'libur'); // Code.gs lama
});

test('shift bawaan terapis di urutan pertama; admin urut biasa', () => {
  const h = setup().week().hari;
  assert.deepEqual(plain(app.shiftOptions(h[0], 'terapis')).map(o => o.kode), ['s1', 's3', 's2']);
  assert.deepEqual(plain(app.shiftOptions(h[0], 'admin')).map(o => o.kode), ['s1', 's2', 's3']);
  assert.deepEqual(plain(app.shiftOptions(h[4], 'terapis')), [{ kode: 'masuk', label: 'Masuk (14.00–17.00)' }]);
});

test('peringatan & cetak: teks jelas, nama di-escape', () => {
  const { gas, own, adm, week, setPola } = setup();
  gas.post({ action: 'update_user', token: own, id: 'u2', data: { nama: '<b>Budi</b>' } });
  setPola('u2', pola('s1'));
  setPola(adm, pola('s2'));
  const w = week();
  const warn = plain(app.kerjaWarnings(w));
  assert.match(warn[0], /^Senin.*belum ada terapis Shift 3; admin pukul 09\.00–11\.00 dan 19\.00–21\.00$/);
  const html = app.kerjaPrintHtml(w);
  assert.ok(html.includes('&lt;b&gt;Budi') && !html.includes('<b>Budi'));
  assert.match(html, /A4 landscape/);
});
