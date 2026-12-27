// Upah terapis freelance: jadwal bayar, tarif, pembayaran satu kali, dan peringatan.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { userRow, withUsers, login } = require('./user-helpers');

// 27 Des 2026 = Ahad (hari pertama modul dipakai); 29 = Selasa; 1 Jan 2027 = Jumat
const AHAD = '2026-12-27', SENIN = '2026-12-28', SELASA = '2026-12-29', RABU = '2026-12-30', JUMAT = '2027-01-01';

function setup(hari = SELASA) {
  const gas = withUsers(g => [
    userRow(g, { nama: 'Ani' }),
    userRow(g, { id: 'u2', nama: 'Budi', username: 'budi', pin_salt: 's2' }),
    userRow(g, { id: 'u3', nama: 'Tetap', username: 'tetap', pin_salt: 's3', jenis: 'tetap' }),
    userRow(g, { id: 'own', nama: 'Pemilik', username: 'own', pin_salt: 's4', role: 'administrator', jenis: 'tetap', tampil_terapis: false })
  ]);
  const own = login(gas, 'own', '111111').data.token;
  const jam = h => vm.runInContext(`todayWib_ = () => '${h}'`, gas.ctx);
  jam(hari);
  const isi = (name, konst, o) => {
    const head = JSON.parse(vm.runInContext(`JSON.stringify(${konst})`, gas.ctx));
    if (!gas.sheet(name)) gas.ctx.SpreadsheetApp.getActiveSpreadsheet().insertSheet(name);
    if (!gas.sheet(name).length) gas.sheet(name).push(head);
    gas.sheet(name).push(head.map(h => o[h] ?? ''));
  };
  let n = 0;
  // terapi('2026-12-27', 'Gurah:Ani', 'Ruqyah:Budi')
  const terapi = (tanggal, ...t) => {
    const o = typeof t[t.length - 1] === 'object' ? t.pop() : {};
    const id = String(++n);
    const [a, b] = t.map(x => x.split(':'));
    isi('RekamMedis', 'RECORD_HEADERS', { id: `r${id}`, no_rm: `00000${id}`, tanggal_kunjungan: tanggal, layanan: [a, b].filter(Boolean).map(x => x[0]).join(', '),
      terapis_tindakan_1: a[1], terapis_tindakan_2: b ? b[1] : '' });
    if (!o.tanpaAntrean) isi('Kunjungan', 'VISIT_HEADERS', { id: `v${id}`, tanggal, no_rm: `00000${id}`, record_id: `r${id}`, status: o.status || 'selesai' });
    return id;
  };
  const P = (action, o = {}, token = own) => gas.post({ action, token, ...o });
  const upah = (tanggal = '') => gas.get({ action: 'upah', token: own, tanggal }).data;
  const tarif = (isiTarif, user_id = '') => P('save_tarif', { user_id, tarif: isiTarif });
  const bayar = (nama, tgl, o = {}) => {
    const x = upah(tgl).belum.find(b => b.nama === nama) || { item: [], subtotal: 0, user_id: nama === 'Ani' ? 'u-ter' : 'u2' };
    return P('bayar_upah', { user_id: x.user_id, bayar: tgl, jumlah: x.item.length, subtotal: x.subtotal, cara: 'Tunai', ...o });
  };
  const ubah = (sheet, id, kolom, nilai) => { const s = gas.sheet(sheet); s.find(r => r[0] === id)[s[0].indexOf(kolom)] = nilai; };
  const ringkas = d => Object.fromEntries(d.belum.map(b => [b.nama, [b.item.length, b.subtotal]]));
  return { gas, own, jam, terapi, P, upah, tarif, bayar, ubah, ringkas };
}

test('Jumat–Senin dibayar Selasa, Selasa–Kamis dibayar Jumat', () => {
  const { gas } = setup();
  const kapan = d => vm.runInContext(`tglBayar_('${d}')`, gas.ctx);
  ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'].forEach(d => assert.equal(kapan(d), '2027-01-05', d));
  ['2027-01-05', '2027-01-06', '2027-01-07'].forEach(d => assert.equal(kapan(d), '2027-01-08', d));
  const p = d => JSON.parse(vm.runInContext(`JSON.stringify(periodeBayar_('${d}'))`, gas.ctx));
  assert.deepEqual(p('2027-01-05'), { mulai: '2027-01-01', akhir: '2027-01-04' });
  assert.deepEqual(p('2027-01-08'), { mulai: '2027-01-05', akhir: '2027-01-07' });
});

test('hanya tindakan freelance yang Selesai sejak hari mulai; tarif khusus mengalahkan tarif umum', () => {
  const s = setup();
  s.terapi('2026-12-26', 'Gurah:Ani');               // sebelum modul dipakai
  s.terapi(AHAD, 'Gurah:Ani', 'Ruqyah:Budi');
  s.terapi(SENIN, 'Gurah:Tetap', 'Gurah lama:Ani');
  s.terapi(SENIN, 'Gurah:Budi', { status: 'terapi' }); // belum Selesai
  s.terapi(SENIN, 'Gurah:Budi', { tanpaAntrean: true });
  s.terapi(SELASA, 'Gurah:Ani');                       // periode berikutnya
  s.tarif({ Gurah: 50000, Ruqyah: 40000 });
  s.tarif({ Ruqyah: 60000 }, 'u2');
  const d = s.upah();
  assert.deepEqual([d.bayar, d.mulai, d.akhir, d.sebelum, d.sesudah, d.bisaBayar], [SELASA, AHAD, SENIN, '', '', true]);
  assert.deepEqual(s.ringkas(d), { Ani: [2, 50000], Budi: [1, 60000] });
  assert.equal(d.belum[0].item[1].nominal, null);
  assert.deepEqual(d.belumSelesai.map(x => [x.nama, x.alasan]), [['Budi', 'Antrean belum ditekan Selesai'], ['Budi', 'RM tidak lewat antrean']]);
  assert.match(s.bayar('Ani', SELASA).error, /Tarif Gurah lama belum diisi/);
  assert.ok(!JSON.stringify(d).includes('pin_hash'));
});

test('dibayar satu kali; tarif baru tidak mengubah yang lama; yang terlambat menjadi susulan', () => {
  const s = setup();
  s.terapi(AHAD, 'Gurah:Ani');
  const telat = s.terapi(SENIN, 'Ruqyah:Ani', { status: 'terapi' });
  s.tarif({ Gurah: 50000, Ruqyah: 40000 });
  assert.equal(s.bayar('Ani', SELASA, { penyesuaian: 10000, keterangan: 'Transport' }).data.total, 60000);
  assert.equal(s.bayar('Ani', SELASA).code, 'CONFLICT');
  assert.equal(s.P('bayar_upah', { user_id: 'u-ter', bayar: SELASA, jumlah: 1, subtotal: 50000, cara: 'Tunai' }).code, 'CONFLICT');

  s.tarif({ Gurah: 75000 });
  s.ubah('Kunjungan', `v${telat}`, 'status', 'selesai');
  s.terapi(RABU, 'Gurah:Ani');
  const lama = s.upah(SELASA);
  assert.deepEqual(lama.belum, []);
  assert.deepEqual([lama.dibayar[0].subtotal, lama.dibayar[0].total, lama.dibayar[0].item[0].nominal], [50000, 60000, 50000]);
  s.jam(JUMAT);
  const baru = s.upah();
  assert.equal(baru.bayar, JUMAT);
  assert.deepEqual(baru.belum[0].item.map(i => [i.jenis, i.susulan]), [['Ruqyah', true], ['Gurah', false]]);
  assert.equal(baru.belum[0].subtotal, 115000);
  assert.equal(s.bayar('Ani', JUMAT).ok, true);
  assert.deepEqual(s.upah(JUMAT).belum, []);
});

test('yang terlewat terbuka lebih dulu dan ikut dibayar di hari bayar berikutnya', () => {
  const s = setup(RABU);
  s.tarif({ Gurah: 50000 });
  s.terapi(AHAD, 'Gurah:Ani');
  s.terapi(SELASA, 'Gurah:Ani');
  const d = s.upah();
  assert.deepEqual([d.bayar, d.lewat, d.sesudah], [SELASA, [SELASA], JUMAT]);
  assert.equal(s.upah(JUMAT).bisaBayar, false);
  assert.match(s.bayar('Ani', JUMAT).error, /paling cepat/);
  s.jam(JUMAT);
  assert.deepEqual(s.ringkas(s.upah(JUMAT)), { Ani: [2, 100000] });
  assert.equal(s.bayar('Ani', JUMAT).ok, true);
  assert.deepEqual(s.upah(SELASA).lewat, []);
});

test('pembatalan mengembalikan tindakan; catatannya tetap ada', () => {
  const s = setup();
  s.tarif({ Gurah: 50000 });
  s.terapi(AHAD, 'Gurah:Ani');
  const id = s.bayar('Ani', SELASA).data.id;
  assert.match(s.P('batal_upah', { id }).error, /alasan/);
  assert.equal(s.P('batal_upah', { id, alasan: 'Salah orang' }).ok, true);
  assert.equal(s.P('batal_upah', { id, alasan: 'lagi' }).code, 'CONFLICT');
  assert.deepEqual([s.ringkas(s.upah()), s.upah().dibayar], [{ Ani: [1, 50000] }, []]);
  assert.equal(s.bayar('Ani', SELASA).ok, true);
  assert.equal(s.gas.sheet('Upah').length, 3);
  assert.equal(s.upah().dibayar.length, 1);
});

test('isian pembayaran & tarif diperiksa; perubahan sesudah halaman dibuka ditolak', () => {
  const s = setup();
  s.tarif({ Gurah: 50000 });
  s.terapi(AHAD, 'Gurah:Ani');
  assert.match(s.bayar('Ani', SELASA, { cara: 'x' }).error, /cara bayar/);
  assert.match(s.bayar('Ani', SELASA, { penyesuaian: -1000 }).error, /keterangan/);
  assert.match(s.bayar('Ani', SELASA, { penyesuaian: -60000, keterangan: 'x' }).error, /melebihi/);
  assert.match(s.bayar('Ani', RABU).error, /Selasa atau Jumat/);
  assert.equal(s.bayar('Ani', SELASA, { subtotal: 1 }).code, 'CONFLICT');
  for (const n of [-1, 1.5, 'abc', 10000001]) assert.match(s.tarif({ Gurah: n }).error, /angka bulat/);
  assert.match(s.tarif({ Gurah: 1 }, 'u3').error, /tidak ditemukan/);
  s.tarif({ Gurah: 90000 }, 'u-ter');
  assert.equal(s.upah().belum[0].subtotal, 90000);
  s.tarif({ Gurah: '' }, 'u-ter');
  assert.equal(s.upah().belum[0].subtotal, 50000);
  s.tarif({ Gurah: 0 });
  assert.equal(s.bayar('Ani', SELASA).data.total, 0);
});

test('RM berubah setelah dibayar: diperingatkan, tindakan yang sama tidak dibayar lagi', () => {
  const s = setup();
  s.tarif({ Gurah: 50000 });
  const id = s.terapi(AHAD, 'Gurah:Ani');
  s.bayar('Ani', SELASA);
  assert.deepEqual(s.upah().berubah, []);
  s.ubah('RekamMedis', `r${id}`, 'terapis_tindakan_1', 'Budi');
  const d = s.upah();
  assert.deepEqual([d.belum, d.berubah.map(b => [b.nama, b.jenis])], [[], [['Ani', 'Gurah']]]);
});

test('ganti nama/jenis ditolak selama upah belum dibayar; nama yang tidak cocok diperingatkan', () => {
  const s = setup();
  s.tarif({ Gurah: 50000 });
  s.terapi(AHAD, 'Gurah:Ani', 'Gurah lain:Orang Lama');
  const edit = data => s.P('update_user', { id: 'u-ter', data });
  assert.match(edit({ nama: 'Ani Baru' }).error, /belum dibayar/);
  assert.match(edit({ jenis: 'tetap' }).error, /belum dibayar/);
  assert.equal(edit({ no_id: '01' }).ok, true);
  assert.deepEqual(s.upah().namaAsing, [['Orang Lama', 1]]);
  s.bayar('Ani', SELASA);
  assert.equal(edit({ nama: 'Ani Baru' }).ok, true);
  assert.deepEqual(s.upah().berubah, []);
});

test('terapis tetap yang menjadi freelance: tindakan sebelumnya tidak ditagihkan kecuali tanggalnya diisi', () => {
  const s = setup();
  s.tarif({ Gurah: 50000 });
  s.terapi(AHAD, 'Gurah:Tetap');
  s.terapi(SENIN, 'Gurah:Tetap');
  assert.equal(s.P('update_user', { id: 'u3', data: { jenis: 'freelance' } }).data.freelance_sejak, SELASA);
  assert.deepEqual(s.upah().belum, []);
  assert.equal(s.P('update_user', { id: 'u3', data: { freelance_sejak: SENIN } }).ok, true);
  assert.deepEqual(s.ringkas(s.upah()), { Tetap: [1, 50000] });
});

test('hak: bawaan hanya Administrator; membayar tidak otomatis boleh mengatur tarif', () => {
  const s = setup();
  const ani = login(s.gas, 'ani', '111111').data.token;
  const semua = () => [s.gas.get({ action: 'upah', token: ani }), ...['save_tarif', 'bayar_upah', 'batal_upah'].map(a => s.P(a, {}, ani))].map(r => r.code || '');
  assert.deepEqual(semua(), ['FORBIDDEN', 'FORBIDDEN', 'FORBIDDEN', 'FORBIDDEN']);
  s.P('update_level', { id: 'terapis', data: { hak: ['upah'] } });
  assert.deepEqual(semua(), ['', 'FORBIDDEN', '', '']);
});

// ---------------- Tampilan ----------------
function loadApp() {
  const fs = require('node:fs');
  const path = require('node:path');
  const context = vm.createContext({ console, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, document: { addEventListener() {} } });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8'), context);
  return context;
}

test('slip upah: A5, isian di-escape, tambahan dan potongan tertulis', () => {
  const app = loadApp();
  const b = { nama: '<b>Ani</b>', no_id: '<i>1', bayar: '2026-12-29', mulai: '2026-12-27', akhir: '2026-12-28', subtotal: 60000,
    penyesuaian: -5000, keterangan: '<u>Kasbon', total: 55000, cara: 'Tunai', dibayar_oleh: '<s>Own', jam_bayar: '2026-12-29 10:00:00',
    item: [{ tanggal: '2026-12-27', no_rm: '<a>', jenis: '<em>', nominal: 60000 }] };
  const html = app.slipUpahHtml(b);
  assert.match(html, /@page \{ size:A5 portrait/);
  for (const t of ['<b>', '<i>1', '<u>', '<s>', '<a>', '<em>']) assert.ok(!html.includes(t), t);
  assert.match(html, /Potongan: &lt;u&gt;Kasbon/);
  assert.match(html, /-Rp 5\.000/);
  assert.match(html, /Rp 55\.000/);
  assert.doesNotMatch(app.slipUpahHtml({ ...b, penyesuaian: 0 }), /Potongan|Tambahan/);
});

test('rupiah: tarif kosong tidak tampil sebagai nol', () => {
  const app = loadApp();
  assert.equal(app.rupiah(0), 'Rp 0');
  assert.equal(app.rupiah(1250000), 'Rp 1.250.000');
  assert.equal(app.rupiah(null), 'Tarif belum diisi');
  assert.match(app.upahRincian([{ tanggal: '2026-12-27', no_rm: '1', jenis: '<b>', nominal: null, susulan: true }]), /susulan[\s\S]*&lt;b&gt;[\s\S]*Tarif belum diisi/);
});
