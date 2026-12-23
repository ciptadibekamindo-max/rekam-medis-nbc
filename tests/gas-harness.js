// Harness uji lokal untuk backend/Code.gs: menjalankan Code.gs di Node `vm`
// dengan tiruan layanan Google Apps Script (Sheets, Properties, Lock, dll).
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CODE_PATH = path.join(__dirname, '..', 'backend', 'Code.gs');

function makeSheet(data) {
  const ensureRow = (r) => { while (data.length < r) data.push([]); };
  const range = (row, col, numRows = 1, numCols = 1) => ({
    setValue(v) {
      ensureRow(row);
      data[row - 1][col - 1] = v;
    },
    setValues(vals) {
      for (let i = 0; i < numRows; i++) {
        ensureRow(row + i);
        for (let j = 0; j < numCols; j++) data[row - 1 + i][col - 1 + j] = vals[i][j];
      }
    }
  });
  return {
    getDataRange: () => ({
      getValues: () => {
        const width = Math.max(0, ...data.map(r => r.length));
        return data.map(r => Array.from({ length: width }, (_, i) => (r[i] === undefined ? '' : r[i])));
      }
    }),
    getRange: range,
    appendRow: (row) => { data.push(row.slice()); },
    deleteRow: (r) => { data.splice(r - 1, 1); }
  };
}

function loadGas({ props = {}, sheets = {} } = {}) {
  const allProps = { APP_API_TOKEN: 't', ...props };
  const store = {};
  for (const [name, rows] of Object.entries(sheets)) store[name] = rows.map(r => r.slice());

  let uuidCounter = 0;
  const fetchCalls = [];
  const ctx = {
    console,
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (k) => (k in allProps ? allProps[k] : null) })
    },
    LockService: {
      getScriptLock: () => {
        let held = false;
        return { waitLock: () => { held = true; }, hasLock: () => held, releaseLock: () => { held = false; } };
      }
    },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (text) => ({ text, setMimeType() { return this; } })
    },
    Utilities: {
      getUuid: () => `uuid-${++uuidCounter}-0000-0000-000000000000`,
      formatDate: (d) => d.toISOString().slice(0, 10)
    },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getSheetByName: (name) => (store[name] ? makeSheet(store[name]) : null),
        insertSheet: (name) => { store[name] = []; return makeSheet(store[name]); }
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
    onFetch: (fn) => { ctx.__fetchHandler = fn; },
    post: (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).text),
    get: (params) => JSON.parse(ctx.doGet({ parameter: params }).text),
    sheet: (name) => store[name]
  };
}

module.exports = { loadGas };
