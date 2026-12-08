# UBB Space

Portal peminjaman ruangan kegiatan UBB dengan frontend React + Tailwind CSS dan REST API Express.js + MySQL. Aplikasi dibuat dalam dua folder agar bisa dijalankan pada terminal terpisah.

## Menjalankan aplikasi

1. Jalankan layanan **MySQL** dari Laragon.
2. Impor dump final satu kali sebelum menjalankan backend. Buka phpMyAdmin, pilih **Import** dari halaman server (jangan pilih database lain), pilih `database/UBB-Space.sql`, lalu jalankan impor. File tersebut membuat database `UBB-Space`, mengisi data zona/gedung/ruangan, dan menyertakan akun demo admin. Impor akan menghapus lalu membuat ulang enam tabel aplikasi; semua data lama pada tabel itu akan hilang. Jangan impor ulang untuk penggunaan normal.
3. Buka terminal pertama:

   ```powershell
   Set-Location backend
   Copy-Item .env.example .env
   npm.cmd install
   npm.cmd run dev
   ```

   Secara default backend menggunakan Laragon MySQL lokal (`root`, tanpa password) dan database `UBB-Space` (MySQL Windows dapat menampilkannya sebagai `ubb-space`). Backend dapat membuat struktur dan data awal jika database belum diimpor. Ubah `JWT_SECRET` di `backend/.env` sebelum penggunaan selain lokal. API berjalan di `http://127.0.0.1:4000`.

4. Buka terminal kedua:

   ```powershell
   Set-Location frontend
   npm.cmd install
   npm.cmd run dev
   ```

   Buka `http://localhost:5174`. Vite dikunci pada port ini (`strictPort: true`) dan mem-proxy `/api` serta `/uploads` ke backend `http://127.0.0.1:4000`. Backend mengizinkan origin `http://localhost:5174`.

`database/UBB-Space.sql` adalah satu-satunya dump database final dan sumber impor manual. Tidak ada dump atau file migrasi kedua yang perlu dijalankan.

Akun demo Admin Kampus:

- Email: `admin@ubb.ac.id`
- NIM: `ADMIN001`
- Kata sandi awal: `UbbSpace!2026`

Kata sandi pada dump disimpan sebagai hash bcrypt. Ganti kata sandi dan `JWT_SECRET` sebelum deployment; jangan gunakan akun demo di lingkungan produksi.

## Fitur yang tersedia

- Login dan pendaftaran akun dengan password hash; akun peminjam baru menunggu validasi admin.
- Dashboard admin untuk ACC/tolak pendaftaran akun dan pengajuan ruangan.
- Pengajuan ruangan oleh mahasiswa, ormawa, dan staff fakultas.
- Lampiran surat peminjaman wajib dalam format PDF, DOC, atau DOCX (maksimal 10 MB), tersimpan di `backend/uploads` dan dapat dibuka dari antrean admin maupun riwayat.
- Validasi admin kampus berupa persetujuan atau penolakan dengan alasan.
- Kalender bulanan dan riwayat status peminjaman: Menunggu, Disetujui, Ditolak, dan Selesai.
- Tombol chat WhatsApp admin yang langsung membuka percakapan dengan nomor admin yang dikonfigurasi.
- Validasi kapasitas dan bentrok jadwal; pengajuan menunggu juga menahan slot waktu.
- Surat persetujuan bernomor otomatis yang dapat dicetak atau disimpan menjadi PDF setelah disetujui.
- Menu Template Surat untuk mengunduh surat HTML editable siap cetak sesuai format permohonan Fakultas Ekonomi dan Bisnis UBB.
- Daftar ruangan, kapasitas, fasilitas, gedung, dan zona kampus dari database.
- Peta kampus interaktif berbasis Leaflet dengan batas zona, pin gedung, daftar ruangan, dan tombol peminjaman langsung.

## Struktur database

Database menggunakan tepat enam tabel dan nama kolom mengikuti skema berbahasa Indonesia:

- `campus_zones`: zona kampus, keterangan, serta koordinat.
- `buildings`: gedung yang terhubung ke zona.
- `rooms`: ruangan, kapasitas, fasilitas, dan status ketersediaan.
- `users`: identitas, peran, status akun, waktu pembuatan, dan login terakhir.
- `room_reservations`: pengajuan, peminjam, ruangan, jadwal, dan berkas surat.
- `booking_statuses`: status, ruangan yang dipinjam, waktu validasi, dan catatan admin.

Daftar ruangan awal yang dimuat dari data aplikasi:

- Ruang Akustik
- Ruang BBP
- Ruang BBK
- Ruang BCK
- Aula Timah 2
- Aula Babel 3

Daftar tersebut dibaca dari database, bukan ditulis statis di frontend. Password akun disimpan sebagai hash bcrypt; API memakai token JWT dan membatasi validasi kepada Admin Kampus. Setiap pengajuan membuat baris pada `room_reservations` dan status `Menunggu_Validasi` di `booking_statuses` dalam satu transaksi. Setiap perubahan status oleh admin memperbarui `tanggal_validasi` dengan `NOW()`. Jadwal yang menunggu, disetujui, atau sedang digunakan mencegah peminjaman ganda.
