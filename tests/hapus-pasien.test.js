// Hapus pasien: hak akses dan penjagaan riwayat medis.
const test = require('node:test');
const assert = require('node:assert/strict');
const { userRow, withUsers, login } = require('./user-helpers');

const isi = (gas, nama, baris) => {
  const headers = [...gas.ctx[nama[1]]];
  gas.ctx.SpreadsheetApp.getActiveSpreadsheet().insertSheet(nama[0]);
  gas.sheet(nama[0]).push(headers, ...baris.map(b => headers.map(h => b[h] ?? '')));
};

function setup({ rm = [], kunjungan = [], booking = [] } = {}) {
  const gas = withUsers(g => [userRow(g), userRow(g, { id: 'u-own', nama: 'Pemilik', username: 'own', role: 'administrator' })]);
  const kolom = 'PATIENT_HEADERS RECORD_HEADERS VISIT_HEADERS BOOKING_HEADERS'.split(' ');
  require('node:vm').runInContext(kolom.map(k => `globalThis.${k}_T = ${k};`).join(''), gas.ctx);
  isi(gas, ['Pasien', 'PATIENT_HEADERS_T'], [{ id: 'p1', no_rm: '000001', nama: 'Siti', no_wa: '62811' }, { id: 'p2', no_rm: '000002', nama: 'Budi', no_wa: '62812' }]);
  isi(gas, ['RekamMedis', 'RECORD_HEADERS_T'], rm);
  isi(gas, ['Kunjungan', 'VISIT_HEADERS_T'], kunjungan);
  isi(gas, ['Booking', 'BOOKING_HEADERS_T'], booking);
  const own = login(gas, 'own', '111111').data.token;
  return { gas, own, ter: login(gas, 'ani', '111111').data.token, hapus: (id = 'p1', token = own) => gas.post({ action: 'delete_patient', token, id }) };
}
const sisa = s => s.gas.sheet('Pasien').slice(1).map(r => r[0]);

test('bawaan hanya Administrator; level lain bisa diberi haknya', () => {
  const s = setup();
  assert.equal(s.hapus('p1', s.ter).code, 'FORBIDDEN');
  assert.deepEqual(sisa(s), ['p1', 'p2']);
  assert.deepEqual(s.gas.post({ action: 'update_level', token: s.own, id: 'terapis', data: { hak: ['hapus_pasien'] } }).data.hak, ['lihat_pasien', 'hapus_pasien']);
  assert.equal(s.hapus('p1', s.ter).ok, true);
  assert.deepEqual(sisa(s), ['p2']);
  assert.match(s.hapus('p1').error, /tidak ditemukan/);
  assert.match(s.hapus('').error, /wajib/);
});

test('ditolak bila masih punya RM, kunjungan, atau booking aktif', () => {
  const tolak = (data, pesan) => {
    const s = setup(data);
    const r = s.hapus();
    assert.equal(r.code, 'DIPAKAI');
    assert.match(r.error, pesan);
    assert.deepEqual(sisa(s), ['p1', 'p2']);
    assert.equal(s.hapus('p2').ok, true); // data pasien lain tidak menghalangi
  };
  tolak({ rm: [{ id: 'r1', patient_id: 'p1' }, { id: 'r2', patient_id: 'p1' }] }, /2 rekam medis\.$/);
  tolak({ rm: [{ id: 'r1', patient_id: '', no_rm: 1 }] }, /1 rekam medis/); // RM lama tanpa patient_id
  tolak({ kunjungan: [{ id: 'v1', patient_id: 'p1', status: 'selesai', tanggal: '2026-01-02' }] }, /1 kunjungan/);
  tolak({ booking: [{ id: 'b1', patient_id: 'p1', status: 'Terjadwal' }] }, /1 booking aktif/);
  tolak({ booking: [{ id: 'b1', patient_id: 'p1', status: 'Ubah Jadwal' }] }, /1 booking aktif/);
});

test('booking yang sudah berakhir tidak menghalangi', () => {
  const s = setup({ booking: ['Batal', 'Tidak datang', 'Datang'].map((status, i) => ({ id: `b${i}`, patient_id: 'p1', status })) });
  assert.equal(s.hapus().ok, true);
});

test('RM untuk pasien yang sudah dihapus ditolak', () => {
  const s = setup();
  s.hapus();
  const r = s.gas.post({ action: 'create_record', token: s.own, data: { patient_id: 'p1', nama_pasien: 'Siti', keluhan_utama: 'Pusing', terapis: 'Ani' } });
  assert.match(r.error, /sudah dihapus/);
  assert.equal(s.gas.sheet('RekamMedis').length, 1);
});

test('supabase: RM diperiksa dulu, termasuk yang tanpa patient_id; baru pasien dihapus', () => {
  const jalan = rmLama => {
    const gas = require('./gas-harness').loadGas({ props: { DB_MODE: 'supabase', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SECRET_KEY: 'k' } });
    gas.onFetch(url => ({ code: 200, body: JSON.stringify(url.includes('/patients?select') ? [{ id: 'p 1', nama: 'Siti', no_rm: '000001' }] : url.includes('is.null') ? rmLama : []) }));
    const r = gas.post({ action: 'delete_patient', token: 't', id: 'p 1' });
    return [r, gas.fetchCalls.map(c => `${String(c.opts.method).toUpperCase()} ${c.url.split('/v1/')[1]}`)];
  };
  const [ok, panggil] = jalan([]);
  assert.equal(ok.ok, true, ok.error);
  assert.deepEqual(panggil.slice(1), ['GET medical_records?select=id&patient_id=eq.p%201',
    'GET medical_records?select=id&patient_id=is.null&no_rm=eq.000001', 'DELETE patients?id=eq.p%201']);
  const [tolak, panggil2] = jalan([{ id: 'r1' }]);
  assert.equal(tolak.code, 'DIPAKAI');
  assert.ok(!panggil2.some(p => p.startsWith('DELETE')));
});
