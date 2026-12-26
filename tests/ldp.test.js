// Lembar Data Pasien (LDP): isi cetakan dan data yang boleh ikut tercetak.
process.env.TZ = 'Asia/Jakarta';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const baca = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const app = { console, document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
vm.createContext(app);
vm.runInContext(baca('app.js') + '\n;this.K = { LDP_MIZAJ, LDP_PROGNOSIS, LAYANAN };', app);

const P = { id: 'p1', no_rm: '000012', nama: 'Siti', jenis_kelamin: 'P', tgl_lahir: '1990-12-28', no_wa: '62811',
  riwayat_alergi: 'madu', keluhan_utama: 'Pusing', tindakan_diinginkan: 'Gurah' };
const V = { id: 'v1', patient_id: 'p1', tanggal: '2026-12-27', record_id: '' };

test('umur dihitung pada tanggal kunjungan', () => {
  assert.equal(app.umurTahun('1990-12-28', '2026-12-27'), '35');
  assert.equal(app.umurTahun('1990-12-27', '2026-12-27'), '36');
  assert.equal(app.umurTahun('', '2026-12-27'), '');
});

test('keluhan & tindakan registrasi hanya pada kunjungan pertama', () => {
  const isi = (v, recs) => { const d = app.ldpData(P, v, 3, recs); return [d.keluhan, d.tindakan]; };
  assert.deepEqual(isi(V, []), ['Pusing', 'Gurah']);
  assert.deepEqual(isi(V, [{ id: 'lama', keluhan_utama: 'x' }]), ['', '']);
  assert.deepEqual(isi({ ...V, record_id: 'r1' }, [{ id: 'r1', keluhan_utama: 'Pegal' }]), ['Pegal', 'Gurah']);
  assert.deepEqual(isi({ ...V, record_id: 'r1' }, [{ id: 'r1', keluhan_utama: 'Pegal' }, { id: 'lama' }]), ['Pegal', '']);
  assert.deepEqual(isi(V, null), ['', '']); // tidak boleh melihat RM: tidak diketahui kunjungan pertama atau bukan
  assert.equal(app.ldpData(P, undefined, 0, []).tanggal, '');
});

test('isian di-escape; lembar kosong tanpa undefined; semua jenis tindakan ada', () => {
  const html = app.ldpHtml(app.ldpData({ ...P, nama: '<b>x</b>', riwayat_alergi: '<i>' }, V, 3, []));
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;') && !html.includes('<b>x</b>') && html.includes('&lt;i&gt;'));
  const kosong = app.ldpHtml();
  assert.doesNotMatch(kosong, /undefined|null|NaN/);
  app.K.LAYANAN.forEach(l => assert.ok(kosong.includes(app.escapeHtml(l)), l));
});

test('pilihan mizaj & prognosis sama dengan formulir RM', () => {
  const nilai = id => [...baca('index.html').split(`id="${id}"`)[1].split('</select>')[0].matchAll(/value="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(nilai('rec-mizaj').map(v => v.replace(/ \(.*/, '')), [...app.K.LDP_MIZAJ]);
  assert.deepEqual(nilai('rec-prognosis'), [...app.K.LDP_PROGNOSIS]);
});
