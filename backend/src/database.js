import bcrypt from 'bcryptjs';
import mysql from 'mysql2/promise';

const databaseName = process.env.DB_NAME || 'UBB-Space';
const connectionOptions = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
};

const tableDefinitions = [
  `CREATE TABLE IF NOT EXISTS campus_zones (
    id INT NOT NULL AUTO_INCREMENT,
    nama_zona VARCHAR(100) NOT NULL,
    keterangan TEXT NULL,
    koordinat TEXT NULL,
    PRIMARY KEY (id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS buildings (
    id INT NOT NULL AUTO_INCREMENT,
    zone_id INT NOT NULL,
    nama_gedung VARCHAR(100) NOT NULL,
    kode_gedung VARCHAR(20) NOT NULL,
    deskripsi TEXT NULL,
    latitude DECIMAL(10,7) NULL,
    longitude DECIMAL(10,7) NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_buildings_kode (kode_gedung),
    KEY idx_buildings_zone (zone_id),
    CONSTRAINT buildings_zone_fk FOREIGN KEY (zone_id)
      REFERENCES campus_zones (id) ON DELETE RESTRICT
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS rooms (
    id INT NOT NULL AUTO_INCREMENT,
    building_id INT NOT NULL,
    nama_ruangan VARCHAR(100) NOT NULL,
    kapasitas INT UNSIGNED NOT NULL,
    fasilitas TEXT NULL,
    status_tersedia TINYINT(1) NOT NULL DEFAULT 1,
    PRIMARY KEY (id),
    KEY idx_rooms_building (building_id),
    CONSTRAINT rooms_building_fk FOREIGN KEY (building_id)
      REFERENCES buildings (id) ON DELETE RESTRICT
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS users (
    id INT NOT NULL AUTO_INCREMENT,
    nama VARCHAR(100) NOT NULL,
    nim VARCHAR(30) NOT NULL,
    email VARCHAR(255) NOT NULL,
    password VARCHAR(255) NOT NULL,
    role ENUM('mahasiswa', 'staf_fakultas', 'admin_kampus')
      NOT NULL DEFAULT 'mahasiswa',
    status_akun ENUM('Menunggu_Validasi', 'Aktif')
      NOT NULL DEFAULT 'Menunggu_Validasi',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_login DATETIME NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_users_nim (nim),
    UNIQUE KEY uq_users_email (email)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS room_reservations (
    id INT NOT NULL AUTO_INCREMENT,
    user_id INT NOT NULL,
    nama_peminjam VARCHAR(100) NOT NULL,
    nim_peminjam VARCHAR(30) NOT NULL,
    room_id INT NOT NULL,
    nama_kegiatan VARCHAR(150) NOT NULL,
    tanggal_pengajuan DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    tanggal_mulai DATETIME NOT NULL,
    tanggal_selesai DATETIME NOT NULL,
    file_surat VARCHAR(255) NULL,
    PRIMARY KEY (id),
    KEY idx_reservations_user (user_id),
    KEY idx_reservations_room (room_id),
    KEY idx_reservations_schedule (room_id, tanggal_mulai, tanggal_selesai),
    CONSTRAINT reservations_user_fk FOREIGN KEY (user_id)
      REFERENCES users (id) ON DELETE RESTRICT,
    CONSTRAINT reservations_room_fk FOREIGN KEY (room_id)
      REFERENCES rooms (id) ON DELETE RESTRICT
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS booking_statuses (
    id INT NOT NULL AUTO_INCREMENT,
    reservation_id INT NOT NULL,
    room_id INT NOT NULL,
    nama_ruangan_dipinjam VARCHAR(100) NOT NULL,
    status ENUM('Menunggu_Validasi', 'Disetujui', 'Ditolak', 'Sedang_Digunakan', 'Selesai')
      NOT NULL DEFAULT 'Menunggu_Validasi',
    tanggal_validasi DATETIME NULL,
    catatan_admin TEXT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_booking_status_reservation (reservation_id),
    KEY idx_booking_status_room (room_id),
    KEY idx_booking_status_status (status),
    CONSTRAINT booking_statuses_reservation_fk FOREIGN KEY (reservation_id)
      REFERENCES room_reservations (id) ON DELETE CASCADE,
    CONSTRAINT booking_statuses_room_fk FOREIGN KEY (room_id)
      REFERENCES rooms (id) ON DELETE RESTRICT
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

const zones = [
  [1, 'Zona Rektorat & Gedung Utama UBB', 'Zona rektorat dan gedung utama UBB Balunijuk', 'POLYGON((106.1328 -2.081, 106.134 -2.081, 106.134 -2.0825, 106.1328 -2.0825, 106.1328 -2.081))'],
  [2, 'Zona Fakultas Teknik & Eksakta', 'Zona gedung perkuliahan Fakultas Teknik dan Eksakta', 'POLYGON((106.13 -2.082, 106.1325 -2.082, 106.1325 -2.0845, 106.13 -2.0845, 106.13 -2.082))'],
];

const buildings = [
  [1, 1, 'Gedung De Universitaria', 'DEU', 'Gedung Rektorat dan Balai Utama UBB Balunijuk', -2.0817000, 106.1334000],
  [2, 2, 'Gedung Bangka Barat (BB)', 'BB', 'Gedung perkuliahan blok Bangka Barat', -2.0830000, 106.1307000],
  [3, 2, 'Gedung Bangka Central (BC)', 'BC', 'Gedung perkuliahan dan laboratorium terpadu', -2.0835000, 106.1318000],
  [4, 2, 'Gedung Timah', 'TMH', 'Gedung serbaguna & perkuliahan Timah', -2.0840000, 106.1328000],
  [5, 2, 'Gedung Babel', 'BBL', 'Gedung aula dan sarana perkuliahan Babel', -2.0826000, 106.1335000],
];

const rooms = [
  [1, 1, 'Ruang Akustik', 80, 'AC, Sound System Akustik, Microphones, Stage, tv, Set Meja Diskusi'],
  [2, 2, 'Ruang BBP', 50, 'AC, tv, Microphones, Podium, Set Meja Diskusi'],
  [3, 2, 'Ruang BBK', 40, 'AC, Microphones, Stage, tv, Set Meja Diskusi'],
  [4, 3, 'Ruang BCK', 45, 'AC, tv, kursi tamu, set meja diskusi'],
  [5, 4, 'Aula Timah 2', 150, 'AC, Sound System, tv, Microphones, Podium, Set Meja Diskusi'],
  [6, 5, 'Aula Babel 3', 200, 'AC, Sound System, Microphones, Proyektor'],
];

async function seedInitialData(pool) {
  const [zoneRows] = await pool.query('SELECT COUNT(*) AS count FROM campus_zones');
  if (Number(zoneRows[0].count) === 0) {
    await pool.query(
      'INSERT INTO campus_zones (id, nama_zona, keterangan, koordinat) VALUES ?',
      [zones],
    );
  }

  const [buildingRows] = await pool.query('SELECT COUNT(*) AS count FROM buildings');
  if (Number(buildingRows[0].count) === 0) {
    await pool.query(
      'INSERT INTO buildings (id, zone_id, nama_gedung, kode_gedung, deskripsi, latitude, longitude) VALUES ?',
      [buildings],
    );
  } else {
    for (const building of buildings) {
      await pool.query(
        'UPDATE buildings SET latitude = COALESCE(latitude, ?), longitude = COALESCE(longitude, ?) WHERE id = ?',
        [building[5], building[6], building[0]],
      );
    }
  }

  const [roomRows] = await pool.query('SELECT COUNT(*) AS count FROM rooms');
  if (Number(roomRows[0].count) === 0) {
    await pool.query(
      'INSERT INTO rooms (id, building_id, nama_ruangan, kapasitas, fasilitas, status_tersedia) VALUES ?',
      [rooms.map((room) => [...room, 1])],
    );
  }

  const email = 'admin@ubb.ac.id';
  const [adminRows] = await pool.query(
    'SELECT id, nim, role, status_akun, password FROM users WHERE email = ? LIMIT 1',
    [email],
  );
  if (adminRows.length) {
    const admin = adminRows[0];
    if (admin.nim !== 'ADMIN001' || admin.role !== 'admin_kampus'
        || admin.status_akun !== 'Aktif' || !admin.password) {
      throw new Error(`Akun ${email} sudah terdaftar dengan data yang tidak sesuai untuk Admin Kampus.`);
    }
    return;
  }

  const passwordHash = await bcrypt.hash('UbbSpace!2026', 12);
  await pool.query(
    `INSERT INTO users (nama, nim, email, password, role, status_akun)
     VALUES ('Admin Kampus UBB', 'ADMIN001', ?, ?, 'admin_kampus', 'Aktif')`,
    [email, passwordHash],
  );
}

export async function initializeDatabase() {
  if (!/^[A-Za-z0-9_-]+$/.test(databaseName)) {
    throw new Error('DB_NAME hanya boleh berisi huruf, angka, garis bawah, dan tanda hubung.');
  }
  const connection = await mysql.createConnection(connectionOptions);
  try {
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${databaseName}\`
       CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
  } finally {
    await connection.end();
  }

  const pool = mysql.createPool({
    ...connectionOptions,
    database: databaseName,
    waitForConnections: true,
    connectionLimit: 10,
    dateStrings: true,
  });
  try {
    for (const definition of tableDefinitions) {
      await pool.query(definition);
    }
    const [latitudeColumn] = await pool.query(
      "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'buildings' AND COLUMN_NAME = 'latitude'",
      [databaseName],
    );
    if (!latitudeColumn.length) {
      await pool.query('ALTER TABLE buildings ADD COLUMN latitude DECIMAL(10,7) NULL AFTER deskripsi');
      await pool.query('ALTER TABLE buildings ADD COLUMN longitude DECIMAL(10,7) NULL AFTER latitude');
    }
    await seedInitialData(pool);
  } catch (error) {
    await pool.end();
    throw error;
  }
  return pool;
}
