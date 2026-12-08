-- Dump final UBB-Space. Impor satu kali untuk membuat ulang database dan data awal.
-- Akun demo Admin Kampus: admin@ubb.ac.id / UbbSpace!2026
CREATE DATABASE IF NOT EXISTS `UBB-Space`
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE `UBB-Space`;

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS `booking_statuses`;
DROP TABLE IF EXISTS `room_reservations`;
DROP TABLE IF EXISTS `rooms`;
DROP TABLE IF EXISTS `buildings`;
DROP TABLE IF EXISTS `campus_zones`;
DROP TABLE IF EXISTS `users`;
SET FOREIGN_KEY_CHECKS = 1;

CREATE TABLE `campus_zones` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `nama_zona` VARCHAR(100) NOT NULL,
  `keterangan` TEXT NULL,
  `koordinat` TEXT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `buildings` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `zone_id` INT NOT NULL,
  `nama_gedung` VARCHAR(100) NOT NULL,
  `kode_gedung` VARCHAR(20) NOT NULL,
  `deskripsi` TEXT NULL,
  `latitude` DECIMAL(10,7) NULL,
  `longitude` DECIMAL(10,7) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_buildings_kode` (`kode_gedung`),
  KEY `idx_buildings_zone` (`zone_id`),
  CONSTRAINT `buildings_zone_fk` FOREIGN KEY (`zone_id`)
    REFERENCES `campus_zones` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `rooms` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `building_id` INT NOT NULL,
  `nama_ruangan` VARCHAR(100) NOT NULL,
  `kapasitas` INT UNSIGNED NOT NULL,
  `fasilitas` TEXT NULL,
  `status_tersedia` TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  KEY `idx_rooms_building` (`building_id`),
  CONSTRAINT `rooms_building_fk` FOREIGN KEY (`building_id`)
    REFERENCES `buildings` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `users` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `nama` VARCHAR(100) NOT NULL,
  `nim` VARCHAR(30) NOT NULL,
  `email` VARCHAR(255) NOT NULL,
  `password` VARCHAR(255) NOT NULL,
  `role` ENUM('mahasiswa', 'staf_fakultas', 'admin_kampus')
    NOT NULL DEFAULT 'mahasiswa',
  `status_akun` ENUM('Menunggu_Validasi', 'Aktif')
    NOT NULL DEFAULT 'Menunggu_Validasi',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_login` DATETIME NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_nim` (`nim`),
  UNIQUE KEY `uq_users_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `room_reservations` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `user_id` INT NOT NULL,
  `nama_peminjam` VARCHAR(100) NOT NULL,
  `nim_peminjam` VARCHAR(30) NOT NULL,
  `room_id` INT NOT NULL,
  `nama_kegiatan` VARCHAR(150) NOT NULL,
  `tanggal_pengajuan` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `tanggal_mulai` DATETIME NOT NULL,
  `tanggal_selesai` DATETIME NOT NULL,
  `file_surat` VARCHAR(255) NULL,
  PRIMARY KEY (`id`),
  KEY `idx_reservations_user` (`user_id`),
  KEY `idx_reservations_room` (`room_id`),
  KEY `idx_reservations_schedule` (`room_id`, `tanggal_mulai`, `tanggal_selesai`),
  CONSTRAINT `reservations_user_fk` FOREIGN KEY (`user_id`)
    REFERENCES `users` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `reservations_room_fk` FOREIGN KEY (`room_id`)
    REFERENCES `rooms` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `booking_statuses` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `reservation_id` INT NOT NULL,
  `room_id` INT NOT NULL,
  `nama_ruangan_dipinjam` VARCHAR(100) NOT NULL,
  `status` ENUM(
    'Menunggu_Validasi',
    'Disetujui',
    'Ditolak',
    'Sedang_Digunakan',
    'Selesai'
  ) NOT NULL DEFAULT 'Menunggu_Validasi',
  `tanggal_validasi` DATETIME NULL,
  `catatan_admin` TEXT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_booking_status_reservation` (`reservation_id`),
  KEY `idx_booking_status_room` (`room_id`),
  KEY `idx_booking_status_status` (`status`),
  CONSTRAINT `booking_statuses_reservation_fk` FOREIGN KEY (`reservation_id`)
    REFERENCES `room_reservations` (`id`) ON DELETE CASCADE,
  CONSTRAINT `booking_statuses_room_fk` FOREIGN KEY (`room_id`)
    REFERENCES `rooms` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `campus_zones` (`id`, `nama_zona`, `keterangan`, `koordinat`) VALUES
  (1, 'Zona Rektorat & Gedung Utama UBB', 'Zona rektorat dan gedung utama UBB Balunijuk',
   'POLYGON((106.1328 -2.081, 106.134 -2.081, 106.134 -2.0825, 106.1328 -2.0825, 106.1328 -2.081))'),
  (2, 'Zona Fakultas Teknik & Eksakta', 'Zona gedung perkuliahan Fakultas Teknik dan Eksakta',
   'POLYGON((106.13 -2.082, 106.1325 -2.082, 106.1325 -2.0845, 106.13 -2.0845, 106.13 -2.082))');

INSERT INTO `buildings` (`id`, `zone_id`, `nama_gedung`, `kode_gedung`, `deskripsi`, `latitude`, `longitude`) VALUES
  (1, 1, 'Gedung De Universitaria', 'DEU', 'Gedung Rektorat dan Balai Utama UBB Balunijuk', -2.0817000, 106.1334000),
  (2, 2, 'Gedung Bangka Barat (BB)', 'BB', 'Gedung perkuliahan blok Bangka Barat', -2.0830000, 106.1307000),
  (3, 2, 'Gedung Bangka Central (BC)', 'BC', 'Gedung perkuliahan dan laboratorium terpadu', -2.0835000, 106.1318000),
  (4, 2, 'Gedung Timah', 'TMH', 'Gedung serbaguna & perkuliahan Timah', -2.0840000, 106.1328000),
  (5, 2, 'Gedung Babel', 'BBL', 'Gedung aula dan sarana perkuliahan Babel', -2.0826000, 106.1335000);

INSERT INTO `rooms` (`id`, `building_id`, `nama_ruangan`, `kapasitas`, `fasilitas`, `status_tersedia`) VALUES
  (1, 1, 'Ruang Akustik', 80, 'AC, Sound System Akustik, Microphones, Stage, tv, Set Meja Diskusi', 1),
  (2, 2, 'Ruang BBP', 50, 'AC, tv, Microphones, Podium, Set Meja Diskusi', 1),
  (3, 2, 'Ruang BBK', 40, 'AC, Microphones, Stage, tv, Set Meja Diskusi', 1),
  (4, 3, 'Ruang BCK', 45, 'AC, tv, kursi tamu, set meja diskusi', 1),
  (5, 4, 'Aula Timah 2', 150, 'AC, Sound System, tv, Microphones, Podium, Set Meja Diskusi', 1),
  (6, 5, 'Aula Babel 3', 200, 'AC, Sound System, Microphones, Proyektor', 1);

INSERT INTO `users`
  (`id`, `nama`, `nim`, `email`, `password`, `role`, `status_akun`)
VALUES
  (1, 'Admin Kampus UBB', 'ADMIN001', 'admin@ubb.ac.id',
   '$2a$12$AV/6BxKYdUpsSrkmguOq5ObtSmzBCj8NwPZE0ICeMsDQVdzi2RYFK',
   'admin_kampus', 'Aktif');
