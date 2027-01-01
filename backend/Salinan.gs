/**
 * Salinan otomatis database klinik setiap malam ke Google Drive.
 *
 * Dipasang sebagai proyek Apps Script TERPISAH dari Code.gs, karena butuh izin Google Drive.
 * Dengan begitu aplikasi klinik tidak ikut terhenti bila izinnya bermasalah.
 *
 * Script Properties yang diisi tangan: SPREADSHEET_ID (ID atau alamat lengkap Google Sheets klinik).
 * Lalu jalankan `pasangSalinan` satu kali. FOLDER_ID dan DAFTAR_SALINAN diisi sendiri oleh skrip.
 */
const SIMPAN_SALINAN = 14;
const JAM_SALINAN = 22; // berjalan antara pukul 22.00 dan 23.00 WIB, setelah klinik tutup
const NAMA_FOLDER = 'Salinan Rekam Medis NBC';
const PERCOBAAN = 3;
// Harus sama dengan SALINAN_HEADERS di Code.gs (dijaga tests/salinan.test.js)
const STATUS_HEADERS = ['id', 'jam_coba', 'status', 'galat', 'jam_berhasil', 'nama_salinan', 'jumlah_pasien'];

function props_() {
  return PropertiesService.getScriptProperties();
}

function idSheets_() {
  const isi = String(props_().getProperty('SPREADSHEET_ID') || '').trim();
  const id = (/\/d\/([\w-]+)/.exec(isi) || [])[1] || isi;
  if (!id) throw new Error('SPREADSHEET_ID belum diisi di Project Settings > Script Properties.');
  return id;
}

// Dijalankan tangan satu kali: meminta izin, memasang pengatur waktu, dan membuat salinan pertama.
// Aman dijalankan ulang; pengatur waktu lama milik proyek ini diganti.
function pasangSalinan() {
  idSheets_();
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'salinMalam').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('salinMalam').timeBased().inTimezone('Asia/Jakarta').everyDays(1).atHour(JAM_SALINAN).create();
  salinMalam();
  console.log(`Selesai. Salinan ada di Google Drive, folder "${NAMA_FOLDER}".`);
}

function salinMalam() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sumber = SpreadsheetApp.openById(idSheets_());
    try {
      const hasil = buatSalinan_(sumber);
      const lama = bacaStatus_(sumber);
      const turun = Number(lama.jumlah_pasien) > 0 && hasil.pasien < Number(lama.jumlah_pasien) * 0.9;
      // Data mungkin terhapus: salinan lama jangan dibuang sampai Administrator memeriksa
      if (!turun) buangLama_();
      tulisStatus_(sumber, {
        status: turun ? 'Peringatan' : 'Berhasil',
        galat: turun ? `Jumlah pasien turun dari ${lama.jumlah_pasien} menjadi ${hasil.pasien}.` : '',
        jam_berhasil: new Date().toISOString(), nama_salinan: hasil.nama,
        // Angka pembanding tidak ikut turun, supaya peringatan berulang tiap malam
        jumlah_pasien: turun ? lama.jumlah_pasien : hasil.pasien
      });
    } catch (err) {
      tulisStatus_(sumber, { status: 'Gagal', galat: String(err.message).slice(0, 200) });
      throw err; // Google mengirim email ke pemilik skrip bila pemicu waktu gagal
    }
  } finally {
    lock.releaseLock();
  }
}

// Jalankan tangan setelah memastikan jumlah pasien memang benar berkurang
function terimaJumlahPasien() {
  const sumber = SpreadsheetApp.openById(idSheets_());
  tulisStatus_(sumber, { status: 'Berhasil', galat: '', jumlah_pasien: hitungBaris_(sumber).Pasien || 0 });
}

function folder_() {
  const id = props_().getProperty('FOLDER_ID');
  if (id) {
    try {
      const f = DriveApp.getFolderById(id);
      if (!f.isTrashed()) return f;
    } catch (err) { /* folder sudah dihapus: buat baru */ }
  }
  const baru = DriveApp.createFolder(NAMA_FOLDER); // folder baru hanya bisa dibuka pemiliknya
  props_().setProperty('FOLDER_ID', baru.getId());
  return baru;
}

// Jumlah baris data tiap sheet, tanpa sheet status milik skrip ini
function hitungBaris_(ss) {
  const out = {};
  ss.getSheets().forEach(s => { if (s.getName() !== 'Salinan') out[s.getName()] = Math.max(0, s.getLastRow() - 1); });
  return out;
}

function buatSalinan_(sumber) {
  const nama = `Salinan Rekam Medis ${Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH.mm')}`;
  const folder = folder_();
  let galat;
  for (let i = 0; i < PERCOBAAN; i++) {
    if (i) Utilities.sleep(20000);
    let file = null;
    try {
      const sebelum = hitungBaris_(sumber);
      file = DriveApp.getFileById(sumber.getId()).makeCopy(nama, folder);
      const salinan = hitungBaris_(SpreadsheetApp.openById(file.getId()));
      // Petugas bisa saja masih menyimpan data: jumlahnya boleh di antara sebelum dan sesudah
      const sesudah = hitungBaris_(sumber);
      const beda = Object.keys(sebelum).find(n => !(salinan[n] >= Math.min(sebelum[n], sesudah[n]) && salinan[n] <= Math.max(sebelum[n], sesudah[n])));
      if (beda) throw new Error(`Isi salinan tidak lengkap (sheet ${beda}).`);
      props_().setProperty('DAFTAR_SALINAN', JSON.stringify(daftar_().concat(file.getId())));
      return { nama: nama, pasien: salinan.Pasien || 0 };
    } catch (err) {
      galat = err;
      if (file) file.setTrashed(true); // salinan cacat yang baru saja dibuat
    }
  }
  throw galat;
}

// ID salinan buatan skrip ini, lama → baru. File lain di folder itu tidak pernah disentuh.
function daftar_() {
  return JSON.parse(props_().getProperty('DAFTAR_SALINAN') || '[]');
}

function buangLama_() {
  const daftar = daftar_();
  const buang = daftar.slice(0, -SIMPAN_SALINAN);
  buang.forEach(id => {
    try {
      DriveApp.getFileById(id).setTrashed(true);
    } catch (err) {
      console.log(`Salinan lama tidak ditemukan, dilewati: ${err.message}`); // sudah dihapus tangan
    }
  });
  if (buang.length) props_().setProperty('DAFTAR_SALINAN', JSON.stringify(daftar.slice(-SIMPAN_SALINAN)));
}

// Satu baris status di sheet Salinan; dibaca Code.gs untuk peringatan di aplikasi
function bacaStatus_(ss) {
  const sheet = ss.getSheetByName('Salinan');
  const out = {};
  if (!sheet || sheet.getLastRow() < 2) return out;
  const isi = sheet.getRange(2, 1, 1, STATUS_HEADERS.length).getValues()[0];
  STATUS_HEADERS.forEach((h, i) => { out[h] = isi[i]; });
  return out;
}

function tulisStatus_(ss, fields) {
  const isi = Object.assign(bacaStatus_(ss), { id: 'status', jam_coba: new Date().toISOString() }, fields);
  const sheet = ss.getSheetByName('Salinan') || ss.insertSheet('Salinan', ss.getSheets().length);
  sheet.getRange(1, 1, 2, STATUS_HEADERS.length)
    .setValues([STATUS_HEADERS, STATUS_HEADERS.map(h => (isi[h] === undefined ? '' : isi[h]))]);
}
