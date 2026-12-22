# CLAUDE.md — Rekam Medis Rumah Sehat NBC
Selalu baca `PRD.md` sebelum merancang atau mengubah kode.
## Aturan Wajib (Decoupled: GitHub Pages + GAS REST API tanpa iframe)
1. Tanpa iframe / tanpa `HtmlService`. Jangan pernah memakai `google.script.run`.
2. Jangan pernah memakai `Content-Type: application/json`, `mode: &#39;no-cors&#39;`, atau `addCORSHeaders()`.
3. Semua request `POST` di `app.js` wajib memakai `Content-Type: text/plain;charset=utf-8` dan `redirect: &#39;follow&#39;`.
4. Jangan menaruh token, password, API key, `APP_API_TOKEN`, `WA_API_TOKEN`, atau `sb_secret_...`
di frontend, `PRD.md`, atau repo GitHub. Semua secret wajib di `PropertiesService.getScriptProperties()`.
5. Koneksi Supabase REST API dari GAS wajib mengirim key `sb_secret_...` di header `&#39;apikey&#39;`
(bukan `Authorization: Bearer`) dan meng-encode parameter URL dengan `encodeURIComponent()`.
6. Bungkus seluruh handler `doGet`/`doPost` di `backend/Code.gs` dengan `try / catch` dan
kembalikan JSON melalui `jsonResponse_()`.
7. Gunakan `LockService.getScriptLock()` (dengan `releaseLock()` di blok `finally`) untuk setiap
aksi tulis ke Google Sheets, serta tambahkan kolom baru hanya di ujung kanan header via `ensureHeaders_()`.
8. Frontend (`app.js`) wajib memakai `escapeHtml()`, event delegation `data-action`, serta
`setLoadingButton()` pada setiap submit/aksi API.
9. Pertahankan palet hijau (`#15803d`), putih, kuning (`#facc15`), merah (`#dc2626`) serta
desain cetak A4/A5 hemat tinta (hitam-putih, tanpa blok latar gelap).