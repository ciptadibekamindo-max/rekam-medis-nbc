/**
 * Backend REST API Google Apps Script — Rekam Medis Rumah Sehat NBC
 * Arsitektur: Decoupled (tanpa iframe / HtmlService)
 * Database: Supabase SQL (utama) atau Google Sheets (fallback/alternatif)
 * Integrasi: Server-side proxy WhatsApp API
 */

const PATIENT_HEADERS = [
  'id', 'no_rm', 'created_at', 'nama', 'no_wa',
  'jenis_kelamin', 'tgl_lahir', 'alamat', 'riwayat_alergi'
];

const RECORD_HEADERS = [
  'id', 'created_at', 'patient_id', 'no_rm', 'nama_pasien', 'no_wa',
  'tanggal_kunjungan', 'terapis', 'keluhan_utama',
  'tcm_wang_lidah', 'tcm_wen_suara', 'tcm_wen_tanya', 'tcm_qie_nadi',
  'tcm_diferensiasi_sindrom', 'thibun_mizaj',
  'vital_tensi', 'vital_nadi_bpm', 'layanan', 'titik_terapi',
  'resep_herbal', 'anjuran_edukasi', 'jadwal_kontrol', 'wa_terkirim',
  // Cek darah (opsional) — kolom baru selalu di ujung kanan
  'lab_gula_darah', 'lab_gula_jenis', 'lab_asam_urat', 'lab_kolesterol', 'lab_hemoglobin'
];

const LAB_GULA_JENIS = ['sewaktu', 'puasa', '2jpp'];

function getProp_(key) {
  return (PropertiesService.getScriptProperties().getProperty(key) || '').trim();
}

function getDbMode_() {
  const mode = getProp_('DB_MODE').toLowerCase();
  if (mode === 'supabase' || mode === 'sheets') return mode;
  return (getProp_('SUPABASE_URL') && getProp_('SUPABASE_SECRET_KEY')) ? 'supabase' : 'sheets';
}

function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function verifyToken_(token) {
  const expected = getProp_('APP_API_TOKEN');
  // Data rekam medis bersifat sensitif: wajib atur APP_API_TOKEN di Script Properties
  if (!expected) return false;
  return String(token || '') === expected;
}

function normalizePhone_(phone) {
  let clean = String(phone || '').replace(/\D/g, '');
  if (!clean) return '';
  if (clean.startsWith('0')) clean = '62' + clean.slice(1);
  if (clean.startsWith('8')) clean = '62' + clean;
  return clean;
}

function generateNoRm_() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const suffix = Utilities.getUuid().replace(/-/g, '').slice(0, 4).toUpperCase();
  return `NBC-${y}${m}${d}-${suffix}`;
}

// ---------------- Adapter Google Sheets ----------------
function getSpreadsheet_() {
  const id = getProp_('SPREADSHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

function getOrCreateSheet_(name, headers) {
  const ss = getSpreadsheet_();
  if (!ss) throw new Error('SPREADSHEET_ID belum diatur di Script Properties.');
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  return sheet;
}

function sheetToObjects_(name, headers) {
  const sheet = getOrCreateSheet_(name, headers);
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) return [];
  const head = values[0];
  return values.slice(1).map(row => {
    const obj = {};
    head.forEach((h, i) => {
      let val = row[i];
      if (val instanceof Date) val = val.toISOString();
      if (h === 'wa_terkirim') val = (val === true || String(val).toLowerCase() === 'true');
      obj[h] = val;
    });
    return obj;
  });
}

// Pastikan semua `headers` ada di baris 1. Header yang belum ada ditambahkan
// HANYA di ujung kanan (kolom lama tidak digeser). Mengembalikan header aktual.
function ensureHeaders_(sheet, headers) {
  const values = sheet.getDataRange().getValues();
  const current = (values[0] || []).map(h => String(h));
  while (current.length && current[current.length - 1] === '') current.pop();
  const missing = headers.filter(h => current.indexOf(h) < 0);
  if (missing.length) {
    sheet.getRange(1, current.length + 1, 1, missing.length).setValues([missing]);
  }
  return current.concat(missing);
}

function appendObjectToSheet_(name, headers, obj) {
  const sheet = getOrCreateSheet_(name, headers);
  const head = ensureHeaders_(sheet, headers);
  // Tulis berdasarkan header aktual sheet, bukan urutan konstanta
  const row = head.map(h => (obj[h] !== undefined && obj[h] !== null ? obj[h] : ''));
  sheet.appendRow(row);
  return obj;
}

function updateSheetFieldById_(name, headers, id, field, value) {
  const sheet = getOrCreateSheet_(name, headers);
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) return false;
  const head = values[0];
  const idIdx = head.indexOf('id');
  const colIdx = head.indexOf(field);
  if (idIdx < 0 || colIdx < 0) return false;
  for (let r = values.length - 1; r >= 1; r--) {
    if (String(values[r][idIdx]) === String(id)) {
      sheet.getRange(r + 1, colIdx + 1).setValue(value);
      return true;
    }
  }
  return false;
}

// Menimpa beberapa kolom pada baris dengan `id` tertentu, berdasarkan nama header
// baris 1 (bukan posisi). Field yang tidak ada di header diabaikan; tidak menambah kolom.
function updateSheetRowById_(name, headers, id, fields) {
  const sheet = getOrCreateSheet_(name, headers);
  const head = ensureHeaders_(sheet, headers);
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) return false;
  const idIdx = head.indexOf('id');
  if (idIdx < 0) return false;
  for (let r = values.length - 1; r >= 1; r--) {
    if (String(values[r][idIdx]) === String(id)) {
      Object.keys(fields).forEach(field => {
        const colIdx = head.indexOf(field);
        if (colIdx < 0 || field === 'id') return;
        const val = fields[field];
        sheet.getRange(r + 1, colIdx + 1).setValue(val !== undefined && val !== null ? val : '');
      });
      return true;
    }
  }
  return false;
}

function deleteSheetRowById_(name, headers, id) {
  const sheet = getOrCreateSheet_(name, headers);
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) return false;
  const idIdx = values[0].indexOf('id');
  if (idIdx < 0) return false;
  for (let r = values.length - 1; r >= 1; r--) {
    if (String(values[r][idIdx]) === String(id)) {
      sheet.deleteRow(r + 1);
      return true;
    }
  }
  return false;
}

// ---------------- Adapter Supabase SQL (REST API) ----------------
function supabaseRequest_(tablePath, method, bodyObj) {
  const baseUrl = getProp_('SUPABASE_URL').replace(/\/$/, '');
  const secretKey = getProp_('SUPABASE_SECRET_KEY');
  if (!baseUrl || !secretKey) {
    throw new Error('SUPABASE_URL atau SUPABASE_SECRET_KEY belum diatur di Script Properties.');
  }
  const options = {
    method: method || 'GET',
    muteHttpExceptions: true,
    headers: {
      // Secret key format baru (sb_secret_...) wajib di header apikey, BUKAN Bearer JWT
      'apikey': secretKey,
      'Content-Type': 'application/json',
      'Prefer': 'return=representation'
    }
  };
  if (bodyObj !== undefined) {
    options.payload = JSON.stringify(bodyObj);
  }
  const res = UrlFetchApp.fetch(`${baseUrl}/rest/v1/${tablePath}`, options);
  const code = res.getResponseCode();
  const text = res.getContentText();
  if (code >= 400) {
    throw new Error(`Supabase HTTP ${code}: ${text}`);
  }
  return text ? JSON.parse(text) : null;
}

// ---------------- Proxy API WhatsApp (Server-side) ----------------
function sendWhatsApp_(target, message) {
  const url = getProp_('WA_API_URL');
  const token = getProp_('WA_API_TOKEN');
  const provider = (getProp_('WA_PROVIDER') || 'generic').toLowerCase();

  if (!url || !token) {
    return { ok: false, skipped: true, error: 'WA_API_URL atau WA_API_TOKEN belum diatur.' };
  }
  const phone = normalizePhone_(target);
  if (!phone) {
    return { ok: false, error: 'Nomor WhatsApp tujuan kosong/tidak valid.' };
  }

  let headers = { 'Content-Type': 'application/json' };
  let payload = {};

  if (provider === 'bearer') {
    headers['Authorization'] = `Bearer ${token}`;
    payload = { target: phone, message: message };
  } else if (provider === 'woowa') {
    // Sesuaikan nama field (mis. key / phone_no / message) dengan dokumentasi akun WooWa CRM Anda
    payload = { key: token, phone_no: phone, message: message };
  } else {
    // Format gateway generik
    headers['Authorization'] = token;
    payload = { target: phone, message: message };
  }

  const res = UrlFetchApp.fetch(url, {
    method: 'POST',
    muteHttpExceptions: true,
    headers: headers,
    payload: JSON.stringify(payload)
  });
  const status = res.getResponseCode();
  return {
    ok: status >= 200 && status < 300,
    status: status,
    body: res.getContentText()
  };
}

// ---------------- Operasi Data Terpadu ----------------
// Field rekam medis yang berasal dari input form (dipakai create & update).
// Tidak memuat id, created_at, dan wa_terkirim.
function buildRecordFields_(d) {
  const gula = cleanLabValue_(d.lab_gula_darah);
  return {
    patient_id: d.patient_id || null,
    no_rm: String(d.no_rm || ''),
    nama_pasien: String(d.nama_pasien || '').trim(),
    no_wa: normalizePhone_(d.no_wa),
    tanggal_kunjungan: d.tanggal_kunjungan || Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd'),
    terapis: String(d.terapis || '').trim(),
    keluhan_utama: String(d.keluhan_utama || '').trim(),
    tcm_wang_lidah: String(d.tcm_wang_lidah || '').trim(),
    tcm_wen_suara: String(d.tcm_wen_suara || '').trim(),
    tcm_wen_tanya: String(d.tcm_wen_tanya || '').trim(),
    tcm_qie_nadi: String(d.tcm_qie_nadi || '').trim(),
    tcm_diferensiasi_sindrom: String(d.tcm_diferensiasi_sindrom || '').trim(),
    thibun_mizaj: String(d.thibun_mizaj || '').trim(),
    vital_tensi: String(d.vital_tensi || '').trim(),
    vital_nadi_bpm: String(d.vital_nadi_bpm || '').trim(),
    layanan: String(d.layanan || '').trim(),
    titik_terapi: String(d.titik_terapi || '').trim(),
    resep_herbal: String(d.resep_herbal || '').trim(),
    anjuran_edukasi: String(d.anjuran_edukasi || '').trim(),
    jadwal_kontrol: d.jadwal_kontrol || null,
    lab_gula_darah: gula,
    lab_gula_jenis: gula && LAB_GULA_JENIS.indexOf(d.lab_gula_jenis) >= 0 ? d.lab_gula_jenis : '',
    lab_asam_urat: cleanLabValue_(d.lab_asam_urat),
    lab_kolesterol: cleanLabValue_(d.lab_kolesterol),
    lab_hemoglobin: cleanLabValue_(d.lab_hemoglobin)
  };
}

// Nilai cek darah: koma desimal diganti titik ("5,6" → 5.6). Angka dikembalikan
// sebagai Number agar Sheets tidak menafsirkan teks menurut locale (mis. "12.5"
// dibaca sebagai tanggal di locale Indonesia). Selain angka tetap teks; kosong → ''.
function cleanLabValue_(v) {
  const s = String(v === undefined || v === null ? '' : v).trim().replace(',', '.');
  if (!s) return '';
  const n = Number(s);
  return Number.isFinite(n) ? n : s;
}

function listPatients_(q) {
  const mode = getDbMode_();
  let rows = mode === 'supabase'
    ? supabaseRequest_('patients?select=*&order=created_at.desc&limit=200', 'GET')
    : sheetToObjects_('Pasien', PATIENT_HEADERS).reverse();

  const keyword = String(q || '').trim().toLowerCase();
  if (keyword) {
    rows = rows.filter(r =>
      String(r.nama || '').toLowerCase().includes(keyword) ||
      String(r.no_rm || '').toLowerCase().includes(keyword) ||
      String(r.no_wa || '').toLowerCase().includes(keyword)
    );
  }
  return rows;
}

function listRecords_(q, patientId) {
  const mode = getDbMode_();
  let rows = mode === 'supabase'
    ? supabaseRequest_('medical_records?select=*&order=tanggal_kunjungan.desc,created_at.desc&limit=200', 'GET')
    : sheetToObjects_('RekamMedis', RECORD_HEADERS).reverse();

  if (patientId) {
    rows = rows.filter(r => String(r.patient_id) === String(patientId));
  }
  const keyword = String(q || '').trim().toLowerCase();
  if (keyword) {
    rows = rows.filter(r =>
      String(r.nama_pasien || '').toLowerCase().includes(keyword) ||
      String(r.no_rm || '').toLowerCase().includes(keyword) ||
      String(r.keluhan_utama || '').toLowerCase().includes(keyword) ||
      String(r.tcm_diferensiasi_sindrom || '').toLowerCase().includes(keyword) ||
      String(r.layanan || '').toLowerCase().includes(keyword)
    );
  }
  return rows;
}

function getDashboard_() {
  const mode = getDbMode_();
  const patients = listPatients_('');
  const records = listRecords_('', '');
  const now = new Date();
  const ymPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const kunjunganBulanIni = records.filter(r => String(r.tanggal_kunjungan || '').startsWith(ymPrefix)).length;

  return {
    totalPasien: patients.length,
    totalKunjungan: records.length,
    kunjunganBulanIni: kunjunganBulanIni,
    dbMode: mode
  };
}

// ---------------- Handler HTTP GET & POST ----------------
function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    const action = p.action || 'ping';

    if (action === 'ping') {
      return jsonResponse_({
        ok: true,
        service: 'Rumah Sehat NBC - Rekam Medis TCM & Thibun Nabawi',
        dbMode: getDbMode_(),
        timestamp: new Date().toISOString()
      });
    }

    if (!verifyToken_(p.token)) {
      return jsonResponse_({ ok: false, error: 'Token tidak valid atau APP_API_TOKEN belum diatur di Script Properties.' });
    }

    if (action === 'dashboard') {
      return jsonResponse_({ ok: true, data: getDashboard_() });
    }
    if (action === 'list_patients') {
      return jsonResponse_({ ok: true, data: listPatients_(p.q || '') });
    }
    if (action === 'list_records') {
      return jsonResponse_({ ok: true, data: listRecords_(p.q || '', p.patient_id || '') });
    }

    return jsonResponse_({ ok: false, error: `Action GET tidak dikenali: ${action}` });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');

    if (!verifyToken_(body.token)) {
      return jsonResponse_({ ok: false, error: 'Token tidak valid atau APP_API_TOKEN belum diatur di Script Properties.' });
    }

    const action = body.action || '';
    const mode = getDbMode_();

    if (action === 'create_patient') {
      const d = body.data || {};
      if (!d.nama || !d.no_wa) {
        return jsonResponse_({ ok: false, error: 'Nama dan nomor WhatsApp wajib diisi.' });
      }
      const row = {
        id: Utilities.getUuid(),
        no_rm: d.no_rm || generateNoRm_(),
        created_at: new Date().toISOString(),
        nama: String(d.nama).trim(),
        no_wa: normalizePhone_(d.no_wa),
        jenis_kelamin: d.jenis_kelamin || 'L',
        tgl_lahir: d.tgl_lahir || null,
        alamat: String(d.alamat || '').trim(),
        riwayat_alergi: String(d.riwayat_alergi || '').trim()
      };
      if (mode === 'supabase') {
        const inserted = supabaseRequest_('patients', 'POST', row);
        return jsonResponse_({ ok: true, data: inserted[0] });
      }
      appendObjectToSheet_('Pasien', PATIENT_HEADERS, row);
      return jsonResponse_({ ok: true, data: row });
    }

    if (action === 'create_record') {
      const d = body.data || {};
      if (!d.nama_pasien || !d.keluhan_utama) {
        return jsonResponse_({ ok: false, error: 'Nama pasien dan keluhan utama wajib diisi.' });
      }
      const row = Object.assign({
        id: Utilities.getUuid(),
        created_at: new Date().toISOString()
      }, buildRecordFields_(d), { wa_terkirim: false });

      let saved = row;
      if (mode === 'supabase') {
        const inserted = supabaseRequest_('medical_records', 'POST', row);
        saved = inserted[0];
      } else {
        appendObjectToSheet_('RekamMedis', RECORD_HEADERS, row);
      }

      let waResult = null;
      if (body.sendWa && body.waMessage) {
        waResult = sendWhatsApp_(row.no_wa, body.waMessage);
        if (waResult && waResult.ok) {
          if (mode === 'supabase') {
            supabaseRequest_(`medical_records?id=eq.${encodeURIComponent(saved.id)}`, 'PATCH', { wa_terkirim: true });
          } else {
            updateSheetFieldById_('RekamMedis', RECORD_HEADERS, saved.id, 'wa_terkirim', true);
          }
          saved.wa_terkirim = true;
        }
      }

      return jsonResponse_({ ok: true, data: saved, waResult: waResult });
    }

    if (action === 'update_patient') {
      const d = body.data || {};
      if (!body.id) return jsonResponse_({ ok: false, error: 'Parameter id wajib diisi.' });
      const nama = String(d.nama || '').trim();
      const noWa = normalizePhone_(d.no_wa);
      if (!nama || !noWa) {
        return jsonResponse_({ ok: false, error: 'Nama dan nomor WhatsApp wajib diisi.' });
      }
      // no_rm, id, created_at sengaja tidak ikut diubah
      const fields = {
        nama: nama,
        no_wa: noWa,
        jenis_kelamin: d.jenis_kelamin || 'L',
        tgl_lahir: d.tgl_lahir || null,
        alamat: String(d.alamat || '').trim(),
        riwayat_alergi: String(d.riwayat_alergi || '').trim()
      };
      // Rekam medis menyimpan salinan nama & WA: ikut diperbarui
      const recordFields = { nama_pasien: nama, no_wa: noWa };

      if (mode === 'supabase') {
        const enc = encodeURIComponent(body.id);
        const updated = supabaseRequest_(`patients?id=eq.${enc}`, 'PATCH', fields);
        if (!updated || !updated.length) return jsonResponse_({ ok: false, error: 'Data tidak ditemukan.' });
        const recs = supabaseRequest_(`medical_records?patient_id=eq.${enc}`, 'PATCH', recordFields) || [];
        return jsonResponse_({ ok: true, data: updated[0], recordsUpdated: recs.length });
      }

      if (!updateSheetRowById_('Pasien', PATIENT_HEADERS, body.id, fields)) {
        return jsonResponse_({ ok: false, error: 'Data tidak ditemukan.' });
      }
      const ownRecords = sheetToObjects_('RekamMedis', RECORD_HEADERS)
        .filter(r => String(r.patient_id) === String(body.id));
      ownRecords.forEach(r => updateSheetRowById_('RekamMedis', RECORD_HEADERS, r.id, recordFields));
      const patient = sheetToObjects_('Pasien', PATIENT_HEADERS).find(p => String(p.id) === String(body.id));
      return jsonResponse_({ ok: true, data: patient, recordsUpdated: ownRecords.length });
    }

    if (action === 'update_record') {
      const d = body.data || {};
      if (!body.id) return jsonResponse_({ ok: false, error: 'Parameter id wajib diisi.' });
      if (!String(d.nama_pasien || '').trim() || !String(d.keluhan_utama || '').trim()) {
        return jsonResponse_({ ok: false, error: 'Nama pasien dan keluhan utama wajib diisi.' });
      }
      const fields = buildRecordFields_(d);
      if (mode === 'supabase') {
        const updated = supabaseRequest_(`medical_records?id=eq.${encodeURIComponent(body.id)}`, 'PATCH', fields);
        if (!updated || !updated.length) return jsonResponse_({ ok: false, error: 'Data tidak ditemukan.' });
        return jsonResponse_({ ok: true, data: updated[0] });
      }
      if (!updateSheetRowById_('RekamMedis', RECORD_HEADERS, body.id, fields)) {
        return jsonResponse_({ ok: false, error: 'Data tidak ditemukan.' });
      }
      return jsonResponse_({ ok: true, data: Object.assign({ id: body.id }, fields) });
    }

    if (action === 'notify_wa') {
      const wa = sendWhatsApp_(body.target, body.message);
      if (wa.ok && body.recordId) {
        if (mode === 'supabase') {
          supabaseRequest_(`medical_records?id=eq.${encodeURIComponent(body.recordId)}`, 'PATCH', { wa_terkirim: true });
        } else {
          updateSheetFieldById_('RekamMedis', RECORD_HEADERS, body.recordId, 'wa_terkirim', true);
        }
      }
      return jsonResponse_(wa);
    }

    if (action === 'delete_record') {
      if (!body.id) return jsonResponse_({ ok: false, error: 'Parameter id wajib diisi.' });
      if (mode === 'supabase') {
        supabaseRequest_(`medical_records?id=eq.${encodeURIComponent(body.id)}`, 'DELETE');
      } else {
        deleteSheetRowById_('RekamMedis', RECORD_HEADERS, body.id);
      }
      return jsonResponse_({ ok: true, id: body.id });
    }

    return jsonResponse_({ ok: false, error: `Action POST tidak dikenali: ${action}` });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message });
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}