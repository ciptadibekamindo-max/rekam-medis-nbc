# PRD: Rekam Medis Rumah Sehat NBC (TCM & Thibun Nabawi)

## 1. Tujuan & Pengguna
- **Masalah utama:** Pencatatan rekam medis terapi tradisional (TCM & Thibun Nabawi) masih sering tercecer di kertas atau terhambat tampilan Web App GAS berbasis iframe yang lambat di HP dan sulit diintegrasikan ke PWA/cetak struk medis.
- **Lokasi layanan:** Rumah Sehat NBC, Jl. Raya Serang Cibarusah, Serang Baru, Bekasi.
- **Peran pengguna:** Admin klinik, terapis tetap, dan terapis freelance. Setiap orang masuk dengan akun sendiri (nama pengguna + PIN 6 digit). Setiap akun punya satu **level**, dan hak akses diatur per level di menu **Pengaturan → Hak Akses** (khusus Administrator). Level bawaan: **Administrator** (selalu semua hak, satu-satunya yang mengelola pengguna & level, tidak bisa diubah), **Admin**, dan **Terapis**. Administrator bisa menambah level lain tanpa batas.
- **Layanan tercakup:** Akupunktur, Bekam Basah/Kering (Hijama), Totok Punggung, Gurah, Akupresure, Ruqyah, dan Herbal/Thibun Nabawi.

## 2. Stack & Arsitektur (Decoupled / Metode 2)
- **Frontend:** HTML5 + Tailwind CSS + Vanilla JS + PWA `manifest.json` (deploy gratis di GitHub Pages, tanpa iframe, tanpa `google.script.run`).
- **Backend:** Google Apps Script REST API (`backend/Code.gs`) yang hanya mengembalikan JSON via `ContentService`.
- **Database utama:** Supabase SQL (PostgreSQL) melalui REST API server-side (`sb_secret_...` di header `apikey`).
- **Database cadangan / alternatif:** Google Sheets (`Pasien` & `RekamMedis`) lewat `DB_MODE = sheets`.
- **Integrasi opsional:** API WhatsApp (proxy server-side di GAS untuk kompatibilitas gateway generik maupun WooWa CRM).
- **Menu Pasien:** tanpa pencarian hanya menampilkan 10 pasien baru terakhir; pencarian menampilkan paling banyak 50 kartu beserta jumlah yang cocok.
- **Pencarian pasien:** seluruh pasien dimuat sekali ke memori layar (tidak disimpan permanen, dihapus saat keluar), sehingga semua kotak pencarian langsung menampilkan hasil. Setelah itu layar mengirim `versi` dan server hanya membalas pasien yang berubah. Perubahan langsung di Google Sheets (di luar aplikasi) tampil setelah tombol Refresh ditekan atau halaman dimuat ulang.
- **Versi file:** `index.html` memuat `app.js?v=<8 huruf sidik isi>`; setiap `app.js` berubah, nilai `v` wajib ikut diganti (dijaga `tests/version.test.js`).
- **Huruf layar:** Noto Sans (`fonts/noto-sans-latin.woff2`, lisensi OFL, disimpan di repo). Ukuran diatur di `tailwind.config` `index.html`: keterangan `text-mini` 13px, label/tabel `text-xs` 14px, teks dan isian `text-sm` 16px (isian jangan di bawah 16px, iPhone akan memperbesar layar), judul 18–24px. Pengecualian: menu bawah HP 11px. Area cetak (`#print-content`) dikunci memakai huruf bawaan perangkat 14px/20px (`font-cetak`) agar hasil A4/A5 tidak bergeser.
- **Pertanyaan & pemberitahuan:** jangan memakai `confirm`/`alert`/`prompt` bawaan browser. Pertanyaan memakai `await tanyaUser({...})` (`#dialog-tanya`; merah untuk hapus/batal, kuning untuk peringatan), pemberitahuan memakai `showToast()`. Animasinya CSS ringan (≤ 0,35 detik) dan mengikuti setelan "kurangi gerakan" perangkat.
- **Navigasi:** sidebar putih di kiri untuk laptop/tablet (≥ 768px, bisa diciutkan, pilihan diingat per perangkat di `localStorage`), menu bawah untuk HP. Tombol Simpan RM selalu terlihat di bawah layar.

## 3. Skema Data
### Tabel `patients` (Sheet: `Pasien`)
`id` (UUID PK), `no_rm` (unik, teks 6 digit angka mis. `004522`; pasien baru = RM angka terbesar + 1; nomor lama `NBC-YYYYMMDD-XXXX` tetap berlaku), `created_at`, `nama`, `no_wa`, `jenis_kelamin`, `tgl_lahir`, `alamat`, `riwayat_alergi`, `keluhan_utama`, `tindakan_diinginkan` (keduanya opsional, diisi saat registrasi dan tampil di kartu pasien; tidak otomatis masuk RM. Pilihan tindakan: `Sesuai Hasil Konsultasi / Arahan Terapis` atau salah satu jenis layanan).

### Tabel `medical_records` (Sheet: `RekamMedis`)
`id` (UUID PK), `created_at`, `patient_id` (FK ke `patients.id`), `no_rm`, `nama_pasien`, `no_wa`, `tanggal_kunjungan`, `terapis`, `keluhan_utama`, `tcm_wang_lidah`, `tcm_wen_suara`, `tcm_wen_tanya`, `tcm_qie_nadi`, `tcm_diferensiasi_sindrom`, `thibun_mizaj`, `vital_tensi`, `vital_nadi_bpm`, `layanan`, `titik_terapi`, `resep_herbal`, `anjuran_edukasi`, `jadwal_kontrol`, `wa_terkirim`, `lab_gula_darah`, `lab_gula_jenis` (`sewaktu`/`puasa`/`2jpp`), `lab_asam_urat`, `lab_kolesterol`, `lab_hemoglobin`, `kategori_pasien`, `jumlah_sesi`, `jadwal_sesi`, `diagnosa_dokter`, `prognosis`, `terapis_tindakan_1`, `terapis_tindakan_2`.
- `terapis` = terapis konsultasi. Satu sesi maksimal 2 jenis tindakan (berbeda), disimpan berurutan di `layanan` (dipisah koma); terapisnya di `terapis_tindakan_1`/`_2` (wajib per tindakan, boleh orang yang sama). RM lama tanpa terapis tindakan tetap bisa disimpan selama `layanan` tidak diubah.
- `diagnosa_dokter` (opsional, teks) dan `prognosis` (opsional: `Baik` / `Cenderung Baik` / `Meragukan` / `Cenderung Buruk`) tampil di Riwayat dan cetak resume, tidak dikirim lewat WA.
- `kategori_pasien`: `perawatan` / `pengobatan` (kosong pada RM lama; wajib pada RM baru di form). Untuk `pengobatan`, `jumlah_sesi` 3–21 dan `jadwal_sesi` berisi tanggal `yyyy-MM-dd` dipisah koma, tanpa ganda, sebanyak `jumlah_sesi`. `update_record` tanpa field ini tidak mengubah nilai tersimpan. RM baru otomatis memuat jadwal dari program pasien yang masih berjalan.
- Kolom cek darah (`lab_*`) opsional, diisi bila ada indikasi. Di Google Sheets ditambahkan otomatis di ujung kanan oleh `ensureHeaders_()`.

### Tabel pengguna (Sheet: `Pengguna`)
`id`, `created_at`, `nama`, `username` (unik, huruf kecil), `pin_salt`, `pin_hash` (`sha256:<hex>`, PIN asli tidak disimpan), `role` (id level: `administrator`/`admin`/`terapis`/`lv_…`), `jenis` (`tetap`/`freelance`), `no_wa`, `tampil_terapis` (muncul di dropdown terapis), `aktif`, `hak_akses` (salinan hak level saat akun disimpan, **tidak dipakai** untuk menentukan hak; hanya penanda akun Admin baru), `no_id` (nomor ID staf, teks, opsional, unik tanpa beda huruf besar/kecil, maks 20 karakter; selalu kosong untuk Administrator). Baris lama `role=admin` dengan `hak_akses` kosong dibaca sebagai Administrator.

### Level akun (Sheet: `Level`)
`id` (`admin`/`terapis`/`lv_<uuid>`), `created_at`, `nama`, `hak` (`v1:` + daftar hak dipisah koma), `kelompok` (`admin`/`terapis`/kosong = bagian di jadwal kerja), `diubah_oleh`, `jam_diubah`.
- Baris `admin`/`terapis` baru ada setelah haknya diubah; sebelum itu memakai isi awal `HAK_BAWAAN`. Nama & kelompok level bawaan tetap. Level tambahan hanya bisa dihapus bila tanpa anggota. Akun yang levelnya hilang dari sheet tidak punya hak.
- Daftar hak (sama di `Code.gs` dan `app.js`, dijaga `tests/access.test.js`): `lihat_antrean`, `antrean`, `selesai`, `mundur_antrean`, `hapus_antrean`, `steril`, `steril_lain`, `lihat_pasien`, `pasien`, `import_pasien`, `hapus_pasien`, `lihat_rm`, `rm_awal`, `rm_tcm`, `rm_tindakan`, `kirim_wa`, `hapus_rm`, `lihat_booking`, `booking`, `lihat_kerja`, `atur_kerja`, `atur_klinik`, `lihat_laporan`, `unduh_laporan`, `upah`, `atur_tarif`, `lihat_crm`, `atur_pesan`. Hak mengubah otomatis menyertakan hak melihatnya (`HAK_SYARAT`).
- Isi awal: Admin tanpa `selesai`, `mundur_antrean`, `rm_tcm`, `rm_tindakan`; Terapis tanpa `hapus_antrean`, `import_pasien`, `hapus_rm`, `atur_kerja`; keduanya tanpa `hapus_pasien`, `steril_lain`, `atur_klinik`, `lihat_laporan`, `unduh_laporan`, `upah`, `atur_tarif`, `lihat_crm`, dan `atur_pesan`.
- Server menolak membuka data tanpa hak melihatnya; menu yang tidak boleh dilihat disembunyikan.

### Antrean kunjungan (Sheet: `Kunjungan`, hanya mode Google Sheets)
`id`, `created_at`, `tanggal` (teks `yyyy-MM-dd` WIB), `patient_id`, `no_rm` (teks), `nama_pasien`, `status` (`registrasi` → `konsultasi` → `terapi` → `selesai`), `terapis`, `record_id`, `jam_registrasi`, `jam_konsultasi`, `jam_terapi`, `jam_selesai`, `diubah_oleh` (nama petugas terakhir), `oleh_registrasi` (akun yang mendaftarkan, tidak pernah berubah), `oleh_selesai` (akun yang menekan Selesai; dikosongkan bila mundur dari `selesai`), `wajib_steril` (`ya` sejak Selesai ditekan; kosong pada kunjungan lama).
- Satu baris per kedatangan. Dashboard menampilkan antrean hari ini; pilihan **Tanggal** membuka riwayat hari sebelumnya (hanya lihat + Lihat RM) berisi jam dan petugas tiap tahap. Kunjungan sebelum kolom `oleh_*` ada ditulis "tidak tercatat".
- Pasien di `registrasi` baru bisa ke `konsultasi` setelah data awal RM dibuat (`record_id` terisi), untuk semua akun; dijaga di server. Menyimpan RM dari kartu memindahkannya otomatis. Kunjungan yang sudah di `konsultasi` tanpa RM tidak dikembalikan.
- `konsultasi` → `terapi` hanya oleh akun berhak `antrean` + `rm_tindakan` (bawaan Terapis/Administrator, bukan Admin) dan hanya bila RM lengkap: jenis tindakan beserta terapisnya sudah diisi. Pemeriksaan TCM tetap opsional. Dijaga di server. RM lengkap yang disimpan Terapis memindahkannya otomatis; tanpa tindakan pasien tetap di `konsultasi`.
- Kunjungan yang belum `selesai` dan RM-nya sudah dihapus tampil sebagai belum punya RM, sehingga bisa diisi lagi dari kartunya.
- Pasien yang masuk antrean dan sudah punya RM hari ini tanpa kunjungan langsung ditautkan ke RM itu (status tetap `registrasi`).
- Pasien baru yang disimpan di luar **+ Pasien Datang** ditanyakan: masukkan ke antrean hari ini? (hak `antrean`; tidak ditanyakan dari formulir booking).
- RM bertanggal hari ini yang disimpan tanpa `visit_id` otomatis ditautkan ke kunjungan pasien hari ini yang belum punya RM; bila tidak ada, pasien dimasukkan ke antrean (hak `antrean`) dan booking hari itu menjadi `Datang`. Tidak ada kunjungan baru bila pasien masih aktif di antrean dengan RM lain.
- Kunjungan hari sebelumnya yang belum `selesai` ditampilkan sebagai pengingat di Dashboard; bisa dilanjutkan, diselesaikan, atau dihapus sesuai hak. `tanggal` tidak berubah.

### Sterilisasi (Sheet: `Sterilisasi`, hanya mode Google Sheets)
`id`, `created_at`, `tanggal` (tanggal kunjungan), `visit_id`, `record_id`, `no_rm`, `nama_pasien`, `tindakan`, `terapis`, `alat` (`Alat disterilkan, jarum sekali pakai & dibuang` / `Jarum sekali pakai & dibuang` / `Tidak memakai alat`), `pakaian` (`Diganti bersih` / `Tidak dipakai`), `tempat` (`Sudah dibersihkan`), `catatan` (opsional), `petugas_id`, `petugas`, `jam`, `diubah_oleh`, `jam_diubah`.
- Pilihan berupa kotak centang, tetapi hanya satu per kelompok (`alat`, `pakaian`). Catatan dengan nama alat lama (`Disterilkan` / `Sekali pakai, dibuang`) dibiarkan apa adanya.
- Satu baris per tindakan per kunjungan. Tidak pernah masuk RM, cetak resume, atau WA; tidak ikut terhapus bersama antrean/RM.
- Diisi akun dengan hak `steril` mulai tahap `terapi`; tidak menahan tombol Selesai. Setelah Selesai, tindakan yang belum diisi ditandai merah di kartu dan dihitung di peringatan Dashboard (termasuk hari sebelumnya).

### Booking & jadwal terapi (Sheet: `Booking`, `Libur`; hanya mode Google Sheets)
`Booking`: `id`, `created_at`, `tanggal`, `jam` (teks `HH:mm`), `patient_id`, `no_rm`, `nama_pasien`, `no_wa`, `terapis` (boleh kosong), `tindakan` (rencana), `catatan`, `status`, `visit_id`, `pindah_dari`, `pindah_ke`, `dibuat_oleh`, `diubah_oleh`, `jam_diubah`, `riwayat` (satu baris per perubahan: waktu, petugas, status), `keluhan_utama` (opsional, hanya tampil di booking; tidak otomatis masuk RM).
`Libur`: `id`, `created_at`, `tanggal`, `terapis` (kosong = klinik tutup), `keterangan`, `dibuat_oleh`.
- Slot 60 menit sesuai jam buka. Bawaan: Senin–Kamis & Sabtu 09.00–21.00, Jumat 14.00–17.00, Ahad 09.00–19.00, 4 ruangan. Diubah di menu Jadwal oleh yang berhak `atur_klinik` (Script Property `JADWAL_KLINIK`, bukan rahasia).
- Batas per slot: jumlah ruangan, dan satu pasien per terapis. Yang mengisi slot: `Terjadwal`, `Terkonfirmasi`, `Datang`. Satu pasien maksimal 2 booking per tanggal dengan jam berbeda; yang kedua harus dipastikan petugas dulu. Pasien tanpa booking tidak dihitung.
- Status: `Terjadwal`, `Terkonfirmasi`, `Ubah Jadwal`, `Datang`, `Batal`, `Tidak datang`. Pindah waktu membuat baris baru dan baris lama menjadi `Ubah Jadwal` + `pindah_ke`; `Ubah Jadwal` tanpa `pindah_ke` tampil di "Perlu dijadwalkan ulang".
- `Datang` memasukkan pasien ke antrean (terapis ikut terisi). Booking kedua ikut kartu yang sama (satu RM) bila kartu itu belum `Selesai` atau selesai setelah jam booking kedua dimulai; bila tidak, dibuat kartu dan RM baru. `Datang` yang salah tekan bisa dikembalikan selama kartunya masih dipakai booking lain. "+ Pasien Datang" di Dashboard ikut menandai booking hari itu.
- "Belum ada jam" dibaca dari `jadwal_sesi`/`jadwal_kontrol` RM terbaru tiap pasien; RM tidak diubah.

### Jadwal kerja staf (Sheet: `PolaKerja`, `UbahKerja`; hanya mode Google Sheets)
`PolaKerja`: `id`, `created_at`, `user_id`, `nama`, `berlaku_mulai`, `senin` … `ahad` (kode), `diubah_oleh`.
`UbahKerja`: `id`, `created_at`, `tanggal`, `user_id`, `nama`, `kode`, `catatan`, `diubah_oleh`, `jam_diubah`.
- Kode: `s1` (09.00–17.00), `s2` (11.00–19.00), `s3` (13.00–21.00), `masuk` (sepanjang jam buka), `libur`, `izin`, `sakit` (dua terakhir hanya di `UbahKerja`).
- Shift yang bisa dipilih = yang muat penuh di jam buka hari itu; tidak ada yang muat (Jumat) → `masuk`. Bawaan terapis = shift pertama dan terakhir yang muat (Senin–Kamis & Sabtu: 1 dan 3; Ahad: 1 dan 2).
- Yang dijadwalkan: akun aktif yang levelnya punya `kelompok`. Yang mengatur: hak `atur_kerja`; hak `lihat_kerja` hanya melihat dan mencetak (A4 mendatar).
- Pola berlaku sejak `berlaku_mulai` (paling awal hari ini) dan seterusnya; jadwal yang sudah lewat tidak berubah. Urutan yang berlaku: libur klinik → `Libur` terapis → `UbahKerja` → pola → belum diisi.
- Booking dengan terapis hanya boleh bila sesi 60 menitnya masuk jam kerja. Terapis tanpa jadwal tetap bisa dibooking sepanjang jam buka. Antrean tidak dibatasi. Booking lama yang jadi bentrok tidak dibatalkan, hanya ditampilkan.

### Laporan (tanpa sheet sendiri; hanya mode Google Sheets)
- Hanya membaca data yang sudah ada, tanpa keuangan (aplikasi belum mencatat tarif/pembayaran). Bagian: Ringkasan, Rincian (satu baris per kunjungan beserta nama pasien), Kunjungan, Pasien, Tindakan, Kinerja Staf, Booking, Sterilisasi, Kehadiran Staf (menurut Jadwal Kerja, bukan absensi).
- Satu kunjungan = satu baris `Kunjungan`, atau satu RM yang tidak punya antrean. RM tanpa tautan milik pasien yang hari itu ada di antrean tanpa RM dianggap kunjungan yang sama.
- Staf dikenali dari nama yang tercatat saat itu. Data kosong ditulis "Tidak tercatat". Isi RM (keluhan, diagnosa) tidak pernah dikirim; nama pasien hanya untuk yang berhak `lihat_pasien`.
- Filter opsional **Terapis** dan **Pasien** berlaku untuk semua bagian, periode pembanding, cetak, dan Excel. Kunjungan masuk filter terapis bila ia melakukan konsultasi atau tindakannya; tindakan yang dihitung hanya miliknya. Kehadiran Staf tidak tampil pada filter pasien. Filter pasien butuh hak `lihat_pasien`.
- Cetak A4 dan Excel memakai tabel yang sama dengan layar. `unduh_laporan` hanya mengatur tombol Excel, karena datanya sama dengan yang tampil bagi `lihat_laporan`.

### Upah terapis freelance (Sheet: `TarifUpah`, `Upah`, `UpahRinci`; hanya mode Google Sheets)
- Jadwal bayar: **Selasa** untuk terapi Jumat–Senin, **Jumat** untuk terapi Selasa–Kamis. Berlaku untuk terapi sejak `UPAH_MULAI` (2026-12-27).
- Dasar upah: nominal per jenis tindakan. `TarifUpah`: `user_id` kosong = tarif umum, terisi = tarif khusus terapis itu. Tarif yang belum diisi menghalangi pembayaran; konsultasi tidak diupah.
- Yang dihitung: tindakan di RM yang tertaut ke kunjungan `selesai`, dengan terapis berjenis `freelance` (dicocokkan lewat nama). `freelance_sejak` di `Pengguna` membatasi tanggal mulai per orang (otomatis hari ini saat akun tetap diubah menjadi freelance).
- Satu tindakan (kunjungan + jenis) hanya dibayar satu kali. `UpahRinci` menyimpan tarif saat dibayar, jadi perubahan tarif tidak mengubah pembayaran lama. Yang baru tercatat setelah hari bayarnya dibayar masuk pembayaran berikutnya sebagai susulan.
- Pembayaran tidak dihapus: pembatalan mengisi `jam_batal`, `dibatalkan_oleh`, `alasan_batal`, dan tindakannya kembali belum dibayar.
- Peringatan: hari bayar yang lewat, antrean belum Selesai / RM tanpa antrean, RM yang berubah setelah dibayar, dan nama terapis yang tidak cocok dengan tepat satu akun. Nama atau jenis akun freelance tidak bisa diganti selama masih ada upah yang belum dibayar.

### CRM: pesan WhatsApp ke pasien (Sheet: `Pesan`, `TemplatePesan`; hanya mode Google Sheets)
- **Tahap 1:** kirim manual dari menu CRM dan kartu booking. **Tahap 2 (ini):** otomatis saat status berubah dan pengingat H-1. **Tahap 3 (belum dibuat):** program terhenti dan pasien yang tidak datang lebih dari 30 hari. Tidak ada kirim massal.
- Jenis pesan mengikuti status booking: `terjadwal`/`pindah`, `konfirmasi`, `pengingat`, `batal`, `tidak_datang`, serta `sesi` (jadwal sesi/kontrol dari RM tanpa booking).
- Template bawaan ada di `PESAN_JENIS`; `TemplatePesan` hanya berisi yang diubah. Wajib memuat `{nama}` dan `{no_rm}` atau `{kode}` (No RM + tanggal-bulan jadwal). Baris yang datanya kosong tidak ikut terkirim. Keluhan dan diagnosa tidak tersedia sebagai kata unik.
- Petugas melihat dan boleh mengubah isi sebelum dikirim; nama dan No RM harus tetap ada. Nomor tujuan selalu dari data pasien, bukan dari halaman.
- `Pesan` mencatat setiap percobaan: `Terkirim`, `Gagal` (dengan sebabnya), atau `Ditandai` (dihubungi dengan cara lain). Pesan yang sama untuk jadwal yang sama tidak dikirim dua kali tanpa persetujuan. Resume RM tercatat tanpa isinya.
- Perlu Dihubungi: booking besok berstatus `Terjadwal`, sesi/kontrol besok tanpa booking, `Batal`/`Tidak datang` 30 hari terakhir yang belum dijadwalkan ulang, dan pesan gagal 7 hari terakhir.
- Perangkat cadangan (hanya WooWa CRM): `WA_DEVICE_ID_2` dan `WA_DEVICE_ID_3` (opsional) adalah sambungan WA Web lain dari nomor klinik yang sama. Dicoba berurutan hanya bila WooWa menjawab perangkat tidak tersambung/tidak ditemukan; jawaban lambat atau galat lain tidak dicoba ulang supaya pesan tidak dobel. Perangkat yang terputus dicatat di Script Property `WA_PUTUS` dan tampil sebagai peringatan di CRM tanpa Device ID.
- Pesan otomatis: bawaan mati. Tiap jenis bisa `otomatis`, `manual`, atau `mati` (Script Property `PESAN_OTOMATIS`, hak `atur_pesan`). Bawaan otomatis: `terjadwal`, `pindah`, `batal`, `pengingat`, `sesi`.
- Perubahan booking hanya menambah baris `Pesan` berstatus `Menunggu`. `jalankanPesanOtomatis` (pemicu waktu Apps Script tiap 5 menit, dipasang tangan di menu Triggers supaya kode tidak butuh izin baru) memeriksa ulang lalu mengirim satu per satu dengan jeda 5–10 detik, pukul 07.00–21.00. Yang tidak cocok lagi atau lebih dari 24 jam menjadi `Dilewati`.
- Status `Mengirim` ditulis sebelum mengirim; bila terhenti lebih dari 10 menit menjadi `Gagal`, tidak dikirim ulang otomatis. Hanya perangkat WA terputus yang dicoba lagi, karena pasti belum terkirim.
- Pengingat disiapkan sekali sehari mulai jam yang dipilih (bawaan 16.00) untuk booking besok yang `Terjadwal`/`Terkonfirmasi` dan sesi/kontrol besok tanpa booking. Dilewati bila klinik libur, pasien sudah menerima pesan tentang booking itu hari ini, atau baru dikonfirmasi hari ini.
- `PESAN_DENYUT` = jam pengirim terakhir berjalan; lebih dari 20 menit diam tampil sebagai peringatan di CRM.
- Balasan pasien tidak terbaca aplikasi; petugas mengubah status booking sendiri.

### Lembar Data Pasien (LDP)
- LDP = versi kertas RM, satu lembar A5 bolak-balik per kunjungan, hitam-putih. Depan: identitas, pemeriksaan awal, TCM. Belakang: tindakan, titik terapi, herbal, anjuran, paraf. Isi dan urutannya mengikuti formulir RM.
- Dicetak dari kartu antrean atau kartu pasien (identitas terisi; No. Urut = urutan datang hari itu), atau **LDP Kosong** di menu Pasien. Keluhan dan tindakan yang diinginkan dari registrasi hanya tercetak pada kunjungan pertama; bila RM kunjungan itu sudah ada, keluhannya dari RM.
- Tahap berikutnya (belum dibuat): upload scan LDP oleh admin setelah Selesai, disimpan di Google Drive klinik yang tidak dibagikan, dengan pengingat sampai diupload.

### Salinan data setiap malam (Sheet: `Salinan`; hanya mode Google Sheets)
- `backend/Salinan.gs` dipasang sebagai proyek Apps Script **terpisah** ("Salinan NBC"), karena butuh izin Google Drive. Jangan dipindah ke `Code.gs`: izin baru di sana bisa menghentikan aplikasi.
- Pukul 22.00–23.00 WIB seluruh Google Sheets disalin ke folder Drive `Salinan Rekam Medis NBC` (milik pemilik skrip, tidak dibagikan), lalu jumlah baris tiap sheet dicocokkan. Disimpan 14 salinan terakhir; yang lebih lama masuk Sampah, hanya file yang dibuat skrip ini.
- Jumlah pasien turun lebih dari 10%: status `Peringatan` dan salinan lama tidak dibuang sampai `terimaJumlahPasien` dijalankan.
- Sheet `Salinan` berisi satu baris status. `GET dashboard` menyertakannya sebagai `salinan` hanya untuk Administrator; gagal atau lebih dari 36 jam tanpa salinan tampil sebagai peringatan merah.
- Memulihkan: ganti `SPREADSHEET_ID` di Script Properties proyek utama dengan ID salinan yang dipilih.

## 4. Kontrak Endpoint REST API (`Code.gs`)
- Semua aksi selain `ping` dan `login` wajib mengirim `token` sesi. Token tidak valid/kedaluwarsa → `{ ok: false, code: "AUTH" }`; aksi tanpa hak akses → `{ ok: false, code: "FORBIDDEN" }`. Kolom RM di bagian yang tidak berhak diabaikan saat simpan (nilai lama tidak berubah).
- `POST { action: "login", username, pin }` → `{ ok, data: { token, expiresAt, user } }` (sesi 7 hari; tiap 5x PIN salah berturut-turut → dikunci bertahap 15 menit, 1 jam, lalu 24 jam; reset PIN oleh admin membuka kunci).
- `POST { action: "logout", token }` → hapus sesi.
- `GET ?action=me&token=...` → profil pengguna yang masuk.
- `GET ?action=list_terapis&token=...` → `[{ id, nama, jenis }]` pengguna aktif dengan `tampil_terapis`, urut `no_id` (angka dibaca sebagai angka; tanpa `no_id` di akhir, menurut nama). Urutan yang sama dipakai di Booking dan Jadwal Kerja.
- `GET ?action=list_users&token=...` (Administrator) → `data`: daftar pengguna tanpa data PIN; `levels`: `[{ id, nama, kelompok, bawaan, hak }]`.
- `POST { action: "create_user" | "update_user" | "reset_pin", token, ... }` (Administrator) → kelola akun; `data.role` = id level; `data.no_id` opsional (tidak dikirim = tidak diubah); `data.hak` ditolak (hak kini per level); tidak ada hapus akun; minimal satu Administrator aktif. Nama pengguna diawali huruf. Token lama `APP_API_TOKEN` **tidak** boleh mengelola pengguna.
- `POST { action: "create_level" | "update_level" | "delete_level", token, id?, data: { nama, kelompok, hak: [] } }` (Administrator) → kelola level. Minimal satu hak.
- `GET ?action=ping` → `{ ok: true, service, dbMode, timestamp }` (publik untuk health check).
- `GET ?action=dashboard&token=...` → ringkasan total pasien, kunjungan, kunjungan bulan ini.
- `GET ?action=list_patients&q=...&token=...` → daftar pasien; `q` mencocokkan nama, nomor RM, atau WA (`0812…` = `62812…`).
- `GET ?action=list_patients&versi=...&token=...` (mode Sheets) → `versi` kosong/tak dikenal: `{ data, versi }` berisi semua pasien; `versi` dikenal: `{ sebagian: true, versi, total, data, hapus }` hanya pasien yang berubah dan id yang dihapus. Catatan perubahan: Script Property `PASIEN_LOG` (maks. 100), diisi otomatis oleh fungsi tulis sheet `Pasien`.
- `GET ?action=list_records&patient_id=...&q=...&token=...` → riwayat rekam medis (terbaru di atas).
- `POST { action: "create_patient", token, data }` → simpan pasien baru. `data.no_rm` opsional (1–6 angka, dilengkapi nol; ditolak bila sudah dipakai); kosong → `no_rm` 6 digit berikutnya.
- `POST { action: "import_patients", token, rows, dryRun }` (hak `import_pasien`, mode Sheets) → import pasien dari Excel. `dryRun: true` hanya memeriksa (maks 5000 baris); simpan maks 500 baris per kiriman. Hasil per baris `ok`/`skip`/`error`. Ganda: No RM sama, atau (tanpa No RM) nama + WA sama. WA boleh kosong saat import.
- `POST { action: "create_record", token, sendWa, data, visit_id? }` → simpan rekam medis & opsional kirim ringkasan ke WhatsApp pasien. Bila `visit_id` diisi (mode Sheets), `record_id` kunjungan itu terisi dan kunjungan yang masih `registrasi`/`konsultasi` pindah ke `terapi` (Tindakan Terapi) bila pengisi berhak `rm_tindakan` dan `layanan` terisi. Selain itu kunjungan hanya sampai `konsultasi`; Terapis melengkapi lewat `update_record` dengan `visit_id`, lalu kunjungan pindah ke `terapi`. `selesai` tetap ditekan petugas setelah terapi. `terapis` (terapis konsultasi) wajib. Ditolak bila kunjungan `visit_id` sudah punya RM. Tanpa `visit_id`, RM hari ini ditautkan otomatis. Respons `antrean`: `masuk` (kunjungan baru), `tertaut`, `gagal` (RM tetap tersimpan), atau kosong.
- `GET ?action=list_visits&tanggal=...&token=...` (mode Sheets) → antrean tanggal itu (default hari ini WIB), urut jam datang. Tiap kunjungan memuat `tindakan: [{ jenis, terapis }]` dari RM tertaut dan `steril: [catatan]`. Respons juga berisi `sterilBelum`: kunjungan `wajib_steril` dari semua tanggal yang sterilisasinya belum lengkap, dan `belumSelesai`: kunjungan sebelum hari ini yang belum `selesai`.
- `POST { action: "save_steril", token, visit_id, tindakan, data: { alat, pakaian, tempat, catatan? } }` (hak `steril`, mode Sheets) → simpan catatan sterilisasi satu tindakan. Sudah ada → diperbaiki bila oleh pengisinya atau yang berhak `steril_lain` (`petugas` & `jam` tetap); akun lain → `{ ok: false, code: "CONFLICT", data }`.
- `POST { action: "create_visit", token, patient_id }` → pasien masuk antrean (status `registrasi`). Ditolak bila pasien itu masih punya kunjungan hari ini yang belum `selesai`.
- `POST { action: "move_visit", token, id, from, to, terapis? }` → pindah satu tahap maju/mundur. `from` = status yang dilihat petugas; bila status di server sudah berbeda → `{ ok: false, code: "CONFLICT" }`. Maju mengisi `jam_<to>`; mundur mengosongkan `jam_<from>`. Maju butuh hak `antrean`, mundur `mundur_antrean`, dan pindah ke `selesai` butuh `selesai`; tanpa itu → `FORBIDDEN`.
- `GET ?action=list_bookings&tanggal=...&token=...` (mode Sheets) → `{ tanggal, hariIni, jamSekarang, slots, ruangan, tutup, terapis, terapisLibur, terapisKerja, bookings, belumJam, jadwalUlang, terlewat, pengaturan }`.
- `POST { action: "save_booking", token, data: { patient_id, tanggal, jam, keluhan_utama, terapis, tindakan, catatan } }` (hak `booking`) → booking baru. Dengan `from_id` = pindah waktu; dengan `id` = ubah keluhan/terapis/tindakan/catatan saja. Booking kedua pasien pada tanggal yang sama dijawab `BOOKING_KEDUA`; setelah dipastikan, kirim ulang dengan `kedua: true`.
- `POST { action: "set_booking_status", token, id, from, to }` (hak `booking`) → ubah status; `from` usang → `CONFLICT`. Untuk `Datang`, `antrean` = `baru` atau `ikut`.
- `POST { action: "set_libur", token, tanggal, terapis, libur, keterangan? }` → libur terapis (hak `booking`) atau klinik (`terapis` kosong, hak `atur_klinik`). `terdampak` = jumlah booking menunggu pada tanggal itu; booking tidak dibatalkan otomatis.
- `POST { action: "save_jadwal", token, data: { jam: { 0..6: [buka, tutup] | null }, ruangan } }` (hak `atur_klinik`).
- `GET ?action=list_jadwal_kerja&tanggal=...&token=...` (hak `lihat_kerja`, mode Sheets) → jadwal kerja Senin–Ahad yang memuat tanggal itu: `{ mulai, hariIni, hari, mingguan, staf, bentrok }`.
- `POST { action: "save_pola_kerja", token, user_id, mulai, hari: { 0..6: kode } }` dan `POST { action: "save_hari_kerja", token, user_id, tanggal, kode, catatan? }` (hak `atur_kerja`; `kode` kosong = kembali ke pola). `terdampak` = jumlah booking staf itu yang kini di luar jam kerja.
- `GET ?action=laporan&mulai=...&akhir=...&terapis=<nama|kosong>&pasien=<id|kosong>&token=...` (hak `lihat_laporan`, mode Sheets, maks 366 hari) → `{ mulai, akhir, lalu, dibuat, terapis: [nama], filter: { terapis, pasien }, bagian: [{ id, judul, catatan, kartu? | tabel: [{ judul, kolom: [[nama, tipe]], baris, batang?, catatan? }] }] }`. `lalu` = periode pembanding (tanggal yang sama bulan/tahun lalu, atau sepanjang yang sama tepat sebelumnya).
- `GET ?action=upah&tanggal=...&token=...` (hak `upah`) → upah untuk satu hari bayar (default: tunggakan terakhir atau hari bayar berikutnya): `{ bayar, mulai, akhir, sebelum, sesudah, bisaBayar, lewat, belum, dibayar, belumSelesai, berubah, namaAsing, tarif, freelance }`.
- `POST { action: "save_tarif", token, user_id, tarif: { jenis: nominal | "" } }` (hak `atur_tarif`).
- `POST { action: "bayar_upah", token, user_id, bayar, jumlah, subtotal, penyesuaian, keterangan, cara }` (hak `upah`) → `jumlah` & `subtotal` yang berbeda dengan hitungan server → `CONFLICT`. `POST { action: "batal_upah", token, id, alasan }` (hak `upah`).
- `GET ?action=crm` dan `GET ?action=riwayat_pesan&q=...` (hak `lihat_crm`) → daftar perlu dihubungi; 100 pesan terbaru yang cocok.
- `GET ?action=pesan&booking_id=...` atau `&patient_id=...&tanggal=...` (hak `kirim_wa` + `lihat_booking`) → penerima dan isi tiap jenis pesan yang cocok.
- `POST { action: "kirim_pesan", token, booking_id | patient_id + tanggal, jenis, teks, ulang }` (hak `kirim_wa` + `lihat_booking`) → sudah pernah terkirim dan `ulang` kosong → `SUDAH`; status berubah → `CONFLICT`; ditolak gateway → `GAGAL`. `POST { action: "tandai_pesan", ... }` (hak `lihat_crm`).
- `GET ?action=template_pesan` dan `POST { action: "save_template", token, jenis, teks }` (hak `atur_pesan`); `teks` kosong = kembali ke bawaan.
- `GET ?action=pesan_otomatis` dan `POST { action: "save_pesan_otomatis", token, data: { aktif, jam: 8–19, mode: { <jenis>: "otomatis" | "manual" | "mati" } } }` (hak `atur_pesan`). `save_booking` dan `set_booking_status` menjawab `waOtomatis: true` bila pesannya masuk daftar tunggu.
- `POST { action: "delete_visit", token, id }` (hak `hapus_antrean`) → hapus kunjungan dari antrean (mis. pasien batal).
- Frontend menyegarkan antrean otomatis tiap 30 detik selama tab Dashboard terbuka dan halaman terlihat.
- `POST { action: "notify_wa", token, target, message, recordId }` → kirim notifikasi/pengingat kontrol via API WhatsApp. Gagal → `{ ok: false, status, error }` berisi kode HTTP & isi jawaban gateway (maks 200 karakter, token disamarkan). Gateway tak terjangkau tidak menggagalkan penyimpanan RM.
- WhatsApp `WA_PROVIDER=woowa` + `WA_DEVICE_ID` diisi (WooWa CRM): POST JSON `{ deviceId, number: "62…", message }` ke `WA_API_URL` = `https://crm.woo-wa.com/send/message-text`; `WA_API_TOKEN` tidak diperlukan. `WA_PROVIDER=woowa` tanpa `WA_DEVICE_ID` (WooWa Eco lama): POST JSON `{ key: WA_API_TOKEN, phone_no: "62…", message }` ke `WA_API_URL` (mis. `http://<ip-server-woowa>/api/send_message`); keduanya berhasil hanya bila jawaban berisi `Success` (atau JSON `status: success` / `success: true`). Untuk provider selain `woowa`, `WA_DEVICE_ID` dikirim sebagai header `x-device-id` dan field `device_id`. `generic`: header `Authorization: <token>`, body `{ target, message }`. `bearer`: `Authorization: Bearer <token>`.
- `POST { action: "delete_record", token, id }` (hak `hapus_rm`) → hapus data rekam medis berdasarkan ID.
- `POST { action: "update_patient", token, id, data }` → perbarui data pasien (`no_rm`, `id`, `created_at` tetap); `nama` & `no_wa` baru ikut disalin ke `nama_pasien` & `no_wa` semua rekam medis pasien tersebut. Respons: `{ ok, data, recordsUpdated }`.
- `POST { action: "delete_patient", token, id }` (hak `hapus_pasien`) → hapus pasien. Ditolak (`code: "DIPAKAI"`) bila masih punya rekam medis, kunjungan di antrean, atau booking aktif. `create_record` menolak `patient_id` yang sudah dihapus (mode Sheets).
- `POST { action: "update_record", token, id, data }` → perbarui rekam medis (`id`, `created_at`, `wa_terkirim` tetap). ID tidak ditemukan → `{ ok: false, error: "Data tidak ditemukan." }`.

## 5. Keamanan & Batasan
- **Semua secret wajib disimpan di GAS Script Properties** (`SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SPREADSHEET_ID`, `WA_API_URL`, `WA_API_TOKEN`, `WA_PROVIDER`, `WA_DEVICE_ID`, `WA_DEVICE_ID_2`, `WA_DEVICE_ID_3`, `ADMIN_USERNAME`, `ADMIN_PIN`, serta `APP_API_TOKEN` selama masa peralihan).
- Dilarang menaruh key rahasia (`sb_secret_...` atau legacy `service_role`) di frontend maupun repositori GitHub.
- Semua `POST` dari frontend wajib memakai `Content-Type: text/plain;charset=utf-8` dan `redirect: 'follow'` untuk menghindari preflight CORS.
- Akun admin pertama dibuat otomatis dari `ADMIN_USERNAME` / `ADMIN_PIN` saat masuk pertama kali bila sheet `Pengguna` masih kosong. Setelah berhasil masuk, hapus `ADMIN_PIN` dari Script Properties.
- Saat keluar atau sesi berakhir, semua data pasien/RM dihapus dari layar perangkat.
- Token sesi disimpan di `localStorage` perangkat; bagian Koneksi hanya berisi URL Web App.
- Menu Pengaturan hanya tampil untuk Administrator dan berisi tiga bagian: Pengguna, Hak Akses, dan Koneksi. Pengaturan yang bisa diizinkan ke level lain (jadwal, pesan otomatis, tarif upah) tetap di menunya masing-masing. Di halaman Masuk, tautan "Pengaturan koneksi" baru muncul bila server tidak bisa dihubungi. Ini pembatasan tampilan, bukan pengaman: alamatnya bukan rahasia dan tersimpan di perangkat.
- Masa peralihan: `APP_API_TOKEN` lama masih diterima backend sebagai admin agar aplikasi versi lama tidak rusak. Hapus property ini setelah semua perangkat memakai akun.
- RLS diaktifkan di Supabase tanpa policy publik `anon`, sehingga seluruh akses hanya melalui proxy server GAS.