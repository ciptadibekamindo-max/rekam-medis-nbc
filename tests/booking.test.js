// Booking & jadwal terapi (sheet Booking & Libur)
process.env.TZ = 'Asia/Jakarta';
const test = require('node:test');
const assert = require('node:assert/strict');
const { userRow, withUsers, login, rowObj } = require('./user-helpers');

const rows = (gas, name) => (gas.sheet(name) || []).slice(1).map(r => rowObj(gas.sheet(name)[0], r));
const iso = d => d.toISOString().slice(0, 10);
const today = () => iso(new Date());
// Tanggal pada hari tertentu (0 = Ahad), minimal seminggu lagi
function next(weekday) {
  const d = new Date(Date.now() + 7 * 864e5);
  while (d.getUTCDay() !== weekday) d.setUTCDate(d.getUTCDate() + 1);
  return iso(d);
}
const SENIN = next(1), JUMAT = next(5), AHAD = next(0);

function setup() {
  const gas = withUsers(g => [
    userRow(g, { nama: 'Ani' }),
    userRow(g, { id: 'u2', nama: 'Budi', username: 'budi', pin: '222222', pin_salt: 's2' }),
    userRow(g, { id: 'own', nama: 'Pemilik', username: 'own', pin: '333333', pin_salt: 's3', role: 'administrator', tampil_terapis: false })
  ]);
  const own = login(gas, 'own', '333333').data.token;
  gas.post({ action: 'create_user', token: own, data: { nama: 'Depan', username: 'depan', pin: '444444', role: 'admin' } });
  const depan = login(gas, 'depan', '444444').data.token;
  const p = ['Siti', 'Ahmad', 'Rina', 'Umar', 'Dedi'].map((nama, i) =>
    gas.post({ action: 'create_patient', token: own, data: { nama, no_wa: `081111111${i}` } }).data);
  const book = (i, tanggal, jam, terapis = '', extra = {}) => gas.post({ action: 'save_booking', token: depan,
    data: { patient_id: p[i] && p[i].id, tanggal, jam, terapis }, ...extra });
  const set = (b, to, token = depan) => gas.post({ action: 'set_booking_status', token, id: b.id, from: b.status, to });
  const day = (tanggal = '') => gas.get({ action: 'list_bookings', token: depan, tanggal }).data;
  // Ganti tanggal/jam booking langsung di sheet (mis. untuk menguji hari ini / waktu lewat)
  const force = (id, fields) => { const s = gas.sheet('Booking'); const r = s.find(x => x[0] === id); Object.entries(fields).forEach(([k, v]) => { r[s[0].indexOf(k)] = v; }); };
  return { gas, own, depan, p, book, set, day, force };
}

test('slot per hari sesuai jam buka', () => {
  const { day } = setup();
  const s = t => { const x = day(t).slots; return [x[0], x[x.length - 1], x.length]; };
  assert.deepEqual(s(SENIN), ['09:00', '20:00', 12]);
  assert.deepEqual(s(JUMAT), ['14:00', '16:00', 3]);
  assert.deepEqual(s(AHAD), ['09:00', '18:00', 10]);
});

test('booking tersimpan sebagai Terjadwal; petugas & riwayat tercatat; RM tidak tersentuh', () => {
  const { gas, book, day, p } = setup();
  const res = book(0, SENIN, '09:00', 'Ani');
  assert.equal(res.ok, true, res.error);
  const r = rows(gas, 'Booking')[0];
  assert.deepEqual([r.status, r.nama_pasien, r.no_rm, r.terapis, r.dibuat_oleh], ['Terjadwal', 'Siti', p[0].no_rm, 'Ani', 'Depan']);
  assert.match(r.riwayat, /Depan: Terjadwal$/);
  assert.equal(day(SENIN).bookings.length, 1);
  assert.equal(rows(gas, 'RekamMedis').length, 0);
});

test('ditolak: terapis bentrok, ruangan penuh, di luar jam, lewat, pasien dobel, data kosong', () => {
  const { book } = setup();
  assert.equal(book(0, SENIN, '09:00', 'Ani').ok, true);
  assert.match(book(1, SENIN, '09:00', 'Ani').error, /Ani sudah punya pasien pukul 09\.00/);
  assert.match(book(0, SENIN, '09:00', 'Budi').error, /sudah punya booking pukul 09\.00/);
  assert.equal(book(1, SENIN, '09:00', 'Budi').ok, true);
  assert.equal(book(2, SENIN, '09:00').ok, true);
  assert.equal(book(3, SENIN, '09:00').ok, true); // "belum ditentukan" boleh lebih dari satu
  assert.match(book(4, SENIN, '09:00').error, /penuh \(4 ruangan\)/);
  assert.match(book(4, JUMAT, '13:00').error, /di luar jam buka/);
  assert.match(book(4, SENIN, '21:00').error, /di luar jam buka/);
  assert.match(book(4, '2020-01-06', '09:00').error, /sudah lewat/);
  assert.match(book(4, SENIN, '10:00', 'Orang Lain').error, /tidak ada di daftar/);
  assert.match(book(9, SENIN, '10:00').error, /Pilih pasien/);
  assert.match(book(4, SENIN, '').error, /Pilih jam/);
});

test('Konfirmasi, Batal mengosongkan slot, dikembalikan hanya bila masih muat', () => {
  const { book, set } = setup();
  let b = set(book(0, SENIN, '09:00', 'Ani').data, 'Terkonfirmasi').data;
  assert.equal(b.status, 'Terkonfirmasi');
  b = set(b, 'Batal').data;
  const other = book(1, SENIN, '09:00', 'Ani');
  assert.equal(other.ok, true);
  assert.match(set(b, 'Terjadwal').error, /Ani sudah punya pasien/);
  set(other.data, 'Batal');
  assert.equal(set(b, 'Terjadwal').ok, true);
  assert.equal(set(b, 'Terjadwal').code, 'CONFLICT'); // status yang dilihat sudah usang
});

test('pindah waktu: booking baru Terjadwal, yang lama Ubah Jadwal dan slotnya kosong', () => {
  const { gas, depan, book, day } = setup();
  const b = book(0, SENIN, '09:00', 'Ani').data;
  const move = (jam, terapis = 'Ani') => gas.post({ action: 'save_booking', token: depan, from_id: b.id, data: { tanggal: SENIN, jam, terapis } });
  const n = move('10:00');
  assert.equal(n.ok, true, n.error);
  const all = rows(gas, 'Booking');
  assert.deepEqual(all.map(x => x.status), ['Ubah Jadwal', 'Terjadwal']);
  assert.deepEqual([all[0].pindah_ke, all[1].pindah_dari, all[1].nama_pasien], [n.data.id, b.id, 'Siti']);
  assert.equal(book(1, SENIN, '09:00', 'Ani').ok, true);
  assert.equal(move('11:00').code, 'CONFLICT'); // sudah dipindah
  assert.equal(day(SENIN).jadwalUlang.length, 0);
});

test('Ubah Jadwal tanpa waktu baru masuk daftar jadwal ulang sampai dipilihkan waktu', () => {
  const { gas, depan, book, set, day } = setup();
  const b = book(0, SENIN, '09:00').data;
  set(b, 'Ubah Jadwal');
  assert.deepEqual(day().jadwalUlang.map(x => x.nama_pasien), ['Siti']);
  assert.equal(gas.post({ action: 'save_booking', token: depan, from_id: b.id, data: { tanggal: JUMAT, jam: '14:00' } }).ok, true);
  assert.equal(day().jadwalUlang.length, 0);
});

test('Datang: hanya di hari booking, masuk antrean dengan terapisnya; salah tekan bisa dikembalikan', () => {
  const { gas, own, book, set, day, force } = setup();
  const b = book(0, SENIN, '09:00', 'Ani').data;
  assert.match(set(b, 'Datang').error, /pada hari booking/);
  force(b.id, { tanggal: today() });
  const res = set(b, 'Datang');
  assert.equal(res.ok, true, res.error);
  const v = rows(gas, 'Kunjungan')[0];
  assert.deepEqual([v.nama_pasien, v.status, v.terapis, v.oleh_registrasi, v.id], ['Siti', 'registrasi', 'Ani', 'Depan', res.data.visit_id]);
  assert.match(set(res.data, 'Terjadwal').error, /masih ada di antrean/);
  gas.post({ action: 'delete_visit', token: own, id: v.id });
  assert.equal(day().bookings[0].antrean_ada, false);
});

test('"+ Pasien Datang" ikut menandai booking hari ini; Datang menautkan antrean yang sudah ada', () => {
  const { gas, depan, p, book, set, force } = setup();
  const a = book(0, SENIN, '09:00', 'Budi').data, b = book(1, SENIN, '10:00').data;
  force(a.id, { tanggal: today() });
  const v = gas.post({ action: 'create_visit', token: depan, patient_id: p[0].id }).data;
  assert.equal(v.terapis, 'Budi');
  assert.deepEqual([rows(gas, 'Booking')[0].status, rows(gas, 'Booking')[0].visit_id], ['Datang', v.id]);
  const v2 = gas.post({ action: 'create_visit', token: depan, patient_id: p[1].id }).data;
  force(b.id, { tanggal: today() });
  assert.equal(set(b, 'Datang').data.visit_id, v2.id);
  assert.equal(rows(gas, 'Kunjungan').length, 2);
});

test('RM hari ini tanpa kartu antrean ikut menandai booking hari itu Datang', () => {
  const { gas, depan, p, book, force } = setup();
  force(book(0, SENIN, '09:00', 'Budi').data.id, { tanggal: today() });
  const rec = gas.post({ action: 'create_record', token: depan,
    data: { patient_id: p[0].id, no_rm: p[0].no_rm, nama_pasien: 'Siti', keluhan_utama: 'Pegal', terapis: 'Budi', tanggal_kunjungan: today() } });
  assert.equal(rec.antrean, 'masuk');
  const v = rows(gas, 'Kunjungan')[0];
  assert.deepEqual([v.record_id, v.terapis], [rec.data.id, 'Budi']);
  assert.deepEqual([rows(gas, 'Booking')[0].status, rows(gas, 'Booking')[0].visit_id], ['Datang', v.id]);
});

test('Tidak datang hanya setelah waktunya; booking lama yang belum diperbarui diingatkan', () => {
  const { book, set, day, force } = setup();
  const b = book(0, SENIN, '09:00').data;
  assert.match(set(b, 'Tidak datang').error, /belum tiba/);
  force(b.id, { tanggal: '2026-01-05' });
  assert.equal(day().terlewat.length, 1);
  const done = set(b, 'Tidak datang');
  assert.equal(done.ok, true);
  assert.equal(day().terlewat.length, 0);
  assert.match(set(done.data, 'Terjadwal').error, /sudah lewat/);
});

test('ubah terapis/tindakan tanpa mengganti waktu', () => {
  const { gas, depan, book } = setup();
  const b = book(0, SENIN, '09:00').data;
  book(1, SENIN, '09:00', 'Ani');
  const edit = data => gas.post({ action: 'save_booking', token: depan, id: b.id, data });
  assert.match(edit({ terapis: 'Ani' }).error, /Ani sudah punya pasien/);
  assert.equal(edit({ terapis: 'Budi', tindakan: 'Gurah', tanggal: JUMAT, jam: '14:00' }).ok, true);
  const r = rows(gas, 'Booking')[0];
  assert.deepEqual([r.terapis, r.tindakan, r.tanggal, r.jam], ['Budi', 'Gurah', SENIN, '09:00']);
});

test('keluhan utama tersimpan, ikut saat diubah/dipindah, dan tidak hilang oleh halaman versi lama', () => {
  const { gas, depan, p } = setup();
  const post = (data, ref = {}) => gas.post({ action: 'save_booking', token: depan, data, ...ref });
  // Sheet Booking yang sudah ada sebelum kolom ini dibuat
  post({ patient_id: p[1].id, tanggal: SENIN, jam: '10:00' });
  const sheet = gas.sheet('Booking');
  assert.equal(sheet[0].pop(), 'keluhan_utama');
  sheet[1].pop();
  const b = post({ patient_id: p[0].id, tanggal: SENIN, jam: '09:00', keluhan_utama: ' Nyeri pinggang ' }).data;
  assert.equal(gas.sheet('Booking')[0].slice(-1)[0], 'keluhan_utama');
  const get = id => rows(gas, 'Booking').find(r => r.id === id).keluhan_utama;
  assert.equal(get(b.id), 'Nyeri pinggang');
  assert.equal(post({ tindakan: 'Gurah' }, { id: b.id }).ok, true);
  assert.equal(get(b.id), 'Nyeri pinggang');
  assert.equal(post({ keluhan_utama: 'Pusing' }, { id: b.id }).ok, true);
  assert.equal(get(b.id), 'Pusing');
  const baru = post({ tanggal: SENIN, jam: '11:00' }, { from_id: b.id }).data;
  assert.equal(get(baru.id), 'Pusing');
  assert.equal(post({ keluhan_utama: '' }, { id: baru.id }).ok, true);
  assert.equal(get(baru.id), '');
});

test('libur terapis & klinik', () => {
  const { gas, own, depan, book, day } = setup();
  book(0, SENIN, '09:00', 'Ani');
  const libur = (token, terapis, on = true) => gas.post({ action: 'set_libur', token, tanggal: SENIN, terapis, libur: on, keterangan: 'Cuti' });
  assert.equal(libur(depan, 'Ani').terdampak, 1);
  assert.deepEqual(day(SENIN).terapisLibur, ['Ani']);
  assert.match(book(1, SENIN, '10:00', 'Ani').error, /Ani libur/);
  assert.equal(libur(depan, 'Ani', false).ok, true);
  assert.equal(book(1, SENIN, '10:00', 'Ani').ok, true);
  assert.equal(libur(depan, '').code, 'FORBIDDEN');
  assert.equal(libur(own, '').terdampak, 2);
  assert.match(book(2, SENIN, '11:00').error, /Klinik libur.*Cuti/);
  assert.deepEqual([day(SENIN).slots, day(SENIN).tutup.keterangan, day().pengaturan.libur.length], [[], 'Cuti', 1]);
});

test('pengaturan jam & ruangan khusus Administrator', () => {
  const { gas, own, depan, book, day } = setup();
  const jam = { 0: null, 1: ['10:00', '12:30'], 2: null, 3: null, 4: null, 5: null, 6: null };
  const save = (token, data) => gas.post({ action: 'save_jadwal', token, data });
  assert.equal(save(depan, { jam, ruangan: 1 }).code, 'FORBIDDEN');
  assert.equal(save(own, { jam, ruangan: 0 }).ok, false);
  assert.equal(save(own, { jam: { 1: ['10:00', '10:30'] }, ruangan: 2 }).ok, false);
  assert.equal(save(own, { jam, ruangan: 1 }).ok, true);
  assert.deepEqual(day(SENIN).slots, ['10:00', '11:00']);
  assert.deepEqual(day(AHAD).slots, []);
  assert.equal(book(0, SENIN, '10:00').ok, true);
  assert.match(book(1, SENIN, '10:00').error, /penuh/);
});

test('belum ada jam: dari RM terbaru (sesi & kontrol), hilang setelah dibooking', () => {
  const { gas, own, p, book, day } = setup();
  const dates = Array.from({ length: 7 }, (_, i) => iso(new Date(Date.parse(SENIN) + (i - 2) * 864e5)));
  const rm = (i, data) => gas.post({ action: 'create_record', token: own, data: { patient_id: p[i].id, no_rm: p[i].no_rm,
    nama_pasien: p[i].nama, keluhan_utama: 'x', terapis: 'Ani', tanggal_kunjungan: '2026-12-01', ...data } });
  rm(0, { kategori_pasien: 'pengobatan', jumlah_sesi: 7, jadwal_sesi: dates.join(',') });
  rm(1, { jadwal_kontrol: SENIN });
  rm(2, { jadwal_kontrol: SENIN });
  rm(2, { jadwal_kontrol: JUMAT, tanggal_kunjungan: '2026-12-02' }); // kontrol diganti
  assert.deepEqual(day(SENIN).belumJam.map(x => [x.nama_pasien, x.alasan]), [['Ahmad', 'Kontrol'], ['Siti', 'Sesi 3 dari 7']]);
  book(0, SENIN, '09:00');
  assert.deepEqual(day(SENIN).belumJam.map(x => x.nama_pasien), ['Ahmad']);
});

test('tanpa hak atur booking hanya bisa melihat; nama pasien ikut diperbarui', () => {
  const { gas, own, p, book, day } = setup();
  book(0, SENIN, '09:00');
  gas.post({ action: 'update_level', token: own, id: 'terapis', data: { hak: ['lihat_booking'] } });
  const budi = login(gas, 'budi', '222222').data.token;
  assert.equal(gas.get({ action: 'list_bookings', token: budi, tanggal: SENIN }).data.bookings.length, 1);
  assert.equal(gas.post({ action: 'save_booking', token: budi, data: {} }).code, 'FORBIDDEN');
  assert.equal(gas.post({ action: 'set_booking_status', token: budi }).code, 'FORBIDDEN');
  gas.post({ action: 'update_patient', token: own, id: p[0].id, data: { nama: 'Siti Baru', no_wa: '0822' } });
  assert.equal(day(SENIN).bookings[0].nama_pasien, 'Siti Baru');
});

// ---- Dua booking pada hari yang sama ----
const KEDUA = { kedua: true };
// Dua booking Siti hari ini: 13.00 (Ani) dan 14.00 (Budi)
function duaHariIni(s) {
  const a = s.book(0, SENIN, '13:00', 'Ani').data, b = s.book(0, SENIN, '14:00', 'Budi', KEDUA).data;
  [a, b].forEach(x => s.force(x.id, { tanggal: today() }));
  return [a, b];
}
const isiKunjungan = (gas, id, o) => { const k = gas.sheet('Kunjungan'), r = k.find(x => x[0] === id); Object.entries(o).forEach(([f, v]) => { r[k[0].indexOf(f)] = v; }); };
const jamWib = jam => new Date(`${today()}T${jam}:00+07:00`).toISOString();

test('booking kedua pada hari yang sama: minta kepastian dulu, maksimal dua, jam harus berbeda', () => {
  const { gas, depan, p, book } = setup();
  const a = gas.post({ action: 'save_booking', token: depan, data: { patient_id: p[0].id, tanggal: SENIN, jam: '13:00', terapis: 'Ani', tindakan: 'Bekam Basah' } });
  assert.equal(a.ok, true);
  const tanya = book(0, SENIN, '14:00', 'Ani');
  assert.deepEqual([tanya.ok, tanya.code], [false, 'BOOKING_KEDUA']);
  assert.match(tanya.error, /Siti sudah punya booking pukul 13\.00 \(Bekam Basah\) pada tanggal ini\./);
  assert.equal(rows(gas, 'Booking').length, 1);
  assert.match(book(0, SENIN, '13:00', 'Budi', KEDUA).error, /sudah punya booking pukul 13\.00/);
  assert.equal(book(0, SENIN, '14:00', 'Ani', KEDUA).ok, true); // terapis yang sama boleh
  assert.match(book(0, SENIN, '15:00', '', KEDUA).error, /sudah punya 2 booking/);
  assert.equal(book(0, JUMAT, '14:00').ok, true); // hari lain tidak terpengaruh
});

test('booking kedua tetap tunduk pada terapis dan ruangan; pindah waktu ke hari yang sudah ada booking juga bertanya', () => {
  const { gas, depan, book } = setup();
  book(0, SENIN, '13:00', 'Ani');
  book(1, SENIN, '14:00', 'Budi');
  assert.match(book(0, SENIN, '14:00', 'Budi', KEDUA).error, /Budi sudah punya pasien pukul 14\.00/);
  const lain = book(0, JUMAT, '14:00').data;
  const pindah = extra => gas.post({ action: 'save_booking', token: depan, from_id: lain.id, data: { tanggal: SENIN, jam: '15:00' }, ...extra });
  assert.equal(pindah({}).code, 'BOOKING_KEDUA');
  assert.equal(pindah(KEDUA).ok, true);
});

test('Datang pada booking kedua ikut kartu antrean yang belum selesai', () => {
  const s = setup(), [a, b] = duaHariIni(s);
  const x = s.set(a, 'Datang'), y = s.set(b, 'Datang');
  assert.deepEqual([x.antrean, y.antrean], ['baru', 'ikut']);
  assert.equal(y.data.visit_id, x.data.visit_id);
  assert.equal(rows(s.gas, 'Kunjungan').length, 1);
});

test('Datang kedua: kartu yang selesai sebelum jamnya tidak dipakai lagi, yang selesai sesudahnya dipakai', () => {
  for (const [selesai, jumlah] of [['13:40', 2], ['14:50', 1]]) {
    const s = setup(), [a, b] = duaHariIni(s);
    const v = s.set(a, 'Datang').data.visit_id;
    isiKunjungan(s.gas, v, { status: 'selesai', jam_selesai: jamWib(selesai) });
    const y = s.set(b, 'Datang');
    assert.equal(y.ok, true, y.error);
    assert.equal(rows(s.gas, 'Kunjungan').length, jumlah, selesai);
    if (jumlah === 2) assert.equal(rows(s.gas, 'Kunjungan')[1].terapis, 'Budi');
  }
});

test('Datang yang salah tekan pada kartu bersama bisa dikembalikan tanpa menghapus antrean', () => {
  const s = setup(), [a, b] = duaHariIni(s);
  s.set(a, 'Datang');
  const y = s.set(b, 'Datang').data;
  assert.deepEqual(s.day().bookings.map(x => x.antrean_bersama), [true, true]);
  const z = s.set(y, 'Terjadwal');
  assert.equal(z.ok, true, z.error);
  assert.deepEqual(rows(s.gas, 'Booking').map(x => x.status), ['Datang', 'Terjadwal']);
  assert.equal(rows(s.gas, 'Kunjungan').length, 1);
  const x = s.day().bookings[0];
  assert.equal(x.antrean_bersama, false);
  assert.match(s.set(x, 'Terjadwal').error, /masih ada di antrean/);
});

test('"+ Pasien Datang" menandai booking yang sedang berjalan atau paling dekat, bukan yang jamnya sudah habis', () => {
  const ctx = require('./gas-harness').loadGas().ctx;
  const pilih = (jam, ...list) => ctx.bookingDatang_(list.map(j => ({ jam: j })), jam).jam;
  assert.equal(pilih('12:45', '14:00', '13:00'), '13:00');
  assert.equal(pilih('13:40', '13:00', '14:00'), '13:00');
  assert.equal(pilih('17:50', '09:00', '18:00'), '18:00');
  assert.equal(pilih('20:30', '09:00', '18:00'), '18:00');
  assert.equal(ctx.bookingDatang_([], '10:00'), undefined);
});
