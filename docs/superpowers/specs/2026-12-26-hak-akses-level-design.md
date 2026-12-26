# Desain: Hak akses per level

## Tujuan
Administrator cukup mengatur hak sekali per level, memasukkan user ke level, dan menambah level sendiri.

## Keputusan pemilik
- Hak hanya per level; hak khusus per akun dihapus.
- Semua menu/fitur bisa diatur per level, termasuk hak melihat (data RM bersifat rahasia).
- TCM dan Tindakan Terapi tidak lagi terkunci untuk Admin; Administrator boleh mencentangnya.
- Level bisa ditambah tanpa batas.

## Aturan
- Menu Pengguna dan Hak Akses tetap khusus Administrator, karena pemegangnya bisa menaikkan levelnya sendiri.
- Isi awal Admin dan Terapis sama dengan perilaku sebelumnya. Rincian hak ada di PRD bagian "Level akun".
- Hak yang bergantung pada hak lain ikut mencentang syaratnya, di layar maupun di server.
- Level menentukan bagian di jadwal kerja: Admin, Terapis, atau tidak dijadwalkan.

## Pendekatan
Dipilih: level disimpan di sheet `Level`, akun menyimpan id level di kolom `role` yang sudah ada. Ditolak: menyalin hak level ke tiap akun (mudah tidak sinkron) dan Script Properties (batas ukuran membatasi jumlah level).
