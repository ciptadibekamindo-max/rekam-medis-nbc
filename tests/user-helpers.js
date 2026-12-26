const { loadGas } = require('./gas-harness');

const USER_HEADERS = ['id', 'created_at', 'nama', 'username', 'pin_salt', 'pin_hash', 'role', 'jenis', 'no_wa', 'tampil_terapis', 'aktif'];
const ADMIN_PROPS = { ADMIN_USERNAME: 'admin', ADMIN_PIN: '123456' };

function rowObj(headers, row) {
  const o = {};
  headers.forEach((h, i) => { o[h] = row[i]; });
  return o;
}

// Buat baris pengguna siap pakai (PIN di-hash memakai hashPin_ dari Code.gs)
function userRow(gas, over = {}) {
  const base = {
    id: 'u-ter', created_at: '2026-12-01T00:00:00.000Z', nama: 'Ani Terapis', username: 'ani',
    pin: '111111', pin_salt: 'salt-ani', role: 'terapis', jenis: 'freelance', no_wa: '62811',
    tampil_terapis: true, aktif: true, ...over
  };
  base.pin_hash = gas.ctx.hashPin_(base.pin, base.pin_salt);
  return USER_HEADERS.map(h => base[h]);
}

function withUsers(rowsFn, props = {}) {
  const gas = loadGas({ props });
  gas.sheet('Pengguna') || gas.ctx.SpreadsheetApp.getActiveSpreadsheet().insertSheet('Pengguna');
  const sheet = gas.sheet('Pengguna');
  sheet.push(USER_HEADERS.slice());
  rowsFn(gas).forEach(r => sheet.push(r));
  return gas;
}

const login = (gas, username, pin) => gas.post({ action: 'login', username, pin });

// Anggap RM kunjungan sudah diisi; `layanan` '' = baru data awal (untuk tes yang hanya menguji perpindahan tahap)
function tandaiRm(gas, visitId, layanan = 'Gurah') {
  const s = gas.sheet('Kunjungan') || [[]];
  const row = s.find(r => r[s[0].indexOf('id')] === visitId);
  const i = s[0].indexOf('record_id');
  if (!row || row[i]) return;
  row[i] = `rm-${visitId}`;
  gas.ctx.appendObjectToSheet_('RekamMedis', ['id', 'layanan'], { id: row[i], layanan });
}

module.exports = { tandaiRm, USER_HEADERS, ADMIN_PROPS, userRow, withUsers, login, rowObj };
