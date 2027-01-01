// Harness uji lokal untuk backend/Code.gs: menjalankan Code.gs di Node `vm`
// dengan tiruan layanan Google Apps Script (Sheets, Properties, Lock, dll).
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const CODE_PATH = path.join(__dirname, '..', 'backend', 'Code.gs');

function makeSheet(data, name, formats) {
  // Seperti GAS: sheet baru punya 1000 baris; getRange di luar batas melempar error
  if (data.maxRows === undefined) data.maxRows = Math.max(1000, data.length);
  const ensureRow = (r) => { while (data.length < r) data.push([]); };
  const range = (row, col, numRows = 1, numCols = 1) => {
    if (row + numRows - 1 > data.maxRows) throw new Error('The coordinates of the range are outside the dimensions of the sheet.');
    return {
    getValues: () => Array.from({ length: numRows }, (_, i) => Array.from({ length: numCols },
      (_, j) => { const v = (data[row - 1 + i] || [])[col - 1 + j]; return v === undefined ? '' : v; })),
    setValue(v) {
      ensureRow(row);
      data[row - 1][col - 1] = v;
    },
    setNumberFormat(fmt) { if (formats) formats.push({ sheet: name, col, row, numRows, format: fmt }); return this; },
    setValues(vals) {
      for (let i = 0; i < numRows; i++) {
        ensureRow(row + i);
        for (let j = 0; j < numCols; j++) data[row - 1 + i][col - 1 + j] = vals[i][j];
      }
    }
  };
  };
  return {
    getDataRange: () => ({
      getValues: () => {
        const width = Math.max(0, ...data.map(r => r.length));
        return data.map(r => Array.from({ length: width }, (_, i) => (r[i] === undefined ? '' : r[i])));
      }
    }),
    getRange: range,
    getMaxRows: () => data.maxRows,
    insertRowsAfter: (after, n) => { data.maxRows += n; },
    getLastRow: () => data.length,
    getLastColumn: () => Math.max(0, ...data.map(r => r.length)),
    appendRow: (row) => { data.push(row.slice()); if (data.length > data.maxRows) data.maxRows = data.length; },
    deleteRow: (r) => { data.splice(r - 1, 1); }
  };
}

function loadGas({ props = {}, sheets = {} } = {}) {
  const allProps = { APP_API_TOKEN: 't', ...props };
  const store = {};
  for (const [name, rows] of Object.entries(sheets)) store[name] = rows.map(r => r.slice());

  let uuidCounter = 0;
  const cache = {};
  const formats = [];
  const fetchCalls = [];
  const sleeps = [];
  const ctx = {
    console,
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (k in allProps ? allProps[k] : null),
        setProperty: (k, v) => { allProps[k] = String(v); },
        deleteProperty: (k) => { delete allProps[k]; },
        getProperties: () => ({ ...allProps }),
        getKeys: () => Object.keys(allProps)
      })
    },
    LockService: {
      getScriptLock: () => {
        let held = false;
        return { waitLock: () => { held = true; }, hasLock: () => held, releaseLock: () => { held = false; } };
      }
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (k in cache ? cache[k] : null),
        put: (k, v) => { cache[k] = String(v); },
        remove: (k) => { delete cache[k]; }
      })
    },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (text) => ({ text, setMimeType() { return this; } })
    },
    Utilities: {
      sleep: (ms) => { sleeps.push(ms); },
      getUuid: () => `uuid-${++uuidCounter}-0000-0000-000000000000`,
      formatDate: (d, tz, fmt = 'yyyy-MM-dd') => fmt.replace('yyyy-MM-dd', d.toISOString().slice(0, 10)).replace('HH:mm', d.toISOString().slice(11, 16)),
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      // Seperti GAS: array byte bertanda (-128..127)
      computeDigest: (alg, str) => Array.from(crypto.createHash(alg).update(String(str), 'utf8').digest()).map(b => (b > 127 ? b - 256 : b))
    },
    SpreadsheetApp: {
      flush() {},
      getActiveSpreadsheet: () => ({
        getSheetByName: (name) => (store[name] ? makeSheet(store[name], name, formats) : null),
        insertSheet: (name) => { store[name] = []; return makeSheet(store[name], name, formats); }
      })
    },
    UrlFetchApp: {
      fetch: (url, opts) => {
        fetchCalls.push({ url, opts });
        const handler = ctx.__fetchHandler || (() => ({ code: 200, body: '[]' }));
        const { code, body } = handler(url, opts);
        return { getResponseCode: () => code, getContentText: () => body };
      }
    }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(CODE_PATH, 'utf8'), ctx, { filename: 'Code.gs' });

  return {
    ctx,
    fetchCalls,
    sleeps,
    onFetch: (fn) => { ctx.__fetchHandler = fn; },
    post: (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).text),
    get: (params) => JSON.parse(ctx.doGet({ parameter: params }).text),
    sheet: (name) => store[name],
    props: allProps,
    formats,
    cache
  };
}

module.exports = { loadGas };
