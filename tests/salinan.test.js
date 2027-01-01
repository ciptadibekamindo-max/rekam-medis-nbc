// Salinan otomatis setiap malam: backend/Salinan.gs (proyek Apps Script terpisah) dan peringatannya.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadGas } = require('./gas-harness');
const { withUsers, userRow, login } = require('./user-helpers');

const baca = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

function loadSalinan({ pasien = 100, rusak = () => false } = {}) {
  const w = { files: {}, props: { SPREADSHEET_ID: 'https://docs.google.com/spreadsheets/d/db-1/edit#gid=0' }, triggers: [], folder: 0, n: 0, tidur: 0 };
  const rows = (n) => Array.from({ length: n + 1 }, (_, i) => [i]);
  w.files['db-1'] = { sheets: { Pasien: rows(pasien), RekamMedis: rows(30) } };
  const sheet = (s, name) => ({
    getName: () => name, getLastRow: () => s[name].length,
    getRange: (r, c, n, m) => ({
      getValues: () => s[name].slice(r - 1, r - 1 + n).map(x => Array.from({ length: m }, (_, i) => x[i] ?? '')),
      setValues: (v) => v.forEach((x, i) => { s[name][r - 1 + i] = x.slice(); })
    })
  });
  const open = (id) => {
    const s = w.files[id].sheets;
    return { getId: () => id, getSheets: () => Object.keys(s).map(n => sheet(s, n)), getSheetByName: (n) => (s[n] ? sheet(s, n) : null),
      insertSheet: (n) => { s[n] = []; return sheet(s, n); } };
  };
  const file = (id) => {
    if (!w.files[id]) throw new Error('No item with the given ID');
    return { getId: () => id, setTrashed: (v) => { w.files[id].trashed = v; },
      makeCopy: (nama, folder) => {
        const mode = rusak(++w.n);
        if (mode === 'galat') throw new Error('Service error: Drive');
        const s = JSON.parse(JSON.stringify(w.files[id].sheets));
        if (mode === 'cacat') s.Pasien.length = 5;
        w.files[`c${w.n}`] = { sheets: s, nama, folder: folder.getId() };
        return file(`c${w.n}`);
      } };
  };
  const folder = (id) => ({ getId: () => id, isTrashed: () => false });
  const ctx = {
    console: { log() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => w.props[k] ?? null, setProperty: (k, v) => { w.props[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { sleep: () => { w.tidur++; }, formatDate: () => '2027-01-01 22.15' },
    SpreadsheetApp: { openById: open },
    DriveApp: { getFileById: file, getFolderById: folder, createFolder: () => folder(`f${++w.folder}`) },
    ScriptApp: {
      getProjectTriggers: () => w.triggers.slice(), deleteTrigger: t => { w.triggers = w.triggers.filter(x => x !== t); },
      newTrigger: (fn) => { const t = { getHandlerFunction: () => fn, opsi: [] }; const b = { create: () => { w.triggers.push(t); return t; } };
        ['timeBased', 'inTimezone', 'everyDays', 'atHour'].forEach(m => { b[m] = (v) => { t.opsi.push([m, v]); return b; }; }); return b; }
    }
  };
  vm.createContext(ctx);
  vm.runInContext(baca('backend/Salinan.gs'), ctx);
  w.ctx = ctx;
  w.hidup = () => Object.keys(w.files).filter(k => k !== 'db-1' && !w.files[k].trashed);
  w.status = () => { const [h, v] = w.files['db-1'].sheets.Salinan; return Object.fromEntries(h.map((k, i) => [k, v[i]])); };
  return w;
}

test('pasangSalinan: satu pemicu tiap malam WIB dan salinan pertama; aman dijalankan ulang', () => {
  const w = loadSalinan();
  w.ctx.pasangSalinan();
  w.ctx.pasangSalinan();
  assert.equal(w.triggers.length, 1);
  assert.deepEqual(w.triggers[0].opsi, [['timeBased', undefined], ['inTimezone', 'Asia/Jakarta'], ['everyDays', 1], ['atHour', 22]]);
  assert.equal(w.hidup().length, 2);
  assert.equal(w.folder, 1);
  assert.equal(w.status().status, 'Berhasil');
  assert.equal(w.status().jumlah_pasien, 100);
});

test('hanya 14 salinan terakhir disimpan; file lain tidak disentuh', () => {
  const w = loadSalinan();
  w.files.milikUser = { sheets: {} };
  for (let i = 0; i < 17; i++) w.ctx.salinMalam();
  assert.deepEqual(w.hidup(), ['milikUser', ...Array.from({ length: 14 }, (_, i) => `c${i + 4}`)]);
  assert.equal(w.files['db-1'].trashed, undefined);
});

test('salinan lama yang sudah dihapus tangan tidak menggagalkan salinan baru', () => {
  const w = loadSalinan();
  for (let i = 0; i < 14; i++) w.ctx.salinMalam();
  delete w.files.c1;
  w.ctx.salinMalam();
  assert.equal(w.status().status, 'Berhasil');
  assert.equal(w.hidup().length, 14);
});

test('gangguan sesaat dicoba lagi; salinan cacat dibuang', () => {
  const w = loadSalinan({ rusak: n => ({ 1: 'galat', 2: 'cacat' })[n] });
  w.ctx.salinMalam();
  assert.deepEqual(w.hidup(), ['c3']);
  assert.equal(w.status().status, 'Berhasil');
  assert.equal(w.tidur, 2);
});

test('gagal terus: status Gagal, salinan lama dan jam berhasil tetap, pemicu melempar galat', () => {
  let mati = false;
  const w = loadSalinan({ rusak: () => mati && 'galat' });
  w.ctx.salinMalam();
  const jam = w.status().jam_berhasil;
  mati = true;
  assert.throws(() => w.ctx.salinMalam(), /Service error/);
  assert.equal(w.status().status, 'Gagal');
  assert.match(w.status().galat, /Service error/);
  assert.equal(w.status().jam_berhasil, jam);
  assert.deepEqual(w.hidup(), ['c1']);
});

test('pasien berkurang banyak: peringatan berulang dan tidak ada salinan lama yang dibuang', () => {
  const w = loadSalinan();
  for (let i = 0; i < 14; i++) w.ctx.salinMalam();
  w.files['db-1'].sheets.Pasien.length = 41;
  w.ctx.salinMalam();
  w.ctx.salinMalam();
  assert.equal(w.status().status, 'Peringatan');
  assert.match(w.status().galat, /dari 100 menjadi 40/);
  assert.equal(w.hidup().length, 16);
  w.ctx.terimaJumlahPasien();
  w.ctx.salinMalam();
  assert.equal(w.status().status, 'Berhasil');
  assert.equal(w.hidup().length, 14);
});

test('SPREADSHEET_ID kosong: pesan jelas dan tidak ada pemicu terpasang', () => {
  const w = loadSalinan();
  w.props.SPREADSHEET_ID = '';
  assert.throws(() => w.ctx.pasangSalinan(), /SPREADSHEET_ID belum diisi/);
  assert.equal(w.triggers.length, 0);
});

test('Code.gs: status salinan hanya untuk Administrator, tanpa izin Drive, kolom sama', () => {
  const gas = withUsers(g => [userRow(g, { id: 'u1', username: 'own', role: 'administrator' }), userRow(g)]);
  const tok = (u) => login(gas, u, '111111').data.token;
  const [own, ani] = [tok('own'), tok('ani')];
  assert.equal(gas.get({ action: 'dashboard', token: own }).data.salinan, null);
  const w = loadSalinan();
  w.ctx.salinMalam();
  gas.ctx.SpreadsheetApp.getActiveSpreadsheet().insertSheet('Salinan');
  w.files['db-1'].sheets.Salinan.forEach(r => gas.sheet('Salinan').push(r));
  const s = gas.get({ action: 'dashboard', token: own }).data.salinan;
  assert.equal(s.status, 'Berhasil');
  assert.ok(s.jam_berhasil);
  assert.equal('salinan' in gas.get({ action: 'dashboard', token: ani }).data, false);
  const kolom = (c, n) => vm.runInContext(`JSON.stringify(${n})`, c);
  assert.equal(kolom(gas.ctx, 'SALINAN_HEADERS'), kolom(w.ctx, 'STATUS_HEADERS'));
  assert.doesNotMatch(baca('backend/Code.gs'), /DriveApp|ScriptApp/);
  assert.ok(loadGas());
});

test('layar: peringatan bila gagal, jumlah turun, atau lebih dari 36 jam tanpa salinan', () => {
  const ctx = { console, document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
  vm.createContext(ctx);
  vm.runInContext(baca('app.js'), ctx);
  const kini = Date.parse('2027-01-10T03:00:00Z');
  const jam = (n) => new Date(kini - n * 36e5).toISOString();
  const cek = (s) => ctx.salinanMasalah(s, kini);
  assert.equal(cek(null), '');
  assert.equal(cek({ status: 'Berhasil', jam_berhasil: jam(12) }), '');
  assert.match(cek({ status: 'Berhasil', jam_berhasil: jam(40) }), /tidak berjalan/);
  assert.match(cek({ status: 'Gagal', galat: 'Service error', jam_berhasil: jam(12) }), /gagal.*Service error/);
  assert.match(cek({ status: 'Peringatan', galat: 'Jumlah pasien turun dari 100 menjadi 40.', jam_berhasil: jam(1) }), /turun/);
  assert.match(cek({ status: 'Gagal', galat: 'x', jam_berhasil: '' }), /gagal/);
});
