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
