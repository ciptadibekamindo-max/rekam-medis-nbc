// Pencarian cepat: daftar pasien di perangkat, server hanya mengirim yang berubah.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadGas } = require('./gas-harness');

const buat = (gas, nama, wa = '0811111111') => gas.post({ action: 'create_patient', token: 't', data: { nama, no_wa: wa } }).data;
const ambil = (gas, versi) => gas.get({ action: 'list_patients', token: 't', versi });
const nama = (res) => res.data.map(p => p.nama);

test('server: versi kosong mengirim semua; versi terbaru tidak mengirim ulang pasien', () => {
  const gas = loadGas();
  ['Ani', 'Budi'].forEach(n => buat(gas, n));
  const penuh = ambil(gas, '');
  assert.deepEqual(nama(penuh), ['Budi', 'Ani']);
  assert.ok(penuh.versi);
  assert.ok(!penuh.sebagian);
  const sama = ambil(gas, penuh.versi);
  assert.deepEqual([sama.sebagian, sama.data, sama.hapus, sama.total, sama.versi], [true, [], [], 2, penuh.versi]);
});

test('server: hanya pasien baru, diedit, dan dihapus yang dikirim', () => {
  const gas = loadGas();
  const [a, b, c] = ['Ani', 'Budi', 'Cici'].map(n => buat(gas, n));
  const { versi } = ambil(gas, '');
  const d = buat(gas, 'Dedi');
  assert.equal(gas.post({ action: 'update_patient', token: 't', id: a.id, data: { nama: 'Ani Baru', no_wa: '0811111111' } }).ok, true);
  assert.equal(gas.post({ action: 'delete_patient', token: 't', id: b.id }).ok, true);
  const res = ambil(gas, versi);
  assert.deepEqual(nama(res), ['Dedi', 'Ani Baru']);
  assert.deepEqual(res.data.map(p => p.no_rm), [d.no_rm, a.no_rm]);
  assert.deepEqual(res.hapus, [b.id]);
  assert.equal(res.total, 3);
  assert.deepEqual(ambil(gas, res.versi).data, []);
  assert.ok(c.id);
});

test('server: sheet lama tanpa catatan perubahan tetap bisa dicocokkan', () => {
  const gas = loadGas({ sheets: { Pasien: [['id', 'no_rm', 'nama', 'no_wa'], ['x', 7, 'Lama', '62811']] } });
  const { versi, data } = ambil(gas, '');
  assert.equal(data[0].no_rm, '000007');
  buat(gas, 'Baru');
  assert.deepEqual(nama(ambil(gas, versi)), ['Baru']);
});

test('server: versi tak dikenal, import banyak, atau catatan terlalu panjang → daftar penuh', () => {
  const gas = loadGas();
  buat(gas, 'Ani');
  const { versi } = ambil(gas, '');
  assert.ok(!ambil(gas, 'ngawur').sebagian);
  const rows = Array.from({ length: 150 }, (_, i) => ({ nama: `Impor ${i}`, no_wa: '' }));
  assert.equal(gas.post({ action: 'import_patients', token: 't', dryRun: false, rows }).data.counts.ok, 150);
  const res = ambil(gas, versi);
  assert.ok(!res.sebagian);
  assert.equal(res.data.length, 151);
  const awal = res.versi;
  for (let i = 0; i < 130; i++) buat(gas, `Satu ${i}`);
  assert.equal(ambil(gas, awal).sebagian, undefined);
  // Satu Script Property dibatasi 9 KB; id asli 36 huruf
  const log = JSON.parse(gas.props.PASIEN_LOG);
  assert.ok(log.length <= 100);
  assert.ok(log.length * (8 + 36 + 8) < 9000);
});

test('server: tanpa parameter versi tetap seperti dulu, dan hak akses tetap diperiksa', () => {
  const gas = loadGas();
  buat(gas, 'Ani'); buat(gas, 'Budi');
  const lama = gas.get({ action: 'list_patients', token: 't', q: 'bud' });
  assert.deepEqual(nama(lama), ['Budi']);
  assert.equal(lama.versi, undefined);
  assert.equal(gas.get({ action: 'list_patients', token: 'palsu', versi: '' }).code, 'AUTH');
  assert.equal(gas.get({ action: 'dashboard', token: 't' }).data.totalPasien, 2);
});

test('server: dashboard tidak membaca isi seluruh pasien', () => {
  const gas = loadGas();
  buat(gas, 'Ani');
  vm.runInContext("const asli_ = sheetToObjects_; sheetToObjects_ = (n, h) => { if (n === 'Pasien') throw new Error('terbaca'); return asli_(n, h); };", gas.ctx);
  assert.equal(gas.get({ action: 'dashboard', token: 't' }).data.totalPasien, 1);
});

// ---- Tampilan ----
function loadApp() {
  const ctx = { console, setTimeout: (f) => { ctx.tunda = f; return 1; }, clearTimeout: () => { ctx.tunda = null; },
    document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8'), ctx);
  vm.runInContext('renderPatients = () => {};', ctx);
  ctx.st = vm.runInContext('state', ctx);
  return ctx;
}
const P = (id, nama) => ({ id, nama, no_rm: `00000${id}`, no_wa: '62811' });
const daftar = (app) => Array.from(app.st.patients, p => p.nama);

function denganServer(app, jawab) {
  app.minta = [];
  app.apiGet = async (q) => { app.minta.push({ ...q }); return jawab(q, app.minta.length); };
}

test('layar: daftar penuh sekali, sesudahnya hanya perubahan', async () => {
  const app = loadApp();
  denganServer(app, (q, n) => n === 1 ? { ok: true, versi: 'a', data: [P(3, 'C'), P(2, 'B'), P(1, 'A')] }
    : { ok: true, sebagian: true, versi: 'b', total: 3, data: [P(4, 'D'), P(1, 'A2')], hapus: ['2'] });
  await app.segarkanPasien();
  await app.segarkanPasien();
  assert.deepEqual(daftar(app), ['D', 'C', 'A2']);
  assert.deepEqual(app.minta.map(m => m.versi), ['', 'a']);
  assert.equal(app.st.pasienVersi, 'b');
});

test('layar: jumlah berbeda (sheet diubah manual) → muat ulang penuh', async () => {
  const app = loadApp();
  denganServer(app, (q, n) => n === 2 ? { ok: true, sebagian: true, versi: 'a', total: 2, data: [], hapus: [] }
    : { ok: true, versi: 'a', data: n === 1 ? [P(1, 'A')] : [P(2, 'B'), P(1, 'A')] });
  await app.segarkanPasien();
  await app.segarkanPasien();
  assert.deepEqual(daftar(app), ['B', 'A']);
  assert.equal(app.minta.length, 3);
});

test('layar: server lama tanpa versi tetap bisa mencari', async () => {
  const app = loadApp();
  denganServer(app, (q) => ({ ok: true, data: q.q ? [P(9, 'Baru')] : [P(1, 'A')] }));
  await app.segarkanPasien();
  await app.segarkanPasien('baru');
  assert.deepEqual(daftar(app), ['A', 'Baru']);
});

test('layar: jawaban yang datang setelah keluar tidak dipakai', async () => {
  const app = loadApp();
  let lepas;
  denganServer(app, () => new Promise(r => { lepas = r; }));
  const jalan = app.segarkanPasien();
  app.lupakanPasien();
  lepas({ ok: true, versi: 'a', data: [P(1, 'Rahasia')] });
  await jalan;
  assert.deepEqual(daftar(app), []);
  assert.equal(app.st.pasienSiap, false);
});

test('layar: hasil langsung tampil sebelum server menjawab; ketikan lama tidak menimpa', async () => {
  const app = loadApp();
  denganServer(app, () => ({ ok: true, versi: 'a', data: [P(1, 'Ani'), P(2, 'Budi')] }));
  await app.segarkanPasien();
  const lihat = [];
  const tampil = (h, menunggu) => lihat.push([h.map(p => p.nama).join(), menunggu]);
  app.cariPasien('uji', 'an', tampil);
  assert.deepEqual(lihat, [['Ani', true]]);
  assert.equal(app.minta.length, 1);
  const lama = app.tunda;
  app.cariPasien('uji', 'bud', tampil);
  const baru = app.tunda;
  await lama();
  await baru();
  assert.deepEqual(lihat, [['Ani', true], ['Budi', true], ['Budi', false]]);
});

test('layar: gagal terhubung memakai hasil di perangkat; galat hanya bila kosong', async () => {
  const app = loadApp();
  denganServer(app, (q, n) => { if (n > 1) throw new Error('putus'); return { ok: true, versi: 'a', data: [P(1, 'Ani')] }; });
  await app.segarkanPasien();
  const lihat = [];
  const tampil = (h, menunggu, galat) => lihat.push([h.length, menunggu, galat]);
  app.cariPasien('uji', 'ani', tampil); await app.tunda();
  app.cariPasien('uji', 'zzz', tampil); await app.tunda();
  assert.deepEqual(lihat.filter(x => !x[1]), [[1, false, ''], [0, false, 'putus']]);
});
