// Pertanyaan ke petugas memakai jendela sendiri, bukan popup bawaan browser (PRD bagian 2).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

test('tidak ada popup bawaan browser', () => {
  for (const s of [app, html]) assert.doesNotMatch(s, /\b(confirm|alert|prompt)\(/);
});

test('setiap tanyaUser ditunggu dengan await; tanpa itu aksi hapus jalan sebelum dijawab', () => {
  const semua = app.match(/.{0,12}\btanyaUser\(/g);
  const salah = semua.filter(s => !/await tanyaUser\($/.test(s) && !/function tanyaUser\($/.test(s));
  assert.deepEqual(salah, []);
  assert.ok(semua.length > 15);
  // Pembungkusnya juga harus ditunggu
  for (const s of app.match(/.{0,10}\byakinUlang\(/g)) assert.match(s, /await yakinUlang\($/);
});
