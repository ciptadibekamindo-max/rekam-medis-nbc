// Ukuran huruf layar dan kunci huruf area cetak (lihat PRD bagian 2, "Huruf layar").
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const file = (f) => path.join(__dirname, '..', f);
const html = fs.readFileSync(file('index.html'), 'utf8');
const app = fs.readFileSync(file('app.js'), 'utf8');

test('file huruf ada di repo dan dimuat index.html', () => {
  assert.equal(fs.readFileSync(file('fonts/noto-sans-latin.woff2')).subarray(0, 4).toString(), 'wOF2');
  assert.ok(fs.existsSync(file('fonts/OFL.txt')));
  assert.match(html, /@font-face[^}]*fonts\/noto-sans-latin\.woff2/);
});

test('huruf di bawah 13px hanya untuk menu bawah HP', () => {
  assert.doesNotMatch(app, /text-\[\d+px\]/);
  const kecil = html.match(/text-\[1[0-2]px\][^"]*/g);
  assert.equal(kecil.length, 8);
  kecil.forEach(c => assert.match(c, /^text-\[11px\] leading-tight md:text-sm/));
});

test('kolom isian tidak memakai huruf di bawah 16px', () => {
  for (const s of [html, app]) assert.doesNotMatch(s, /<(input|select|textarea)\b[^>]*\btext-(xs|mini)\b/);
});

test('area cetak memakai ukuran dan huruf sendiri', () => {
  const c = html.match(/id="print-content" class="([^"]*)"/)[1].split(' ');
  for (const k of ['font-cetak', 'text-[14px]', 'leading-[20px]']) assert.ok(c.includes(k), k);
});
