// Menu Laporan: penghitungan di server dan tabel di tampilan
process.env.TZ = 'Asia/Jakarta';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { userRow, withUsers, login } = require('./user-helpers');

// Semua tanggal uji sudah lewat, jadi tidak bergantung hari ini
const T = '2026-03-02'; // Senin
function setup() {
  const gas = withUsers(g => [
    userRow(g, { nama: 'Ani' }),
    userRow(g, { id: 'u2', nama: 'Budi', username: 'budi', pin: '222222', pin_salt: 's2' }),
    userRow(g, { id: 'own', nama: 'Pemilik', username: 'own', pin: '333333', pin_salt: 's3', role: 'administrator', tampil_terapis: false })
  ]);
  const own = login(gas, 'own', '333333').data.token;
  gas.post({ action: 'update_user', token: own, id: 'u-ter', data: { no_id: '007' } });
  const isi = (name, konst, list) => {
    const head = JSON.parse(vm.runInContext(`JSON.stringify(${konst})`, gas.ctx));
    if (!gas.sheet(name)) gas.ctx.SpreadsheetApp.getActiveSpreadsheet().insertSheet(name);
    const s = gas.sheet(name);
    if (!s.length) s.push(head);
    list.forEach(o => s.push(head.map(h => o[h] ?? '')));
  };
  const lap = (mulai = T, akhir = mulai, token = own, saring = {}) => gas.get({ action: 'laporan', token, mulai, akhir, ...saring });
  const bagian = (r, id) => r.data.bagian.find(b => b.id === id);
  const tabel = (r, id, judul) => bagian(r, id).tabel.find(t => t.judul.startsWith(judul));
  const kartu = r => Object.fromEntries(bagian(r, 'ringkasan').kartu.map(k => [k.label, [k.nilai, k.sebelumnya]]));
  return { gas, own, isi, lap, bagian, tabel, kartu };
}
const rm = (id, pid, tanggal, over = {}) => ({ id, patient_id: pid, no_rm: pid, nama_pasien: `Nama ${pid}`, tanggal_kunjungan: tanggal, terapis: 'Ani', keluhan_utama: 'RAHASIA', ...over });
const visit = (id, pid, tanggal, over = {}) => ({ id, patient_id: pid, no_rm: pid, nama_pasien: `Nama ${pid}`, tanggal, status: 'registrasi', oleh_registrasi: 'Depan', ...over });

test('hak: bawaan hanya Administrator; bisa dicentang untuk level lain; unduh ikut menyertakan lihat', () => {
  const { gas, own, lap } = setup();
  const ani = login(gas, 'ani', '111111').data.token;
  assert.equal(lap(T, T, ani).code, 'FORBIDDEN');
  const r = gas.post({ action: 'update_level', token: own, id: 'terapis', data: { hak: ['unduh_laporan'] } });
  assert.deepEqual(r.data.hak, ['lihat_laporan', 'unduh_laporan']);
  assert.equal(lap(T, T, ani).ok, true);
});

test('tanggal salah, terbalik, atau terlalu panjang ditolak; tanpa data tetap jalan', () => {
  const { gas, lap, kartu } = setup();
  assert.match(lap('2026-02-30', T).error, /tidak valid/);
  assert.match(lap('', '').error, /tidak valid/);
  assert.match(lap(T, '2026-03-01').error, /setelah tanggal mulai/);
  assert.match(lap('2025-01-01', '2026-01-02').error, /maksimal 366/);
  assert.equal(lap('2024-01-01', '2024-12-31').ok, true);
  assert.deepEqual(kartu(lap()).Kunjungan, [0, 0]);
  assert.equal(kartu(lap())['Kehadiran booking'][0], null);
  gas.props.DB_MODE = 'supabase';
  assert.match(lap().error, /Google Sheets/);
});

test('periode pembanding: bulan dan tahun dibandingkan dengan tanggal yang sama', () => {
  const { gas } = setup();
  const l = (a, b) => { const x = gas.ctx.periodeLalu_(a, b); return [x.mulai, x.akhir]; };
  assert.deepEqual(l('2026-12-01', '2026-12-26'), ['2026-11-01', '2026-11-26']);
  assert.deepEqual(l('2026-11-01', '2026-11-30'), ['2026-10-01', '2026-10-31']);
  assert.deepEqual(l('2026-03-01', '2026-03-30'), ['2026-02-01', '2026-02-28']);
  assert.deepEqual(l('2026-01-01', '2026-01-10'), ['2025-12-01', '2025-12-10']);
  assert.deepEqual(l('2026-01-01', '2026-12-26'), ['2025-01-01', '2025-12-26']);
  assert.deepEqual(l('2026-03-02', '2026-03-08'), ['2026-02-23', '2026-03-01']);
});

test('kunjungan: antrean + RM tidak dihitung dua kali; RM tanpa antrean tetap dihitung', () => {
  const { isi, lap, kartu } = setup();
  isi('Kunjungan', 'VISIT_HEADERS', [
    visit('v1', '000001', T, { record_id: 'r1' }), // tertaut
    visit('v2', '000002', T),                      // RM dibuat lewat Input RM, tidak tertaut
    visit('v3', '000003', T)                       // datang, belum ada RM
  ]);
  isi('RekamMedis', 'RECORD_HEADERS', [
    rm('r1', '000001', T), rm('r2', '000002', T), rm('r4', '000004', T),
    rm('r5', '000001', '2026-03-01'),              // sehari sebelumnya
    rm('r6', '000009', '2026-03-01T17:00:00.000Z') // tanggal terbaca sebagai Date oleh Sheets = 2 Maret WIB
  ]);
  const k = kartu(lap());
  assert.deepEqual(k.Kunjungan, [5, 1]);
  assert.deepEqual(k['Pasien yang datang'], [5, 1]);
  assert.deepEqual(k['Kunjungan pertama'], [4, 1]);
  assert.deepEqual(k['Pasien lama'], [1, 0]);
});

test('kinerja staf: konsultasi, tindakan, registrasi, selesai, sterilisasi, dan No. ID', () => {
  const { isi, lap, tabel } = setup();
  isi('Kunjungan', 'VISIT_HEADERS', [
    visit('v1', '000001', T, { record_id: 'r1', status: 'selesai', oleh_selesai: 'Budi', wajib_steril: 'ya' }),
    visit('v2', '000002', T, { oleh_registrasi: '' })
  ]);
  isi('RekamMedis', 'RECORD_HEADERS', [
    rm('r1', '000001', T, { layanan: 'Bekam Basah, Gurah', terapis_tindakan_1: 'Budi', terapis_tindakan_2: 'Ani' }),
    rm('r2', '000003', T, { layanan: 'Gurah' }) // RM lama tanpa terapis tindakan
  ]);
  isi('Sterilisasi', 'STERIL_HEADERS', [{ id: 's1', tanggal: T, visit_id: 'v1', tindakan: 'Gurah', alat: 'Disterilkan', petugas: 'Ani' }]);
  const r = lap();
  assert.deepEqual(tabel(r, 'staf', 'Pekerjaan').baris, [
    ['Ani', '007', 0, 2, 1, 0, 1], ['Budi', '-', 0, 0, 1, 1, 0], ['Depan', '-', 1, 0, 0, 0, 0], ['Tidak tercatat', '-', 1, 0, 1, 0, 0]
  ]);
  const t = tabel(r, 'staf', 'Tindakan per terapis');
  assert.deepEqual(t.kolom.map(k => k[0]), ['Nama', 'Gurah', 'Bekam Basah', 'Jumlah']);
  assert.deepEqual(t.baris, [['Ani', 1, 0, 1], ['Budi', 0, 1, 1], ['Tidak tercatat', 1, 0, 1]]);
  assert.deepEqual(tabel(r, 'tindakan', 'Tindakan').baris, [['Gurah', 2, 67], ['Bekam Basah', 1, 33]]);
  // Sterilisasi hanya wajib untuk kunjungan yang selesai
  assert.deepEqual(tabel(r, 'steril', 'Kelengkapan').baris, [['Sudah diisi', 1, 50], ['Belum diisi', 1, 50]]);
  assert.deepEqual(tabel(r, 'steril', 'Daftar').baris, [[T, '000001', 'Nama 000001', 'Bekam Basah', 'Budi']]);
});

test('jam datang & lama tahap memakai WIB; tahap yang tidak terpisah dan selisih janggal diabaikan', () => {
  const { isi, lap, tabel } = setup();
  const j = (jam, h = '02') => `2026-03-${h}T${jam}:00.000Z`;
  isi('Kunjungan', 'VISIT_HEADERS', [
    visit('v1', '1', T, { status: 'selesai', jam_registrasi: j('02:00'), jam_konsultasi: j('02:10'), jam_terapi: j('02:30'), jam_selesai: j('03:30') }),
    visit('v2', '2', T, { status: 'selesai', jam_registrasi: j('04:00'), jam_konsultasi: j('04:40'), jam_terapi: j('04:40'), jam_selesai: j('05:00') }),
    visit('v3', '3', T, { status: 'selesai', jam_registrasi: j('04:00'), jam_konsultasi: j('04:20'), jam_terapi: j('04:30'), jam_selesai: j('04:00', '03') })
  ]);
  const r = lap();
  assert.deepEqual(tabel(r, 'kunjungan', 'Jam').baris, [['09.00–09.59', 1], ['10.00–10.59', 0], ['11.00–11.59', 2]]);
  assert.deepEqual(tabel(r, 'kunjungan', 'Lama').baris.map(x => x.slice(1)), [[15, 10, 20, 2], [15, 10, 20, 2], [40, 20, 60, 2], [75, 60, 90, 2]]);
});

test('lama tahap: pasien masuk otomatis dan yang diselesaikan hari lain tidak dihitung', () => {
  const { isi, lap, tabel } = setup();
  isi('Kunjungan', 'VISIT_HEADERS', [
    // Masuk otomatis saat RM disimpan: hanya lama tindakan yang nyata
    visit('v1', '1', T, { status: 'selesai', jam_registrasi: '2026-03-02T02:00:00.000Z', jam_konsultasi: '2026-03-02T02:00:01.000Z', jam_terapi: '2026-03-02T02:00:01.000Z', jam_selesai: '2026-03-02T02:30:01.000Z' }),
    // Lupa diselesaikan, ditekan beruntun keesokan harinya
    visit('v2', '2', T, { status: 'selesai', jam_registrasi: '2026-03-02T12:00:00.000Z', jam_konsultasi: '2026-03-03T01:00:00.000Z', jam_terapi: '2026-03-03T01:00:05.000Z', jam_selesai: '2026-03-03T01:00:09.000Z' })
  ]);
  assert.deepEqual(tabel(lap(), 'kunjungan', 'Lama').baris.map(x => x[4]), [0, 0, 1, 0]);
});

test('per hari, per bulan bila lebih dari 62 hari, dan hari tersibuk', () => {
  const { isi, lap, tabel } = setup();
  isi('RekamMedis', 'RECORD_HEADERS', [rm('a', '1', T), rm('b', '2', T), rm('c', '3', '2026-03-09'), rm('d', '4', '2026-03-10')]);
  const hari = tabel(lap(T, '2026-03-10'), 'kunjungan', 'Kunjungan per hari');
  assert.equal(hari.baris.length, 9);
  assert.deepEqual([hari.baris[0], hari.baris[1]], [[T, 2, 0], ['2026-03-03', 0, 0]]);
  assert.deepEqual(tabel(lap(T, '2026-03-10'), 'kunjungan', 'Hari').baris.slice(0, 2), [['Senin', 3, 1.5], ['Selasa', 1, 0.5]]);
  const bulan = tabel(lap('2026-01-01', '2026-04-30'), 'kunjungan', 'Kunjungan per bulan').baris;
  assert.deepEqual(bulan.map(x => x.slice(0, 2)), [['2026-01', 0], ['2026-02', 0], ['2026-03', 4], ['2026-04', 0]]);
});

test('pasien: jenis kelamin, umur, kategori, paling sering; nama hanya untuk yang berhak; isi RM tidak ikut', () => {
  const { gas, own, isi, lap, tabel, kartu } = setup();
  isi('Pasien', 'PATIENT_HEADERS', [
    { id: '1', no_rm: '000001', nama: 'Siti', jenis_kelamin: 'P', tgl_lahir: '2008-03-03', created_at: '2026-03-01T18:00:00.000Z' }, // 17 tahun; terdaftar 2 Maret WIB
    { id: '2', no_rm: '000002', nama: 'Ali', jenis_kelamin: 'L', tgl_lahir: '1950-01-01', created_at: '2026-01-01T00:00:00.000Z' }
  ]);
  isi('RekamMedis', 'RECORD_HEADERS', [
    rm('a', '1', '2026-03-01', { kategori_pasien: 'perawatan' }), rm('b', '1', T, { kategori_pasien: 'pengobatan' }), rm('c', '2', T), rm('d', '3', T)
  ]);
  const r = lap('2026-03-01', T);
  assert.deepEqual(kartu(r)['Pasien baru didaftarkan'], [1, 0]);
  assert.deepEqual(tabel(r, 'pasien', 'Jenis').baris, [['Laki-laki', 1, 33], ['Perempuan', 1, 33], ['Tidak tercatat', 1, 33]]);
  assert.deepEqual(tabel(r, 'pasien', 'Kelompok').baris.map(x => x[0]), ['12–17 tahun', 'Di atas 65 tahun', 'Tidak tercatat']);
  assert.deepEqual(tabel(r, 'pasien', 'Kategori').baris.map(x => x.slice(0, 2)), [['Pengobatan', 1], ['Tidak tercatat', 2]]);
  assert.deepEqual(tabel(r, 'pasien', 'Pasien paling').baris, [['000001', 'Nama 1', 2, T]]);
  assert.ok(!JSON.stringify(r).includes('RAHASIA'));
  gas.post({ action: 'update_level', token: own, id: 'terapis', data: { hak: ['lihat_laporan'] } });
  const lain = lap('2026-03-01', T, login(gas, 'ani', '111111').data.token);
  assert.deepEqual(tabel(lain, 'pasien', 'Pasien paling').baris, [['000001', 2, T]]);
  assert.ok(!JSON.stringify(lain).includes('Nama 1'));
});

test('booking: yang dipindah tidak dihitung dua kali; kehadiran; status lewat', () => {
  const { isi, lap, tabel, kartu, bagian } = setup();
  const b = (id, status, over = {}) => ({ id, tanggal: T, jam: '09:00', status, terapis: 'Ani', ...over });
  isi('Booking', 'BOOKING_HEADERS', [b('1', 'Datang'), b('2', 'Datang'), b('3', 'Datang', { terapis: '' }), b('4', 'Tidak datang'), b('5', 'Batal'),
    b('6', 'Ubah Jadwal', { pindah_ke: '1' }), b('7', 'Terjadwal')]);
  const r = lap();
  assert.equal(kartu(r)['Kehadiran booking'][0], 75);
  assert.deepEqual(tabel(r, 'booking', 'Booking per status').baris.map(x => x.slice(0, 2)),
    [['Datang', 3], ['Tidak datang', 1], ['Batal', 1], ['Lewat, status belum diperbarui', 1]]);
  assert.deepEqual(tabel(r, 'booking', 'Booking per terapis').baris, [['Ani', 5, 2, 1, 1, 67], ['Belum ditentukan', 1, 1, 0, 0, 100]]);
  assert.ok(bagian(r, 'booking').catatan.some(c => c.includes('dipindah waktu: 1')));
  assert.ok(bagian(lap('2026-02-01', T), 'booking').catatan.some(c => c.includes('sejak 02/03/2026')));
});

test('kehadiran staf mengikuti pola, perubahan, dan libur klinik', () => {
  const { isi, lap, tabel } = setup();
  isi('PolaKerja', 'POLA_HEADERS', [{ id: 'p', user_id: 'u2', nama: 'Budi', berlaku_mulai: T, senin: 's1', selasa: 's3', rabu: 's1', kamis: 's1', jumat: 'masuk', sabtu: 's1', ahad: 'libur' }]);
  isi('UbahKerja', 'UBAH_KERJA_HEADERS', [{ id: 'x', tanggal: '2026-03-04', user_id: 'u2', kode: 'sakit' }]);
  isi('Libur', 'LIBUR_HEADERS', [{ id: 'l', tanggal: '2026-03-07', terapis: '' }]);
  const t = tabel(lap('2026-03-01', '2026-03-08'), 'hadir', 'Jadwal');
  // 1 Maret sebelum pola berlaku; 7 Maret klinik libur
  assert.deepEqual(t.baris[1], ['Budi', '-', 'Terapis', 2, 0, 1, 1, 1, 0, 1, 1, 27]);
  assert.deepEqual(t.baris[0].slice(0, 2), ['Ani', '007']);
  assert.equal(t.baris[0][10], 7);
});

// Tiga pasien; Ani & Budi berbagi kunjungan pertama
function isiFilter(isi) {
  isi('Pasien', 'PATIENT_HEADERS', [{ id: 'p1', no_rm: '000001', nama: 'Siti' }, { id: 'p2', no_rm: '000002', nama: 'Ali' }]);
  isi('Kunjungan', 'VISIT_HEADERS', [
    visit('v1', 'p1', T, { no_rm: '000001', nama_pasien: 'Siti', record_id: 'r1', status: 'selesai', wajib_steril: 'ya', oleh_selesai: 'Budi' }),
    visit('v2', 'p2', T, { no_rm: '000002', nama_pasien: 'Ali', oleh_registrasi: 'Budi' })
  ]);
  isi('RekamMedis', 'RECORD_HEADERS', [
    rm('r1', 'p1', T, { no_rm: '000001', nama_pasien: 'Siti', layanan: 'Bekam Basah, Gurah', terapis_tindakan_1: 'Budi', terapis_tindakan_2: 'Ani' }),
    rm('r0', 'p1', '2026-03-01', { no_rm: '000001', nama_pasien: 'Siti', layanan: 'Gurah', terapis_tindakan_1: 'Ani' }),
    rm('r3', '', T, { no_rm: '1', nama_pasien: 'Siti', terapis: 'Mantan', layanan: 'Gurah', terapis_tindakan_1: 'Mantan' }) // data lama tanpa patient_id
  ]);
  isi('Booking', 'BOOKING_HEADERS', [
    { id: 'b1', tanggal: T, jam: '09:00', status: 'Datang', terapis: 'Budi', patient_id: 'p1' }, { id: 'b2', tanggal: T, jam: '10:00', status: 'Batal', terapis: 'Ani', patient_id: 'p2' }
  ]);
  isi('Sterilisasi', 'STERIL_HEADERS', [{ id: 's1', tanggal: T, visit_id: 'v1', tindakan: 'Gurah', terapis: 'Ani', alat: 'Tidak memakai alat', petugas: 'Budi' }]);
}

test('rincian: nama pasien per kunjungan, terbaru di atas; disembunyikan tanpa hak lihat pasien', () => {
  const { gas, own, isi, lap, tabel } = setup();
  isiFilter(isi);
  const t = tabel(lap('2026-03-01', T), 'rincian', 'Daftar');
  assert.deepEqual(t.kolom.map(k => k[0]), ['Tanggal', 'No RM', 'Pasien', 'Konsultasi', 'Tindakan', 'Antrean']);
  assert.equal(t.baris.length, 4);
  assert.deepEqual(t.baris.find(b => b[5] === 'Selesai'), [T, '000001', 'Siti', 'Ani', 'Bekam Basah (Budi), Gurah (Ani)', 'Selesai']);
  assert.deepEqual(t.baris.find(b => b[5] === 'Registrasi'), [T, '000002', 'Ali', '', '', 'Registrasi']);
  assert.deepEqual(t.baris[3], ['2026-03-01', '000001', 'Siti', 'Ani', 'Gurah (Ani)', 'Tanpa antrean']);
  gas.post({ action: 'update_level', token: own, id: 'terapis', data: { hak: ['lihat_laporan'] } });
  const ani = login(gas, 'ani', '111111').data.token;
  const lain = lap('2026-03-01', T, ani);
  assert.ok(!JSON.stringify(lain).includes('Siti'));
  assert.deepEqual(tabel(lain, 'rincian', 'Daftar').kolom.map(k => k[0]), ['Tanggal', 'No RM', 'Konsultasi', 'Tindakan', 'Antrean']);
  assert.equal(lap(T, T, ani, { pasien: 'p1' }).code, 'FORBIDDEN');
});

test('filter terapis: hanya kunjungan yang ia tangani dan tindakannya sendiri, di semua bagian', () => {
  const { isi, lap, tabel, kartu } = setup();
  isiFilter(isi);
  const r = lap(T, T, undefined, { terapis: 'Budi' });
  assert.deepEqual(r.data.filter, { terapis: 'Budi', pasien: '' });
  assert.deepEqual(r.data.terapis, ['Ani', 'Budi', 'Mantan']);
  const k = kartu(r);
  assert.deepEqual([k.Kunjungan, k.Tindakan, k['Kunjungan pertama'], k['Kehadiran booking'][0]], [[1, 0], [1, 0], [0, 0], 100]);
  assert.equal(k['Pasien baru didaftarkan'], undefined);
  assert.deepEqual(tabel(r, 'tindakan', 'Tindakan').baris, [['Bekam Basah', 1, 100]]);
  assert.deepEqual(tabel(r, 'staf', 'Pekerjaan').baris, [['Budi', '-', 1, 0, 1, 1, 1]]); // registrasi pasien lain tetap terhitung
  assert.deepEqual(tabel(r, 'staf', 'Tindakan per').baris, [['Budi', 1, 1]]);
  assert.deepEqual(tabel(r, 'staf', 'Tindakan per').kolom.map(x => x[0]), ['Nama', 'Bekam Basah', 'Jumlah']);
  assert.deepEqual(tabel(r, 'booking', 'Booking per terapis').baris.map(x => x[0]), ['Budi']);
  assert.deepEqual(tabel(r, 'steril', 'Kelengkapan').baris, [['Sudah diisi', 0, 0], ['Belum diisi', 1, 100]]);
  assert.deepEqual(tabel(r, 'steril', 'Keterangan').baris, []);
  assert.deepEqual(tabel(r, 'hadir', 'Jadwal').baris.map(x => x[0]), ['Budi']);
  assert.deepEqual(kartu(lap(T, T, undefined, { terapis: 'Ani' })).Kunjungan, [1, 1]);
});

test('filter pasien: termasuk data lama tanpa patient_id; bisa digabung dengan terapis; pasien salah ditolak', () => {
  const { isi, lap, tabel, kartu, bagian } = setup();
  isiFilter(isi);
  const r = lap(T, T, undefined, { pasien: 'p1' });
  assert.equal(r.data.filter.pasien, 'Siti (000001)');
  assert.deepEqual(kartu(r).Kunjungan, [2, 1]);
  assert.deepEqual(tabel(r, 'rincian', 'Daftar').baris.map(b => b[2]), ['Siti', 'Siti']);
  assert.deepEqual(tabel(r, 'booking', 'Booking per status').baris, [['Datang', 1, 100]]);
  assert.deepEqual(tabel(r, 'steril', 'Petugas').baris, [['Budi', '-', 1]]);
  assert.deepEqual(tabel(r, 'staf', 'Pekerjaan').baris.map(x => x[0]).sort(), ['Ani', 'Budi', 'Depan', 'Mantan']);
  assert.equal(bagian(r, 'hadir'), undefined);
  const dua = lap(T, T, undefined, { pasien: 'p1', terapis: 'Mantan' });
  assert.deepEqual(kartu(dua).Kunjungan, [1, 0]);
  assert.deepEqual(kartu(lap(T, T, undefined, { pasien: 'p2', terapis: 'Ani' })).Kunjungan, [0, 0]);
  assert.match(lap(T, T, undefined, { pasien: 'x' }).error, /tidak ditemukan/);
});

test('ribuan baris tetap selesai cepat', () => {
  const { isi, lap, kartu } = setup();
  const list = Array.from({ length: 6000 }, (_, i) => rm(`r${i}`, String(i % 3000), `2026-0${1 + i % 6}-1${i % 10}`, { layanan: 'Gurah' }));
  isi('RekamMedis', 'RECORD_HEADERS', list);
  const t0 = Date.now();
  assert.equal(kartu(lap('2026-01-01', '2026-06-30')).Kunjungan[0], 6000);
  assert.ok(Date.now() - t0 < 3000, `${Date.now() - t0} ms`);
});

function loadApp() {
  const app = { console, document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
  vm.createContext(app);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8') + '\n;globalThis.__x = { state };', app);
  return app;
}
const plain = v => JSON.parse(JSON.stringify(v));

test('app.js: periode, termasuk awal tahun dan Ahad', () => {
  const app = loadApp();
  const r = (p, t) => plain(app.laporanRange(p, t));
  assert.deepEqual(r('hari', T), [T, T]);
  assert.deepEqual(r('minggu', '2026-03-08'), [T, '2026-03-08']);
  assert.deepEqual(r('bulan', '2026-03-08'), ['2026-03-01', '2026-03-08']);
  assert.deepEqual(r('bulan-lalu', '2026-01-31'), ['2025-12-01', '2025-12-31']);
  assert.deepEqual(r('bulan-lalu', '2024-03-31'), ['2024-02-01', '2024-02-29']);
  assert.deepEqual(r('tahun', T), ['2026-01-01', T]);
});

test('app.js: tabel di layar, cetak, dan Excel; teks dari data di-escape; angka Excel tetap angka', () => {
  const app = loadApp();
  const t = { judul: 'X', batang: 1, kolom: [['Nama', 'teks'], ['Jumlah', 'angka'], ['Tanggal', 'tanggal']], baris: [['<b>A</b>', 4, T], ['B', null, T]] };
  const b = { id: 'x', judul: 'Bagian', catatan: ['<i>c</i>'], tabel: [t] };
  const lap = { mulai: T, akhir: T, lalu: { mulai: '2026-03-01', akhir: '2026-03-01' }, bagian: [b] };
  for (const html of [app.renderLaporanBagian(b), app.laporanPrintHtml(lap, [b])]) {
    assert.ok(html.includes('&lt;b&gt;A') && !html.includes('<b>A') && !html.includes('<i>c'));
    assert.ok(html.includes('Senin, '));
  }
  assert.ok(!app.laporanPrintHtml(lap, [b]).includes('background'));
  const rows = plain(app.laporanSheetRows(b, lap));
  assert.strictEqual(rows[5][1], 4);
  assert.strictEqual(rows[6][1], null);
  const ring = { id: 'ringkasan', judul: 'Ringkasan', catatan: [], kartu: [{ label: 'Kehadiran', nilai: 75, sebelumnya: null, satuan: '%' }] };
  assert.deepEqual(plain(app.laporanTables(ring, lap))[0].baris, [['Kehadiran (%)', 75, null]]);
  assert.equal(app.laporanBanding({ nilai: 10, sebelumnya: 8, satuan: '' }), 'sebelumnya 8 (+25%)');
  assert.equal(app.laporanBanding({ nilai: 10, sebelumnya: 0, satuan: '' }), 'sebelumnya 0');
});

test('app.js: filter ikut tercetak dan masuk Excel; tabel panjang dipotong hanya di layar', () => {
  const app = loadApp();
  const b = { id: 'rincian', judul: 'Rincian', catatan: [], tabel: [{ judul: 'X', kolom: [['No RM', 'teks']], baris: Array.from({ length: 501 }, (_, i) => [`rm-${i}-`]) }] };
  const lap = { mulai: T, akhir: T, lalu: { mulai: T, akhir: T }, filter: { terapis: '<b>Ani', pasien: 'Siti (000001)' }, bagian: [b] };
  const cetak = app.laporanPrintHtml(lap, [b]);
  assert.match(cetak, /Terapis: &lt;b&gt;Ani • Pasien: Siti \(000001\)/);
  assert.ok(cetak.includes('rm-500-'));
  assert.match(plain(app.laporanSheetRows(b, lap))[1][0], /Terapis: <b>Ani • Pasien: Siti/);
  const layar = app.renderLaporanBagian(b);
  assert.ok(layar.includes('rm-499-') && !layar.includes('rm-500-') && layar.includes('1 baris lainnya'));
});
