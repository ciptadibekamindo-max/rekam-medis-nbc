const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGas } = require('./gas-harness');

const RECORD = { no_rm: '000001', nama_pasien: 'Siti', no_wa: '0812345678', keluhan_utama: 'Pegal', terapis: 'Ani' };

function gasWithWa(provider, props = {}) {
  return loadGas({ props: { WA_API_URL: 'https://wa.example/api/send_message', WA_API_TOKEN: 'kunci-rahasia', WA_PROVIDER: provider, ...props } });
}

const notify = (gas) => gas.post({ action: 'notify_wa', token: 't', target: '0812345678', message: 'Halo' });

test('WooWa: POST JSON {key, phone_no, message} ke WA_API_URL tanpa header Authorization', () => {
  const gas = gasWithWa('woowa');
  gas.onFetch(() => ({ code: 200, body: 'Success' }));
  notify(gas);
  const call = gas.fetchCalls[0];
  assert.equal(call.url, 'https://wa.example/api/send_message');
  assert.equal(call.opts.method, 'POST');
  assert.equal(call.opts.contentType, 'application/json');
  assert.equal(call.opts.headers && call.opts.headers.Authorization, undefined);
  assert.deepEqual(JSON.parse(call.opts.payload), { key: 'kunci-rahasia', phone_no: '62812345678', message: 'Halo' });
});

test('WooWa: jawaban "Success" → berhasil', () => {
  const gas = gasWithWa('woowa');
  gas.onFetch(() => ({ code: 200, body: 'Success' }));
  const res = notify(gas);
  assert.equal(res.ok, true);
});

test('WooWa: HTTP 200 tetapi isi bukan "Success" → gagal, isi jawaban ditampilkan', () => {
  const gas = gasWithWa('woowa');
  gas.onFetch(() => ({ code: 200, body: 'invalid key' }));
  const res = notify(gas);
  assert.equal(res.ok, false);
  assert.match(res.error, /invalid key/);
});

test('WooWa: jawaban JSON status success juga dianggap berhasil', () => {
  const gas = gasWithWa('woowa');
  gas.onFetch(() => ({ code: 200, body: JSON.stringify({ status: 'success' }) }));
  assert.equal(notify(gas).ok, true);
});

test('Gagal HTTP: pesan error memuat kode HTTP & isi jawaban (dipotong), tanpa kunci rahasia', () => {
  const gas = gasWithWa('woowa');
  gas.onFetch(() => ({ code: 401, body: 'Unauthorized kunci-rahasia ' + 'x'.repeat(500) }));
  const res = notify(gas);
  assert.equal(res.ok, false);
  assert.match(res.error, /HTTP 401/);
  assert.match(res.error, /Unauthorized/);
  assert.doesNotMatch(res.error, /kunci-rahasia/);
  assert.ok(res.error.length < 300, res.error.length);
});

test('Gateway tidak bisa dihubungi (fetch melempar error) → gagal dengan pesan, bukan crash', () => {
  const gas = gasWithWa('woowa');
  gas.onFetch(() => { throw new Error('DNS error: wa.example'); });
  const res = notify(gas);
  assert.equal(res.ok, false);
  assert.match(res.error, /DNS error/);
});

test('create_record: WA gagal (fetch error) → RM tetap tersimpan & ok, waResult gagal', () => {
  const gas = gasWithWa('woowa');
  gas.onFetch(() => { throw new Error('Timeout'); });
  const res = gas.post({ action: 'create_record', token: 't', sendWa: true, waMessage: 'Halo', data: RECORD });
  assert.equal(res.ok, true, res.error);
  assert.equal(res.waResult.ok, false);
  assert.match(res.waResult.error, /Timeout/);
  assert.equal(gas.sheet('RekamMedis').length, 2);
});

test('create_record: WooWa "Success" → wa_terkirim true', () => {
  const gas = gasWithWa('woowa');
  gas.onFetch(() => ({ code: 200, body: 'Success' }));
  const res = gas.post({ action: 'create_record', token: 't', sendWa: true, waMessage: 'Halo', data: RECORD });
  assert.equal(res.waResult.ok, true);
  assert.equal(res.data.wa_terkirim, true);
});

test('Generic: HTTP 200 tetap berhasil seperti sebelumnya', () => {
  const gas = gasWithWa('generic');
  gas.onFetch(() => ({ code: 200, body: '{"status":true}' }));
  const res = notify(gas);
  assert.equal(res.ok, true);
  const call = gas.fetchCalls[0];
  assert.equal(call.opts.headers.Authorization, 'kunci-rahasia');
});

test('Isi jawaban dirapikan: baris baru jadi spasi, huruf "s" tidak hilang', () => {
  const gas = gasWithWa('woowa');
  gas.onFetch(() => ({ code: 500, body: 'session\n  expired' }));
  assert.match(notify(gas).error, /session expired/);
});

test('WooWa CRM (WA_DEVICE_ID diisi): POST JSON {deviceId, number, message}, bukan phone_no/key', () => {
  const gas = gasWithWa('woowa', { WA_DEVICE_ID: 'dev-123' });
  gas.onFetch(() => ({ code: 200, body: '{"success":true}' }));
  assert.equal(notify(gas).ok, true);
  assert.deepEqual(JSON.parse(gas.fetchCalls[0].opts.payload), { deviceId: 'dev-123', number: '62812345678', message: 'Halo' });
});

test('WooWa CRM: tidak butuh WA_API_TOKEN', () => {
  const gas = gasWithWa('woowa', { WA_DEVICE_ID: 'dev-123', WA_API_TOKEN: '' });
  gas.onFetch(() => ({ code: 200, body: '{"success":true}' }));
  assert.equal(notify(gas).ok, true);
});

test('WooWa CRM: "device not found" → petunjuk memeriksa WA_DEVICE_ID, device ID disamarkan', () => {
  const gas = gasWithWa('woowa', { WA_DEVICE_ID: 'dev-123' });
  gas.onFetch(() => ({ code: 500, body: '{"success":false,"status":false,"message":"device not found","data":{"id":"dev-123"}}' }));
  const res = notify(gas);
  assert.equal(res.ok, false);
  assert.match(res.error, /WA_DEVICE_ID salah/);
  assert.doesNotMatch(res.error, /dev-123/);
});

test('Generic + WA_DEVICE_ID → tetap header x-device-id dan field device_id', () => {
  const gas = gasWithWa('generic', { WA_DEVICE_ID: 'dev-123' });
  gas.onFetch(() => ({ code: 200, body: 'ok' }));
  notify(gas);
  const call = gas.fetchCalls[0];
  assert.equal(call.opts.headers['x-device-id'], 'dev-123');
  assert.equal(JSON.parse(call.opts.payload).device_id, 'dev-123');
});

test('WA_DEVICE_ID kosong → tidak ada header/field device', () => {
  const gas = gasWithWa('woowa');
  gas.onFetch(() => ({ code: 200, body: 'Success' }));
  notify(gas);
  const call = gas.fetchCalls[0];
  assert.equal(call.opts.headers['x-device-id'], undefined);
  assert.equal(JSON.parse(call.opts.payload).device_id, undefined);
});

test('Gateway minta device id → pesan error memberi petunjuk mengisi WA_DEVICE_ID', () => {
  const gas = gasWithWa('woowa');
  gas.onFetch(() => ({ code: 400, body: '{"success":false,"status":false,"message":"Either deviceId or device_id or x-device-id is required","data":{}}' }));
  const res = notify(gas);
  assert.equal(res.ok, false);
  assert.match(res.error, /WA_DEVICE_ID/);
});

test('Jawaban JSON success:true dianggap berhasil (WooWa versi baru)', () => {
  const gas = gasWithWa('woowa', { WA_DEVICE_ID: 'dev-123' });
  gas.onFetch(() => ({ code: 200, body: '{"success":true,"status":true,"message":"Message sent","data":{}}' }));
  assert.equal(notify(gas).ok, true);
});

test('Gateway 5xx (mis. 504) → petunjuk cek perangkat & jangan langsung kirim ulang', () => {
  const gas = gasWithWa('woowa', { WA_DEVICE_ID: 'dev-123' });
  gas.onFetch(() => ({ code: 504, body: 'error code: 504' }));
  const res = notify(gas);
  assert.equal(res.ok, false);
  assert.match(res.error, /HTTP 504/);
  assert.match(res.error, /terhubung/);
  assert.match(res.error, /cek HP pasien/i);
});

// ---- Perangkat cadangan ----
const TIGA = { WA_DEVICE_ID: 'dev-A', WA_DEVICE_ID_2: 'dev-B', WA_DEVICE_ID_3: 'dev-C' };
const PUTUS = { code: 200, body: '{"success":false,"status":false,"message":"Device id not connected","data":{"status":false,"message":"Device id not connected","data":{}}}' };
const HIDUP = { code: 200, body: '{"success":true}' };
const dipakai = gas => gas.fetchCalls.map(c => JSON.parse(c.opts.payload).deviceId);
const jawab = (gas, isi) => gas.onFetch((url, opts) => isi[JSON.parse(opts.payload).deviceId]);

test('Cadangan: perangkat utama hidup → hanya satu kali kirim', () => {
  const gas = gasWithWa('woowa', TIGA);
  jawab(gas, { 'dev-A': HIDUP });
  assert.equal(notify(gas).ok, true);
  assert.deepEqual(dipakai(gas), ['dev-A']);
  assert.equal(gas.props.WA_PUTUS, undefined);
});

test('Cadangan: terputus/tidak ditemukan → pindah berurutan, berhenti setelah terkirim, status dicatat lalu dibersihkan', () => {
  const gas = gasWithWa('woowa', TIGA);
  jawab(gas, { 'dev-A': PUTUS, 'dev-B': { code: 500, body: '{"message":"device not found"}' }, 'dev-C': HIDUP });
  assert.equal(notify(gas).ok, true);
  assert.deepEqual(dipakai(gas), ['dev-A', 'dev-B', 'dev-C']);
  assert.deepEqual(Array.from(gas.ctx.waPerangkat_(), p => !!p.putus), [true, true, false]);
  const sejak = gas.props.WA_PUTUS;
  notify(gas);
  assert.equal(gas.props.WA_PUTUS, sejak); // waktu pertama terputus dipertahankan
  jawab(gas, { 'dev-A': HIDUP });
  notify(gas);
  assert.deepEqual(Array.from(gas.ctx.waPerangkat_(), p => !!p.putus), [false, true, false]);
  assert.doesNotMatch(JSON.stringify(gas.ctx.waPerangkat_()), /dev-/);
});

test('Cadangan: galat lain atau tidak terhubung ke gateway → tidak dicoba lagi (mencegah dobel)', () => {
  const lain = [{ code: 504, body: 'error code: 504' }, { code: 200, body: '{"success":false,"message":"number not found"}' }, { code: 200, body: '' }];
  lain.forEach(j => {
    const gas = gasWithWa('woowa', TIGA);
    jawab(gas, { 'dev-A': j });
    assert.equal(notify(gas).ok, false);
    assert.equal(gas.fetchCalls.length, 1);
    assert.equal(gas.props.WA_PUTUS, undefined);
  });
  const gas = gasWithWa('woowa', TIGA);
  gas.onFetch(() => { throw new Error('timeout'); });
  assert.match(notify(gas).error, /tidak bisa dihubungi/);
  assert.equal(gas.fetchCalls.length, 1);
});

test('Cadangan: semua terputus → satu pesan jelas; ID ganda tidak dicoba dua kali', () => {
  const gas = gasWithWa('woowa', { ...TIGA, WA_DEVICE_ID_3: 'dev-A' });
  gas.onFetch(() => PUTUS);
  const r = notify(gas);
  assert.match(r.error, /Semua perangkat WA \(2\) terputus.*Sambungkan ulang/);
  assert.deepEqual(dipakai(gas), ['dev-A', 'dev-B']);
});

test('Cadangan: hanya WA_DEVICE_ID_2 terisi tetap jalan; provider lain tidak memakai cadangan', () => {
  const gas = gasWithWa('woowa', { WA_DEVICE_ID_2: 'dev-B' });
  jawab(gas, { 'dev-B': HIDUP });
  assert.equal(notify(gas).ok, true);
  const lain = gasWithWa('generic', TIGA);
  lain.onFetch(() => PUTUS);
  notify(lain);
  assert.equal(lain.fetchCalls.length, 1);
});
