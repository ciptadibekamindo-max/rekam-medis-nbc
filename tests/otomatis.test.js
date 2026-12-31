// CRM tahap 2: pesan WhatsApp otomatis (daftar tunggu di sheet Pesan, dikirim pemicu waktu)
process.env.TZ = 'Asia/Jakarta';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { userRow, withUsers, login, rowObj } = require('./user-helpers');

// Tanggal asli dipakai karena umur pesan dihitung dari jam sekarang
const geser = n => new Date(Date.now() + 7 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const HARI_INI = geser(0);
const BESOK = geser(1);
const LUSA = geser(2);
const MODE = { terjadwal: 'otomatis', pindah: 'otomatis', konfirmasi: 'manual', pengingat: 'otomatis', sesi: 'otomatis', batal: 'otomatis', tidak_datang: 'manual' };

function setup({ aktif = true, mode = {}, props = {} } = {}) {
  const gas = withUsers(g => [
    userRow(g, { nama: 'Ani' }),
    userRow(g, { id: 'own', nama: 'Pemilik', username: 'own', pin: '333333', pin_salt: 's3', role: 'administrator', tampil_terapis: false })
  ], { WA_API_URL: 'https://wa.example/send', WA_PROVIDER: 'woowa', WA_DEVICE_ID: 'dev-1',
    JADWAL_KLINIK: JSON.stringify({ ruangan: 4, jam: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(h => [h, ['09:00', '21:00']])) }), ...props });
  const set = kode => vm.runInContext(kode, gas.ctx);
  set(`todayWib_ = () => '${HARI_INI}'; jamWib_ = () => '10:00'`);
  gas.onFetch(() => ({ code: 200, body: 'Success' }));
  const isi = (name, konst, list) => {
    const head = JSON.parse(set(`JSON.stringify(${konst})`));
    if (!gas.sheet(name)) gas.ctx.SpreadsheetApp.getActiveSpreadsheet().insertSheet(name);
    const s = gas.sheet(name);
    if (!s.length) s.push(head);
    list.forEach(o => s.push(head.map(h => o[h] ?? '')));
  };
  isi('Pasien', 'PATIENT_HEADERS', [
    { id: 'p1', no_rm: '000001', nama: 'Siti', no_wa: '0811111111' },
    { id: 'p2', no_rm: '000002', nama: 'Ali', no_wa: '0822222222' },
    { id: 'p3', no_rm: '000003', nama: 'Rina', no_wa: '' }
  ]);
  const token = login(gas, 'own', '333333').data.token;
  const get = (action, o = {}) => gas.get({ action, token, ...o });
  const post = (action, o = {}) => gas.post({ action, token, ...o });
  const atur = (m = {}, on = true, jam = 16) => post('save_pesan_otomatis', { data: { aktif: on, jam, mode: { ...MODE, ...m } } });
  if (aktif) assert.equal(atur(mode).ok, true);
  const pesan = () => (gas.sheet('Pesan') || []).slice(1).map(r => rowObj(gas.sheet('Pesan')[0], r));
  return {
    gas, set, isi, get, post, atur, pesan,
    status: () => pesan().map(m => `${m.jenis}:${m.status}`),
    jam: j => set(`jamWib_ = () => '${j}'`),
    jalan: () => gas.ctx.jalankanPesanOtomatis(),
    buat: (patient_id = 'p1', o = {}) => post('save_booking', { data: { patient_id, tanggal: LUSA, jam: '10:00', terapis: 'Ani', ...o } }),
    ubah: (b, from, to) => post('set_booking_status', { id: b.id, from, to }),
    kirim: () => gas.fetchCalls.map(c => JSON.parse(c.opts.payload)),
    booking: (id, patient_id, o = {}) => isi('Booking', 'BOOKING_HEADERS', [{ id, patient_id, created_at: '2026-01-01T00:00:00.000Z', nama_pasien: 'x', tanggal: BESOK, jam: '10:00', status: 'Terjadwal', ...o }])
  };
}

test('bawaan mati: booking tidak menyiapkan pesan, pengirim tidak mengirim apa pun', () => {
  const s = setup({ aktif: false });
  assert.equal(s.buat().waOtomatis, false);
  s.jam('17:00');
  s.jalan();
  assert.equal(s.gas.fetchCalls.length, 0);
  assert.equal(s.pesan().length, 0);
  assert.ok(s.get('pesan_otomatis').data.jalan);
});

test('booking baru: menunggu dulu, dikirim pengirim, tercatat, tidak terulang', () => {
  const s = setup();
  assert.equal(s.buat().waOtomatis, true);
  assert.equal(s.gas.fetchCalls.length, 0);
  assert.deepEqual(s.status(), ['terjadwal:Menunggu']);
  s.jalan();
  s.jalan();
  assert.equal(s.kirim().length, 1);
  assert.equal(s.kirim()[0].number, '62811111111');
  assert.match(s.kirim()[0].message, /\*Siti\* \(RM 000001\)[^]*sudah kami catat/);
  const m = s.pesan()[0];
  assert.deepEqual([m.status, m.cara, m.oleh, m.teks, !!m.jam_kirim], ['Terkirim', 'Otomatis', 'Pemilik', s.kirim()[0].message, true]);
  assert.ok(s.gas.sleeps[0] >= 5000);
});

test('pindah waktu dan batal: masing-masing satu pesan', () => {
  const s = setup();
  const a = s.buat().data;
  s.jalan();
  const b = s.post('save_booking', { from_id: a.id, data: { tanggal: LUSA, jam: '12:00', terapis: 'Ani' } });
  assert.equal(b.waOtomatis, true);
  s.jalan();
  assert.match(s.kirim()[1].message, /Jadwal lama: .* pukul 10\.00[^]*12\.00/);
  assert.equal(s.ubah(b.data, 'Terjadwal', 'Batal').waOtomatis, true);
  s.jalan();
  assert.match(s.kirim()[2].message, /sudah dibatalkan/);
  assert.equal(s.kirim().length, 3);
});

test('salah tekan Batal lalu dikembalikan sebelum terkirim: pasien tidak menerima apa pun', () => {
  const s = setup();
  const b = s.buat().data;
  s.jalan();
  s.ubah(b, 'Terjadwal', 'Batal');
  assert.equal(s.ubah(b, 'Batal', 'Terjadwal').waOtomatis, false);
  s.jalan();
  assert.deepEqual(s.status(), ['terjadwal:Terkirim', 'batal:Dilewati']);
  // Bila kabar batal sudah terlanjur diterima, pasien diberi tahu lagi bahwa jadwalnya tetap
  s.ubah(b, 'Terjadwal', 'Batal');
  s.jalan();
  assert.equal(s.ubah(b, 'Batal', 'Terjadwal').waOtomatis, true);
  s.jalan();
  assert.equal(s.kirim().length, 3);
  assert.match(s.kirim()[2].message, /sudah kami catat/);
});

test('booking dibatalkan sebelum pasien diberi tahu: tidak ada pesan', () => {
  const s = setup();
  const b = s.buat().data;
  assert.equal(s.ubah(b, 'Terjadwal', 'Batal').waOtomatis, false);
  s.jalan();
  assert.deepEqual(s.status(), ['terjadwal:Dilewati']);
  assert.equal(s.kirim().length, 0);
});

test('manual & mati: tidak otomatis; mati juga tidak bisa dikirim manual', () => {
  const s = setup({ mode: { terjadwal: 'manual', konfirmasi: 'mati', pengingat: 'mati' } });
  const b = s.buat().data;
  assert.equal(s.pesan().length, 0);
  assert.deepEqual(s.get('pesan', { booking_id: b.id }).data.pilihan.map(p => p.jenis), ['terjadwal']);
  assert.match(s.post('kirim_pesan', { booking_id: b.id, jenis: 'pengingat', teks: 'Siti 000001' }).error, /dimatikan/);
  assert.equal(s.ubah(b, 'Terjadwal', 'Terkonfirmasi').waOtomatis, false);
  assert.match(s.get('pesan', { booking_id: b.id }).error, /dimatikan/);
});

test('tanpa nomor WA atau jadwal sudah lewat: tidak disiapkan', () => {
  const s = setup({ mode: { tidak_datang: 'otomatis' } });
  assert.equal(s.buat('p3').waOtomatis, false);
  s.booking('b1', 'p1', { tanggal: geser(-3) });
  assert.equal(s.ubah({ id: 'b1' }, 'Terjadwal', 'Batal').waOtomatis, false);
  s.booking('b2', 'p1', { tanggal: geser(-1) });
  assert.equal(s.ubah({ id: 'b2' }, 'Terjadwal', 'Tidak datang').waOtomatis, true);
});

test('pengingat: sekali sehari mulai jamnya, untuk booking dan sesi besok yang belum dihubungi', () => {
  const s = setup();
  s.booking('b1', 'p1');
  s.booking('b2', 'p3', { jam: '11:00' });
  s.booking('b3', 'p1', { tanggal: LUSA });
  s.isi('RekamMedis', 'RECORD_HEADERS', [{ id: 'r1', patient_id: 'p2', no_rm: '000002', nama_pasien: 'Ali', tanggal_kunjungan: geser(-5), jadwal_kontrol: BESOK }]);
  s.jam('15:59');
  s.jalan();
  assert.equal(s.kirim().length, 0);
  s.jam('16:03');
  s.jalan();
  assert.deepEqual(s.status(), ['pengingat:Terkirim', 'sesi:Terkirim']);
  assert.match(s.kirim()[0].message, /Balas \*YA\*/);
  assert.match(s.kirim()[1].message, /Keterangan: Kontrol/);
  s.jalan();
  s.atur(); // menyimpan ulang pengaturan tidak mengirim ulang
  s.jalan();
  assert.equal(s.kirim().length, 2);
  const besok = s.get('crm').data.kelompok[0].item;
  assert.equal(besok.find(i => i.booking_id === 'b1').sudah.oleh, 'pengirim otomatis');
});

test('pengingat dilewati: baru dapat pesan hari ini, baru dikonfirmasi hari ini, sudah ditandai, atau klinik libur', () => {
  const s = setup();
  s.buat('p1', { tanggal: BESOK });
  s.booking('b2', 'p2', { status: 'Terkonfirmasi', jam_diubah: `${HARI_INI}T03:00:00.000Z` });
  s.isi('Pasien', 'PATIENT_HEADERS', [{ id: 'p4', no_rm: '000004', nama: 'Budi', no_wa: '0844444444' }, { id: 'p5', no_rm: '000005', nama: 'Cici', no_wa: '0855555555' }]);
  s.booking('b4', 'p4', { jam: '13:00' });
  s.booking('b5', 'p5', { jam: '14:00', status: 'Terkonfirmasi', jam_diubah: `${geser(-4)}T03:00:00.000Z` });
  s.post('tandai_pesan', { booking_id: 'b4', jenis: 'pengingat' });
  s.jam('16:00');
  s.jalan();
  assert.deepEqual(s.kirim().map(k => k.number), ['62811111111', '62855555555']);
  assert.doesNotMatch(s.kirim()[0].message, /Mengingatkan/);

  const t = setup();
  t.booking('b1', 'p1');
  t.isi('Libur', 'LIBUR_HEADERS', [{ id: 'l1', tanggal: BESOK }]);
  t.jam('16:00');
  t.jalan();
  assert.equal(t.kirim().length, 0);
});

test('di luar pukul 07.00–21.00 pesan menunggu', () => {
  const s = setup();
  s.buat();
  ['21:00', '23:30', '06:59'].forEach(j => { s.jam(j); s.jalan(); });
  assert.equal(s.kirim().length, 0);
  s.jam('07:00');
  s.jalan();
  assert.equal(s.kirim().length, 1);
});

test('perangkat terputus: tetap menunggu lalu terkirim; galat lain tidak dicoba ulang otomatis', () => {
  const s = setup();
  s.buat('p1');
  s.buat('p2', { jam: '13:00' });
  s.gas.onFetch(() => ({ code: 200, body: '{"success":false,"message":"Device id not connected"}' }));
  s.jalan();
  assert.equal(s.kirim().length, 1); // berhenti, tidak mencoba semua pesan
  assert.deepEqual(s.status(), ['terjadwal:Menunggu', 'terjadwal:Menunggu']);
  s.gas.onFetch((u, o) => (JSON.parse(o.payload).number === '62811111111' ? { code: 504, body: 'timeout' } : { code: 200, body: 'Success' }));
  s.jalan();
  s.jalan();
  assert.deepEqual(s.status(), ['terjadwal:Gagal', 'terjadwal:Terkirim']);
  assert.equal(s.kirim().length, 3);
  assert.deepEqual(s.get('crm').data.kelompok.find(k => k.id === 'gagal').item.map(i => i.nama), ['Siti']);
});

test('petugas mengirim manual lebih dulu: pesan otomatis dilewati', () => {
  const s = setup();
  const b = s.buat().data;
  const kolom = s.gas.sheet('Pesan')[0].indexOf('created_at');
  s.gas.sheet('Pesan')[1][kolom] = new Date(Date.now() - 60000).toISOString();
  assert.equal(s.post('kirim_pesan', { booking_id: b.id, jenis: 'terjadwal', teks: 'Siti 000001' }).ok, true);
  s.jalan();
  assert.equal(s.kirim().length, 1);
  assert.deepEqual(s.status(), ['terjadwal:Dilewati', 'terjadwal:Terkirim']);
});

test('terhenti saat mengirim: tidak dikirim ulang otomatis; pesan lebih dari 24 jam dilewati', () => {
  const s = setup();
  const b = s.buat().data;
  const sheet = s.gas.sheet('Pesan');
  const ganti = (o, r = 1) => Object.entries(o).forEach(([k, v]) => { sheet[r][sheet[0].indexOf(k)] = v; });
  ganti({ status: 'Mengirim', jam_kirim: new Date().toISOString() });
  assert.match(s.post('kirim_pesan', { booking_id: b.id, jenis: 'terjadwal', teks: 'Siti 000001' }).error, /sedang dikirim/);
  ganti({ jam_kirim: new Date(Date.now() - 11 * 60000).toISOString() });
  s.buat('p2', { jam: '13:00' });
  ganti({ created_at: new Date(Date.now() - 25 * 3600e3).toISOString() }, 2);
  s.jalan();
  assert.deepEqual(s.status(), ['terjadwal:Gagal', 'terjadwal:Dilewati']);
  assert.equal(s.kirim().length, 0);
});

test('dimatikan: pesan yang menunggu dilewati, tidak muncul lagi saat dinyalakan', () => {
  const s = setup();
  s.buat();
  s.atur({}, false);
  s.jalan();
  s.atur();
  s.jalan();
  assert.equal(s.kirim().length, 0);
  assert.deepEqual(s.status(), ['terjadwal:Dilewati']);
});

test('kunci dilepas selama mengirim dan jeda', () => {
  const s = setup();
  s.buat();
  let pegang = 0;
  s.gas.ctx.LockService.getScriptLock = () => ({ waitLock() { pegang += 1; }, hasLock: () => pegang > 0, releaseLock() { pegang -= 1; } });
  let saatKirim = null;
  s.gas.onFetch(() => { saatKirim = pegang; return { code: 200, body: 'Success' }; });
  s.jalan();
  assert.equal(saatKirim, 0);
  assert.equal(pegang, 0);
});

test('booking tetap tersimpan walau penyiapan pesan gagal', () => {
  const s = setup();
  s.gas.ctx.console = { error() {} };
  s.set("tambahAntre_ = () => { throw new Error('rusak'); }");
  const r = s.buat();
  assert.deepEqual([r.ok, r.waOtomatis], [true, false]);
});

test('pengaturan: divalidasi, hanya untuk yang berhak', () => {
  const s = setup();
  assert.match(s.atur({}, true, 20).error, /08\.00 sampai 19\.00/);
  assert.match(s.atur({ batal: 'x' }).error, /Booking batal/);
  const ani = login(s.gas, 'ani', '111111').data.token;
  assert.equal(s.get('pesan_otomatis', { token: ani }).code, 'FORBIDDEN');
  assert.equal(s.post('save_pesan_otomatis', { token: ani, data: {} }).code, 'FORBIDDEN');
  const d = s.get('pesan_otomatis').data;
  assert.deepEqual([d.aktif, d.jam, d.mode, d.diubah.oleh, d.jenis.length], [true, 16, MODE, 'Pemilik', 7]);
});
