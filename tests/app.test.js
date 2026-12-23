// Uji fungsi murni di app.js (dimuat di vm dengan stub browser minimal).
process.env.TZ = 'Asia/Jakarta';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadApp() {
  const ctx = {
    console,
    document: { addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {} }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8'), ctx, { filename: 'app.js' });
  return ctx;
}

const app = loadApp();

test('toInputDate mengubah ISO UTC dari Sheets ke tanggal lokal WIB', () => {
  assert.equal(app.toInputDate('2026-12-22T17:00:00.000Z'), '2026-12-23');
});

test('toInputDate membiarkan format yyyy-MM-dd apa adanya', () => {
  assert.equal(app.toInputDate('2026-05-01'), '2026-05-01');
});

test('toInputDate nilai kosong/tidak valid → string kosong', () => {
  assert.equal(app.toInputDate(''), '');
  assert.equal(app.toInputDate(null), '');
  assert.equal(app.toInputDate(undefined), '');
  assert.equal(app.toInputDate('bukan tanggal'), '');
});

// ---------------- labStatus ----------------
const cases = [
  // [kind, value, opts, expected]
  ['gula', '69', { jenis: 'sewaktu' }, 'rendah'],
  ['gula', '70', { jenis: 'sewaktu' }, 'normal'],
  ['gula', '199', { jenis: 'sewaktu' }, 'normal'],
  ['gula', '200', { jenis: 'sewaktu' }, 'tinggi'],
  ['gula', '99', { jenis: 'puasa' }, 'normal'],
  ['gula', '100', { jenis: 'puasa' }, 'batas'],
  ['gula', '125', { jenis: 'puasa' }, 'batas'],
  ['gula', '126', { jenis: 'puasa' }, 'tinggi'],
  ['gula', '69', { jenis: 'puasa' }, 'rendah'],
  ['gula', '139', { jenis: '2jpp' }, 'normal'],
  ['gula', '140', { jenis: '2jpp' }, 'batas'],
  ['gula', '199', { jenis: '2jpp' }, 'batas'],
  ['gula', '200', { jenis: '2jpp' }, 'tinggi'],
  ['asam_urat', '7', { jk: 'L' }, 'normal'],
  ['asam_urat', '7.1', { jk: 'L' }, 'tinggi'],
  ['asam_urat', '6', { jk: 'P' }, 'normal'],
  ['asam_urat', '6.1', { jk: 'P' }, 'tinggi'],
  ['asam_urat', '6.5', { jk: '' }, 'normal'],
  ['kolesterol', '199', {}, 'normal'],
  ['kolesterol', '200', {}, 'batas'],
  ['kolesterol', '239', {}, 'batas'],
  ['kolesterol', '240', {}, 'tinggi'],
  ['hemoglobin', '12.9', { jk: 'L' }, 'rendah'],
  ['hemoglobin', '13', { jk: 'L' }, 'normal'],
  ['hemoglobin', '17', { jk: 'L' }, 'normal'],
  ['hemoglobin', '17.1', { jk: 'L' }, 'tinggi'],
  ['hemoglobin', '11.9', { jk: 'P' }, 'rendah'],
  ['hemoglobin', '12', { jk: 'P' }, 'normal'],
  ['hemoglobin', '15.1', { jk: 'P' }, 'tinggi'],
  ['hemoglobin', '12.5', { jk: '' }, 'normal'],
  ['asam_urat', '7,5', { jk: 'L' }, 'tinggi'],
  ['kolesterol', '', {}, ''],
  ['kolesterol', 'abc', {}, ''],
  ['gula', '150', {}, 'normal']
];
for (const [kind, value, opts, expected] of cases) {
  test(`labStatus ${kind} ${JSON.stringify(value)} ${JSON.stringify(opts)} → ${expected || "''"}`, () => {
    assert.equal(app.labStatus(kind, value, opts), expected);
  });
}

// ---------------- formatLabSummary ----------------
test('formatLabSummary merangkum hanya nilai yang diisi, dengan status', () => {
  const rec = { lab_gula_darah: '130', lab_gula_jenis: 'puasa', lab_asam_urat: '7.5', lab_kolesterol: '', lab_hemoglobin: '' };
  assert.equal(app.formatLabSummary(rec, 'L'), 'Gula darah puasa 130 mg/dL (Tinggi); Asam urat 7.5 mg/dL (Tinggi)');
});

test('formatLabSummary menerima angka dari Sheets dan jenis 2jpp', () => {
  const rec = { lab_gula_darah: 150, lab_gula_jenis: '2jpp', lab_kolesterol: 180, lab_hemoglobin: 11.5 };
  assert.equal(app.formatLabSummary(rec, 'P'), 'Gula darah 2 jam PP 150 mg/dL (Batas); Kolesterol 180 mg/dL (Normal); Hb 11.5 g/dL (Rendah)');
});

test('formatLabSummary kosong bila tidak ada cek darah', () => {
  assert.equal(app.formatLabSummary({}, 'L'), '');
  assert.equal(app.formatLabSummary({ lab_gula_darah: '', lab_hemoglobin: null }, 'L'), '');
});
