// index.html memuat app.js?v=<sidik isi app.js>, agar browser tidak memasangkan
// halaman baru dengan app.js lama dari simpanannya (data kosong, login tidak muncul).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');

test('versi app.js di index.html sesuai isi app.js', () => {
  const v = crypto.createHash('sha256').update(read('app.js')).digest('hex').slice(0, 8);
  assert.ok(read('index.html').includes(`app.js?v=${v}"`), `Ubah di index.html menjadi: app.js?v=${v}`);
});
