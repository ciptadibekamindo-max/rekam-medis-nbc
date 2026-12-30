// CRM: pesan WhatsApp ke pasien (sheet Pesan & TemplatePesan)
process.env.TZ = 'Asia/Jakarta';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { userRow, withUsers, login, rowObj } = require('./user-helpers');

const HARI_INI = '2026-12-28'; // Senin
const BESOK = '2026-12-29';
const WA = { WA_API_URL: 'https://wa.example/send', WA_PROVIDER: 'woowa', WA_DEVICE_ID: 'dev-1' };
const rows = (gas, name) => (gas.sheet(name) || []).slice(1).map(r => rowObj(gas.sheet(name)[0], r));

function setup(props = WA) {
  const gas = withUsers(g => [
    userRow(g, { nama: 'Ani' }),
    userRow(g, { id: 'own', nama: 'Pemilik', username: 'own', pin: '333333', pin_salt: 's3', role: 'administrator', tampil_terapis: false })
  ], props);
  vm.runInContext(`todayWib_ = () => '${HARI_INI}'`, gas.ctx);
  gas.onFetch(() => ({ code: 200, body: 'Success' }));
  const isi = (name, konst, list) => {
    const head = JSON.parse(vm.runInContext(`JSON.stringify(${konst})`, gas.ctx));
    if (!gas.sheet(name)) gas.ctx.SpreadsheetApp.getActiveSpreadsheet().insertSheet(name);
    const s = gas.sheet(name);
    if (!s.length) s.push(head);
    list.forEach(o => s.push(head.map(h => o[h] ?? '')));
  };
  isi('Pasien', 'PATIENT_HEADERS', [
    { id: 'p1', no_rm: '000001', nama: 'Siti', no_wa: '0811111111', jenis_kelamin: 'P', tgl_lahir: '1990-01-01' },
    { id: 'p2', no_rm: '000002', nama: 'Ali', no_wa: '0822222222', jenis_kelamin: 'L', tgl_lahir: '2015-01-01' },
    { id: 'p3', no_rm: '000003', nama: 'Rina', no_wa: '' }
  ]);
  const booking = (id, patient_id, over = {}) => isi('Booking', 'BOOKING_HEADERS', [{ id, patient_id, created_at: `2026-12-01T00:00:00.00${id.slice(-1)}Z`,
    no_rm: `00000${patient_id.slice(1)}`, nama_pasien: 'Lama', tanggal: BESOK, jam: '10:00', status: 'Terjadwal', terapis: 'Ani', ...over }]);
  const own = login(gas, 'own', '333333').data.token;
  const get = (action, o = {}, token = own) => gas.get({ action, token, ...o });
  const post = (action, o = {}, token = own) => gas.post({ action, token, ...o });
  const kelompok = id => get('crm').data.kelompok.find(k => k.id === id).item;
  return { gas, own, isi, booking, get, post, kelompok };
}

test('pratinjau: data unik terisi, sapaan menurut data pasien, baris kosong hilang', () => {
  const { booking, get } = setup();
  booking('b1', 'p1');
  booking('b2', 'p2', { terapis: '', status: 'Terkonfirmasi' });
  const d = get('pesan', { booking_id: 'b1' }).data;
  assert.deepEqual([d.nama, d.no_rm, d.no_wa, d.pilihan.map(p => p.jenis)], ['Siti', '000001', '62811111111', ['terjadwal', 'pengingat']]);
  assert.match(d.pilihan[1].teks, /^Assalamu'alaikum Ibu \*Siti\* \(RM 000001\),\n\nMengingatkan jadwal terapi:\n\*Selasa, 29 Des 2026\* pukul \*10\.00\*\nTerapis: Ani\nKode: \*000001-2912\*/);
  const anak = get('pesan', { booking_id: 'b2' }).data.pilihan;
  assert.deepEqual(anak.map(p => p.jenis), ['konfirmasi', 'pengingat']);
  assert.match(anak[0].teks, /^Assalamu'alaikum \*Ali\*/);
  assert.doesNotMatch(anak[0].teks, /Terapis|\{|undefined/);
});

test('pindah waktu memuat jadwal lama; booking yang sudah datang tidak punya pesan', () => {
  const { booking, get } = setup();
  booking('b1', 'p1', { tanggal: HARI_INI, status: 'Ubah Jadwal', pindah_ke: 'b2' });
  booking('b2', 'p1', { pindah_dari: 'b1' });
  booking('b3', 'p2', { status: 'Datang' });
  assert.match(get('pesan', { booking_id: 'b2' }).data.pilihan[0].teks, /Jadwal lama: Senin, 28 Des 2026 pukul 10\.00/);
  assert.match(get('pesan', { booking_id: 'b3' }).error, /Tidak ada pesan/);
  assert.match(get('pesan', { booking_id: 'x' }).error, /tidak ditemukan/);
});

test('kirim: ke nomor dari data pasien, tercatat, tidak dobel tanpa persetujuan', () => {
  const { gas, booking, get, post, kelompok } = setup();
  booking('b1', 'p1');
  const teks = get('pesan', { booking_id: 'b1' }).data.pilihan[1].teks;
  const kirim = o => post('kirim_pesan', { booking_id: 'b1', jenis: 'pengingat', teks, target: '0899', ...o });
  assert.equal(kelompok('besok')[0].sudah, null);
  assert.deepEqual(kirim(), { ok: true, tercatat: true });
  assert.deepEqual(JSON.parse(gas.fetchCalls[0].opts.payload), { deviceId: 'dev-1', number: '62811111111', message: teks });
  const m = rows(gas, 'Pesan')[0];
  assert.deepEqual([m.nama_pasien, m.no_rm, m.jenis, m.status, m.teks, m.oleh, m.cara], ['Siti', '000001', 'pengingat', 'Terkirim', teks, 'Pemilik', 'Manual']);
  assert.equal(kelompok('besok')[0].sudah.status, 'Terkirim');
  assert.equal(kirim().code, 'SUDAH');
  assert.equal(gas.fetchCalls.length, 1);
  assert.equal(kirim({ ulang: true }).ok, true);
  assert.equal(get('pesan', { booking_id: 'b1' }).data.pilihan[1].terkirim.oleh, 'Pemilik');
});

test('nama dengan spasi ganda tetap bisa dikirimi pesan', () => {
  const { gas, booking, get, post } = setup();
  booking('b1', 'p1');
  gas.sheet('Pasien')[1][gas.sheet('Pasien')[0].indexOf('nama')] = 'Siti  Aminah ';
  const teks = get('pesan', { booking_id: 'b1' }).data.pilihan[0].teks;
  assert.match(teks, /\*Siti Aminah\*/);
  assert.equal(post('kirim_pesan', { booking_id: 'b1', jenis: 'terjadwal', teks }).ok, true);
});

test('ditolak: tanpa nama/No RM, kosong, terlalu panjang, jenis tidak cocok, tanpa nomor, WA belum diatur', () => {
  const { gas, booking, post } = setup();
  booking('b1', 'p1');
  booking('b3', 'p3');
  const kirim = (teks, o = {}) => post('kirim_pesan', { booking_id: 'b1', jenis: 'pengingat', teks, ...o });
  assert.match(kirim('Halo Siti').error, /No RM/);
  assert.match(kirim('Halo 000001').error, /Nama/);
  assert.match(kirim(' ').error, /wajib diisi/);
  assert.match(kirim(`Siti 000001 ${'x'.repeat(1500)}`).error, /maksimal/);
  assert.equal(kirim('Siti 000001', { jenis: 'batal' }).code, 'CONFLICT');
  assert.match(kirim('Rina 000003', { booking_id: 'b3' }).error, /belum diisi/);
  assert.equal(gas.fetchCalls.length, 0);
  const lain = setup({});
  lain.booking('b1', 'p1');
  assert.match(lain.post('kirim_pesan', { booking_id: 'b1', jenis: 'pengingat', teks: 'Siti 000001' }).error, /belum diatur/);
  assert.equal(rows(lain.gas, 'Pesan').length, 0);
});

test('gagal kirim: tercatat dengan sebabnya, muncul di daftar gagal, hilang setelah berhasil', () => {
  const { gas, booking, post, get, kelompok } = setup();
  booking('b1', 'p1', { tanggal: '2027-01-05' });
  gas.onFetch(() => ({ code: 200, body: 'device not found' }));
  const kirim = () => post('kirim_pesan', { booking_id: 'b1', jenis: 'terjadwal', teks: 'Siti 000001' });
  assert.equal(kirim().code, 'GAGAL');
  assert.match(get('riwayat_pesan').data[0].galat, /device not found/);
  assert.deepEqual(kelompok('gagal').map(i => [i.nama, i.jenis, i.booking_id]), [['Siti', 'terjadwal', 'b1']]);
  assert.match(kelompok('gagal')[0].gagal.galat, /device not found/);
  gas.onFetch(() => ({ code: 200, body: 'Success' }));
  assert.equal(kirim().ok, true);
  assert.equal(kelompok('gagal').length, 0);
});

test('perlu dihubungi: besok, sesi/kontrol tanpa booking, dan batal yang belum dijadwalkan ulang', () => {
  const { isi, booking, kelompok, get, post } = setup();
  booking('b1', 'p1');
  booking('b2', 'p1', { status: 'Terkonfirmasi', jam: '11:00' });
  isi('RekamMedis', 'RECORD_HEADERS', [{ id: 'r1', patient_id: 'p2', no_rm: '000002', nama_pasien: 'Ali', tanggal_kunjungan: '2026-12-20', kategori_pasien: 'pengobatan', jadwal_sesi: `2026-12-20,${BESOK}` },
    { id: 'r2', patient_id: 'p1', no_rm: '000001', nama_pasien: 'Siti', tanggal_kunjungan: '2026-12-20', jadwal_kontrol: BESOK }]);
  assert.deepEqual(kelompok('besok').map(i => i.booking_id), ['b1']);
  const s = kelompok('sesi');
  assert.deepEqual(s.map(i => [i.nama, i.info]), [['Ali', 'Selasa, 29 Des 2026 • Sesi 2 dari 2']]);
  const ref = { patient_id: 'p2', tanggal: BESOK };
  assert.match(get('pesan', ref).data.pilihan[0].teks, /Keterangan: Sesi 2 dari 2\nKode: \*000002-2912\*/);
  assert.equal(post('tandai_pesan', { ...ref, jenis: 'sesi' }).ok, true);
  assert.equal(kelompok('sesi')[0].sudah.status, 'Ditandai');
  assert.equal(get('pesan', { patient_id: 'p1', tanggal: BESOK }).ok, false); // sudah punya booking
  isi('Libur', 'LIBUR_HEADERS', [{ id: 'l1', tanggal: BESOK }]);
  assert.equal(kelompok('sesi').length, 0);
});

test('batal/tidak datang: hilang bila sudah punya jadwal lain, datang lagi, atau lebih dari 30 hari', () => {
  const s = setup();
  const lalu = { tanggal: '2026-12-20', jam_diubah: '2026-12-20T05:00:00.000Z' };
  s.booking('b1', 'p1', { ...lalu, status: 'Tidak datang' });
  s.booking('b2', 'p2', { ...lalu, status: 'Batal' });
  s.booking('b3', 'p3', { status: 'Batal', tanggal: '2026-11-01' });
  assert.deepEqual(s.kelompok('ulang').map(i => [i.nama, i.jenis]).sort(), [['Ali', 'batal'], ['Siti', 'tidak_datang']]);
  s.booking('b4', 'p1', { tanggal: '2027-01-03' });
  s.isi('Kunjungan', 'VISIT_HEADERS', [{ id: 'v1', patient_id: 'p2', tanggal: '2026-12-22', created_at: '2026-12-22T03:00:00.000Z', status: 'selesai' }]);
  assert.deepEqual(s.kelompok('ulang'), []);
});

test('template: kata unik wajib & dikenali, bisa dikembalikan ke bawaan', () => {
  const { gas, booking, get, post } = setup();
  booking('b1', 'p1');
  const simpan = (teks, jenis = 'pengingat') => post('save_template', { jenis, teks });
  assert.match(simpan('Halo {nama}').error, /wajib memuat/);
  assert.match(simpan('Halo {no_rm}').error, /wajib memuat/);
  assert.match(simpan('{nama} {no_rm} {keluhan}').error, /\{keluhan\} tidak tersedia/);
  assert.match(simpan('{nama} {no_rm} {jam}', 'sesi').error, /\{jam\} tidak tersedia/);
  assert.match(simpan('{nama} {no_rm}', 'toString').error, /tidak dikenali/);
  assert.equal(simpan('Halo {nama}, kode {kode}\r\n{terapis}').ok, true);
  assert.equal(simpan('Hai {nama}, kode {kode}').ok, true);
  assert.equal(rows(gas, 'TemplatePesan').length, 1);
  const teks = () => get('pesan', { booking_id: 'b1' }).data.pilihan[1].teks;
  assert.equal(teks(), 'Hai Siti, kode 000001-2912');
  assert.equal(get('template_pesan').data.find(t => t.jenis === 'pengingat').diubah.oleh, 'Pemilik');
  assert.equal(simpan('').ok, true);
  assert.match(teks(), /Mengingatkan jadwal/);
});

test('semua template bawaan lolos aturannya sendiri', () => {
  const { get, post } = setup();
  get('template_pesan').data.forEach(t => assert.equal(post('save_template', { jenis: t.jenis, teks: t.bawaan }).ok, true, t.jenis));
});

test('hak: CRM, kirim, dan template terpisah', () => {
  const { gas, own, booking, get, post } = setup();
  booking('b1', 'p1');
  const ani = login(gas, 'ani', '111111').data.token;
  assert.equal(get('crm', {}, ani).code, 'FORBIDDEN');
  assert.equal(get('riwayat_pesan', {}, ani).code, 'FORBIDDEN');
  assert.equal(get('pesan', { booking_id: 'b1' }, ani).ok, true); // kartu booking: cukup hak Kirim WhatsApp
  assert.equal(post('save_template', { jenis: 'batal', teks: '' }, ani).code, 'FORBIDDEN');
  const r = gas.post({ action: 'update_level', token: own, id: 'terapis', data: { hak: ['lihat_crm'] } });
  assert.deepEqual(r.data.hak, ['lihat_pasien', 'lihat_booking', 'lihat_crm']);
  assert.equal(get('crm', {}, ani).ok, true);
  assert.equal(post('kirim_pesan', { booking_id: 'b1', jenis: 'pengingat', teks: 'Siti 000001' }, ani).code, 'FORBIDDEN');
});

test('resume RM tercatat di riwayat tanpa isi medis; riwayat bisa dicari', () => {
  const { gas, post, get } = setup();
  const r = post('create_record', { sendWa: true, waMessage: 'RAHASIA', data: { patient_id: 'p1', no_rm: '000001', nama_pasien: 'Siti', no_wa: '0811111111', keluhan_utama: 'x', terapis: 'Ani' } });
  assert.equal(r.ok, true, r.error);
  post('notify_wa', { target: '0811111111', message: 'RAHASIA', recordId: r.data.id });
  const h = get('riwayat_pesan');
  assert.deepEqual(h.data.map(m => [m.judul, m.status, m.nama]), [['Resume terapi', 'Terkirim', 'Siti'], ['Resume terapi', 'Terkirim', 'Siti']]);
  assert.ok(!JSON.stringify(rows(gas, 'Pesan')).includes('RAHASIA'));
  assert.equal(get('riwayat_pesan', { q: 'ali' }).jumlah, 0);
  assert.equal(get('riwayat_pesan', { q: '000001' }).jumlah, 2);
});

// ---------------- Tampilan ----------------
function loadApp() {
  const app = { console, document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
  vm.createContext(app);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8') + '\n;globalThis.__x = { state, PESAN_CONTOH };', app);
  return app;
}

test('app.js: pengisi template sama dengan server; semua kata unik punya contoh', () => {
  const app = loadApp();
  const { gas, get } = setup();
  const data = app.__x.PESAN_CONTOH;
  get('template_pesan').data.forEach(t => {
    [data, { ...data, terapis: '', sapaan: '' }].forEach(d => assert.equal(app.isiTemplate(t.bawaan, d), gas.ctx.isiTemplate_(t.bawaan, d)));
    t.kata.forEach(k => assert.ok(data[k], k));
  });
});

test('app.js: isian di-escape; tombol mengikuti hak, nomor WA, dan status', () => {
  const app = loadApp();
  const i = { jenis: 'pengingat', nama: '<b>x', no_rm: '<i>', no_wa: '62811', info: '<u>', booking_id: '"b1', sudah: null, gagal: { jam: '', galat: '<s>' } };
  app.__x.state.user = { role: 'terapis', hak: ['lihat_crm', 'kirim_wa'] };
  const html = app.renderCrmItem(i);
  ['<b>', '<i>', '<u>', '<s>', 'data-id=""b1'].forEach(x => assert.ok(!html.includes(x), x));
  assert.match(html, /crm-pesan/);
  assert.doesNotMatch(app.renderCrmItem({ ...i, no_wa: '' }), /crm-pesan/);
  assert.ok(!app.renderRiwayatPesan({ nama: '<b>', no_rm: '<b>', judul: '<b>', jam: '', oleh: '<b>', status: '<b>', galat: '<b>', teks: '<b>' }).includes('<b>'));
  const day = { hariIni: HARI_INI, tanggal: BESOK, jamSekarang: '09:00' };
  const kartu = status => app.renderBookingCard({ id: 'b1', status, tanggal: BESOK, jam: '10:00', nama_pasien: 'x' }, day);
  assert.match(kartu('Terjadwal'), /pesan-buka/);
  assert.doesNotMatch(kartu('Datang'), /pesan-buka/);
  app.__x.state.user.hak = ['lihat_crm'];
  assert.doesNotMatch(app.renderCrmItem(i), /crm-pesan/);
  assert.doesNotMatch(kartu('Terjadwal'), /pesan-buka/);
});

test('peringatan perangkat WA terputus: dari server sampai tampilan, tanpa Device ID', () => {
  const { gas, booking, get, post } = setup({ ...WA, WA_DEVICE_ID_2: 'dev-2' });
  booking('b1', 'p1');
  const app = loadApp();
  const tampil = () => app.renderPerluDihubungi(get('crm').data);
  assert.doesNotMatch(tampil(), /role="alert"/);
  const mati = { code: 200, body: '{"success":false,"message":"Device id not connected"}' };
  gas.onFetch((url, o) => (JSON.parse(o.payload).deviceId === 'dev-1' ? mati : { code: 200, body: 'Success' }));
  const kirim = () => post('kirim_pesan', { booking_id: 'b1', jenis: 'pengingat', teks: 'Siti 000001', ulang: true });
  assert.equal(kirim().ok, true);
  assert.equal(rows(gas, 'Pesan').length, 1);
  assert.match(tampil(), /masih terkirim lewat perangkat lain[^]*Perangkat 1 sejak/);
  gas.onFetch(() => mati);
  assert.equal(kirim().code, 'GAGAL');
  assert.match(tampil(), /pesan tidak bisa terkirim/);
  assert.ok(!JSON.stringify(get('crm')).includes('dev-'));
  assert.equal(app.renderPerangkatWa(undefined), ''); // Code.gs lama
});
