import 'dotenv/config';
import bcrypt from 'bcryptjs';
import cors from 'cors';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { mkdir, open, unlink } from 'node:fs/promises';
import jwt from 'jsonwebtoken';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { initializeDatabase } from './database.js';

const app = express();
const port = Number(process.env.PORT || 4000);
const pool = await initializeDatabase();
const jwtSecret = process.env.JWT_SECRET || 'ubb-space-local-dev-secret-change-me';
const uploadsDirectory = fileURLToPath(new URL('../uploads/', import.meta.url));
const maxLetterFileSize = 10 * 1024 * 1024;
await mkdir(uploadsDirectory, { recursive: true });

const configuredOrigins = [
  'http://localhost:5174',
  process.env.FRONTEND_ORIGIN,
  ...(process.env.FRONTEND_ORIGINS || '').split(','),
].filter(Boolean);
const isAllowedOrigin = (origin) => {
  if (configuredOrigins.includes(origin)) return true;
  try {
    const url = new URL(origin);
    return ['http:', 'https:'].includes(url.protocol)
      && ['localhost', '127.0.0.1', '[::1]', '::1'].includes(url.hostname);
  } catch {
    return false;
  }
};

app.use(cors({
  origin: (origin, callback) => callback(null, !origin || isAllowedOrigin(origin)),
}));
app.use(express.json({ limit: '1mb' }));
app.use('/uploads', express.static(uploadsDirectory, { dotfiles: 'deny', index: false }));

const asyncRoute = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);

const allowedLetterTypes = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};
const letterStorage = multer.diskStorage({
  destination: (_req, _file, callback) => callback(null, uploadsDirectory),
  filename: (_req, file, callback) => callback(null, `${randomUUID()}${extname(file.originalname).toLowerCase()}`),
});
const letterUpload = multer({
  storage: letterStorage,
  limits: { fileSize: maxLetterFileSize, files: 1, fields: 8, parts: 10, fieldSize: 64 * 1024 },
  fileFilter: (_req, file, callback) => {
    const extension = extname(file.originalname).toLowerCase();
    if (allowedLetterTypes[extension] !== file.mimetype) {
      const error = new Error('Lampiran harus berupa file PDF, DOC, atau DOCX.');
      error.code = 'INVALID_UPLOAD_TYPE';
      return callback(error);
    }
    callback(null, true);
  },
});
const parseLetterUpload = (req, res, next) => {
  letterUpload.single('letter_file')(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      const tooLarge = error.code === 'LIMIT_FILE_SIZE';
      return res.status(tooLarge ? 413 : 400).json({
        message: tooLarge
          ? 'Ukuran lampiran maksimal 10 MB.'
          : 'Lampiran tidak valid atau melebihi batas pengajuan.',
      });
    }
    if (error.code === 'INVALID_UPLOAD_TYPE') {
      return res.status(400).json({ message: error.message });
    }
    next(error);
  });
};

async function hasValidLetterSignature(file) {
  const handle = await open(file.path, 'r');
  try {
    const header = Buffer.alloc(8);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    const extension = extname(file.originalname).toLowerCase();
    if (extension === '.pdf') return bytesRead >= 5 && header.subarray(0, 5).toString() === '%PDF-';
    if (extension === '.doc') {
      return bytesRead >= 8 && header.equals(Buffer.from('D0CF11E0A1B11AE1', 'hex'));
    }
    return extension === '.docx'
      && bytesRead >= 4
      && header.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  } finally {
    await handle.close();
  }
}

async function removeUploadedFile(file) {
  try {
    await unlink(file.path);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error(`Gagal menghapus lampiran sementara ${file.filename}.`, error);
    }
  }
}

const requireAuth = asyncRoute(async (req, res, next) => {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return res.status(401).json({ message: 'Silakan masuk terlebih dahulu.' });
  let claims;
  try {
    claims = jwt.verify(token, jwtSecret);
  } catch {
    return res.status(401).json({ message: 'Sesi masuk tidak valid atau telah berakhir. Silakan masuk kembali.' });
  }
  const [users] = await pool.query(
    `SELECT id AS user_id, nama AS full_name, email, nim AS nim_nip, role,
            status_akun AS account_status
     FROM users WHERE id = ? LIMIT 1`,
    [claims.sub],
  );
  if (!users.length || users[0].account_status !== 'Aktif') {
    return res.status(403).json({ message: 'Akun belum aktif. Hubungi Admin Kampus.' });
  }
  req.user = users[0];
  next();
});

const requireAdmin = (req, res, next) => {
  if (req.user?.role !== 'admin_kampus') {
    return res.status(403).json({ message: 'Fitur ini hanya dapat diakses Admin Kampus.' });
  }
  next();
};

const requireBorrower = (req, res, next) => {
  if (!['mahasiswa', 'staf_fakultas'].includes(req.user?.role)) {
    return res.status(403).json({ message: 'Akun Admin Kampus tidak dapat mengajukan peminjaman.' });
  }
  next();
};

const toSqlDateTime = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    return null;
  }
  return `${value.replace('T', ' ')}:00`;
};

app.get('/api/health', asyncRoute(async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok' });
}));

app.post('/api/auth/register', asyncRoute(async (req, res) => {
  const fullName = typeof req.body.nama === 'string' ? req.body.nama.trim() : '';
  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const nim = typeof req.body.nim === 'string' ? req.body.nim.trim() : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const role = req.body.role;
  if (!fullName || fullName.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      || email.length > 255 || !nim || nim.length > 30
      || !['mahasiswa', 'staf_fakultas'].includes(role)
      || Buffer.byteLength(password, 'utf8') < 8 || Buffer.byteLength(password, 'utf8') > 72) {
    return res.status(400).json({ message: 'Periksa kembali nama, email, NIM, peran, dan kata sandi (8–72 byte).' });
  }
  const passwordHash = await bcrypt.hash(password, 12);
  try {
    await pool.query(
      `INSERT INTO users
       (nama, email, nim, password, role, status_akun)
       VALUES (?, ?, ?, ?, ?, 'Menunggu_Validasi')`,
      [fullName, email, nim, passwordHash, role],
    );
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'Email atau NIM sudah terdaftar.' });
    }
    throw error;
  }
  res.status(201).json({
    message: 'Pendaftaran berhasil dikirim. Tunggu validasi Admin Kampus sebelum masuk.',
    status_akun: 'Menunggu_Validasi',
  });
}));

app.post('/api/auth/login', asyncRoute(async (req, res) => {
  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const [users] = await pool.query(
    `SELECT id AS user_id, nama AS full_name, email, nim AS nim_nip, password,
            role, status_akun AS account_status
     FROM users WHERE email = ? LIMIT 1`,
    [email],
  );
  if (!users.length || !users[0].password
      || !await bcrypt.compare(password, users[0].password)) {
    return res.status(401).json({ message: 'Email atau kata sandi tidak sesuai.' });
  }
  const user = users[0];
  if (user.account_status === 'Menunggu_Validasi') {
    return res.status(403).json({ message: 'Akun Anda masih menunggu validasi Admin Kampus.' });
  }
  if (user.account_status !== 'Aktif') {
    return res.status(403).json({ message: 'Akun Anda belum aktif. Hubungi Admin Kampus.' });
  }
  await pool.query('UPDATE users SET last_login = NOW() WHERE id = ?', [user.user_id]);
  const [loginRows] = await pool.query('SELECT last_login FROM users WHERE id = ?', [user.user_id]);
  user.last_login = loginRows[0].last_login;
  const token = jwt.sign({ sub: user.user_id }, jwtSecret, { expiresIn: '8h' });
  const { password: _password, ...safeUser } = user;
  res.json({ token, user: safeUser });
}));

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

app.get('/api/rooms', asyncRoute(async (_req, res) => {
  const [rooms] = await pool.query(
    `SELECT r.id AS room_id, r.nama_ruangan AS room_name, r.kapasitas AS capacity,
            r.fasilitas AS facilities, b.id AS building_id,
            b.nama_gedung AS building_name, z.nama_zona AS zone_name
     FROM rooms r
     JOIN buildings b ON b.id = r.building_id
     JOIN campus_zones z ON z.id = b.zone_id
     WHERE r.status_tersedia = 1
     ORDER BY b.nama_gedung, r.nama_ruangan`,
  );
  res.json(rooms);
}));

app.get('/api/campus-map', asyncRoute(async (_req, res) => {
  const [zones] = await pool.query(
    `SELECT id AS zone_id, nama_zona AS zone_name, keterangan,
            koordinat AS polygon_wkt
     FROM campus_zones
     ORDER BY id`,
  );
  const [buildings] = await pool.query(
    `SELECT b.id AS building_id, b.zone_id, b.nama_gedung AS building_name,
            b.kode_gedung AS building_code, b.deskripsi, b.latitude, b.longitude,
            z.nama_zona AS zone_name
     FROM buildings b
     JOIN campus_zones z ON z.id = b.zone_id
     ORDER BY b.nama_gedung`,
  );
  const [rooms] = await pool.query(
    `SELECT r.id AS room_id, r.building_id, r.nama_ruangan AS room_name,
            r.kapasitas AS capacity, r.fasilitas AS facilities
     FROM rooms r
     WHERE r.status_tersedia = 1
     ORDER BY r.building_id, r.nama_ruangan`,
  );
  res.json({ zones, buildings, rooms });
}));

app.get('/api/reservations', requireAuth, asyncRoute(async (req, res) => {
  const { from, to, status } = req.query;
  const conditions = [];
  const values = [];
  if (status) {
    if (!['Menunggu_Validasi', 'Disetujui', 'Ditolak', 'Sedang_Digunakan', 'Selesai'].includes(status)) {
      return res.status(400).json({ message: 'Status pengajuan tidak valid.' });
    }
    conditions.push('bs.status = ?');
    values.push(status);
  }
  if (from) {
    conditions.push('rr.tanggal_selesai >= ?');
    values.push(from);
  }
  if (to) {
    conditions.push('rr.tanggal_mulai < ?');
    values.push(to);
  }
  if (req.user.role !== 'admin_kampus') {
    conditions.push('rr.user_id = ?');
    values.push(req.user.user_id);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const [reservations] = await pool.query(
    `SELECT rr.id AS reservation_id, rr.user_id, rr.nama_peminjam AS borrower_name,
            rr.nim_peminjam AS nim_nip, u.role AS borrower_role, rr.room_id,
            r.nama_ruangan AS room_name, b.nama_gedung AS building_name,
            rr.nama_kegiatan AS event_name, rr.file_surat AS letter_file_path,
            SUBSTRING_INDEX(rr.file_surat, '/', -1) AS letter_original_name,
            rr.tanggal_mulai AS start_time, rr.tanggal_selesai AS end_time,
            bs.status AS approval_status, bs.catatan_admin AS rejection_reason,
            bs.tanggal_validasi AS reviewed_at, rr.tanggal_pengajuan AS created_at,
            CASE WHEN bs.status IN ('Disetujui', 'Sedang_Digunakan', 'Selesai')
              THEN CONCAT('UBB/SPACE/', YEAR(rr.tanggal_pengajuan), '/',
                LPAD(rr.id, 4, '0')) ELSE NULL END AS approval_letter_no,
            DATE(bs.tanggal_validasi) AS approval_letter_date
     FROM room_reservations rr
     JOIN users u ON u.id = rr.user_id
     JOIN rooms r ON r.id = rr.room_id
     JOIN buildings b ON b.id = r.building_id
     JOIN booking_statuses bs ON bs.reservation_id = rr.id
     ${where}
     ORDER BY rr.tanggal_mulai DESC`,
    values,
  );
  res.json(reservations);
}));

app.get('/api/admin/accounts', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const accountStatus = req.query.status || 'Menunggu_Validasi';
  if (!['Menunggu_Validasi', 'Aktif'].includes(accountStatus)) {
    return res.status(400).json({ message: 'Status akun tidak valid.' });
  }
  const [accounts] = await pool.query(
    `SELECT id AS user_id, nama AS full_name, email, nim AS nim_nip,
            role, status_akun AS account_status, created_at
     FROM users
     WHERE status_akun = ? AND role IN ('mahasiswa', 'staf_fakultas')
     ORDER BY created_at ASC`,
    [accountStatus],
  );
  res.json(accounts);
}));

app.post('/api/admin/accounts/:id/decision', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const userId = Number(req.params.id);
  if (!Number.isInteger(userId)) {
    return res.status(400).json({ message: 'ID akun tidak valid.' });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [accounts] = await connection.query(
      `SELECT role, status_akun FROM users WHERE id = ? FOR UPDATE`,
      [userId],
    );
    if (!accounts.length || !['mahasiswa', 'staf_fakultas'].includes(accounts[0].role)) {
      await connection.rollback();
      return res.status(404).json({ message: 'Pendaftaran akun tidak ditemukan.' });
    }
    if (accounts[0].status_akun !== 'Menunggu_Validasi') {
      await connection.rollback();
      return res.status(409).json({ message: 'Pendaftaran akun ini sudah divalidasi.' });
    }
    await connection.query(
      `UPDATE users SET status_akun = 'Aktif' WHERE id = ?`,
      [userId],
    );
    await connection.commit();
    res.json({
      user_id: userId,
      status_akun: 'Aktif',
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

app.post('/api/reservations', requireAuth, requireBorrower, parseLetterUpload, asyncRoute(async (req, res) => {
  const uploadedFile = req.file;
  let keepUploadedFile = false;
  try {
    if (!uploadedFile) {
      return res.status(400).json({ message: 'Surat peminjaman yang telah diisi dan ditandatangani wajib dilampirkan.' });
    }
    if (!await hasValidLetterSignature(uploadedFile)) {
      return res.status(400).json({ message: 'Isi file tidak sesuai dengan format PDF, DOC, atau DOCX.' });
    }

    const roomId = Number(req.body.room_id);
    const eventName = typeof req.body.event_name === 'string' ? req.body.event_name.trim() : '';
    const startTime = toSqlDateTime(req.body.start_time);
    const endTime = toSqlDateTime(req.body.end_time);
    const userId = Number(req.user.user_id);
    if (!Number.isInteger(userId) || !Number.isInteger(roomId)
        || !eventName || eventName.length > 150 || !startTime || !endTime || startTime >= endTime) {
      return res.status(400).json({ message: 'Data pengajuan belum lengkap atau tidak valid.' });
    }

    const originalName = uploadedFile.originalname
      .replace(/\\/g, '/')
      .split('/')
      .pop()
      .slice(0, 255);
    const filePath = `/uploads/${uploadedFile.filename}`;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rooms] = await connection.query(
        'SELECT id, nama_ruangan FROM rooms WHERE id = ? AND status_tersedia = 1 FOR UPDATE',
        [roomId],
      );
      if (!rooms.length) {
        await connection.rollback();
        return res.status(404).json({ message: 'Ruangan tidak ditemukan atau sedang nonaktif.' });
      }
      const [users] = await connection.query(
        `SELECT id FROM users
         WHERE id = ? AND role IN ('mahasiswa', 'staf_fakultas')`,
        [userId],
      );
      if (!users.length) {
        await connection.rollback();
        return res.status(400).json({ message: 'Akun ini tidak dapat mengajukan peminjaman.' });
      }
      const [conflicts] = await connection.query(
        `SELECT rr.id FROM room_reservations rr
         JOIN booking_statuses bs ON bs.reservation_id = rr.id
         WHERE rr.room_id = ?
           AND bs.status IN ('Menunggu_Validasi', 'Disetujui', 'Sedang_Digunakan')
           AND rr.tanggal_mulai < ? AND rr.tanggal_selesai > ?
         LIMIT 1`,
        [roomId, endTime, startTime],
      );
      if (conflicts.length) {
        await connection.rollback();
        return res.status(409).json({ message: 'Jadwal ruangan berbenturan dengan pengajuan lain.' });
      }
      const [result] = await connection.query(
        `INSERT INTO room_reservations
         (user_id, nama_peminjam, nim_peminjam, room_id, nama_kegiatan,
          tanggal_mulai, tanggal_selesai, file_surat)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          userId,
          req.user.full_name,
          req.user.nim_nip,
          roomId,
          eventName,
          startTime,
          endTime,
          filePath,
        ],
      );
      await connection.query(
        `INSERT INTO booking_statuses
         (reservation_id, room_id, nama_ruangan_dipinjam, status)
         VALUES (?, ?, ?, 'Menunggu_Validasi')`,
        [result.insertId, roomId, rooms[0].nama_ruangan],
      );
      await connection.commit();
      keepUploadedFile = true;
      res.status(201).json({
        reservation_id: result.insertId,
        status: 'Menunggu_Validasi',
        letter_file_path: filePath,
        letter_original_name: originalName,
      });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  } finally {
    if (uploadedFile && !keepUploadedFile) await removeUploadedFile(uploadedFile);
  }
}));

app.post('/api/reservations/:id/decision', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const reservationId = Number(req.params.id);
  const decision = req.body.status || req.body.decision;
  const reason = typeof req.body.rejection_reason === 'string'
    ? req.body.rejection_reason.trim()
    : '';
  const allowedStatuses = ['Disetujui', 'Ditolak', 'Sedang_Digunakan', 'Selesai'];
  if (!Number.isInteger(reservationId) || !allowedStatuses.includes(decision)
      || (decision === 'Ditolak' && !reason)) {
    return res.status(400).json({ message: 'Keputusan admin atau alasannya tidak valid.' });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [reservations] = await connection.query(
      `SELECT rr.room_id, rr.tanggal_mulai, rr.tanggal_selesai,
              bs.id AS booking_status_id, bs.status,
              rr.tanggal_selesai <= NOW() AS has_ended
       FROM room_reservations rr
       JOIN booking_statuses bs ON bs.reservation_id = rr.id
       WHERE rr.id = ? FOR UPDATE`,
      [reservationId],
    );
    if (!reservations.length) {
      await connection.rollback();
      return res.status(404).json({ message: 'Pengajuan tidak ditemukan.' });
    }
    const currentStatus = reservations[0].status;
    if (decision === 'Disetujui' || decision === 'Ditolak') {
      if (currentStatus !== 'Menunggu_Validasi') {
        await connection.rollback();
        return res.status(409).json({ message: 'Pengajuan ini sudah divalidasi.' });
      }
    } else if (decision === 'Sedang_Digunakan') {
      if (currentStatus !== 'Disetujui') {
        await connection.rollback();
        return res.status(409).json({ message: 'Ruangan hanya dapat ditandai sedang digunakan setelah disetujui.' });
      }
    } else if (!['Disetujui', 'Sedang_Digunakan'].includes(currentStatus)
        || !Number(reservations[0].has_ended)) {
      await connection.rollback();
      return res.status(409).json({ message: 'Peminjaman hanya dapat ditandai selesai setelah waktu kegiatan berakhir.' });
    }
    if (decision === 'Disetujui') {
      await connection.query(
        'SELECT id FROM rooms WHERE id = ? FOR UPDATE',
        [reservations[0].room_id],
      );
      const [conflicts] = await connection.query(
        `SELECT rr.id FROM room_reservations rr
         JOIN booking_statuses bs ON bs.reservation_id = rr.id
         WHERE rr.room_id = ? AND rr.id <> ?
           AND bs.status IN ('Disetujui', 'Sedang_Digunakan')
           AND rr.tanggal_mulai < ? AND rr.tanggal_selesai > ?
         LIMIT 1`,
        [
          reservations[0].room_id,
          reservationId,
          reservations[0].tanggal_selesai,
          reservations[0].tanggal_mulai,
        ],
      );
      if (conflicts.length) {
        await connection.rollback();
        return res.status(409).json({
          message: 'Jadwal sudah diisi peminjaman lain yang disetujui. Pengajuan tidak dapat disetujui.',
        });
      }
    }
    await connection.query(
      `UPDATE booking_statuses
       SET status = ?, tanggal_validasi = NOW(), catatan_admin = ?
       WHERE id = ?`,
      [decision, decision === 'Ditolak' ? reason : null, reservations[0].booking_status_id],
    );
    await connection.commit();
    res.json({ reservation_id: reservationId, status: decision });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ message: 'Terjadi kesalahan pada server.' });
});

app.listen(port, () => {
  console.log(`UBB Space API berjalan di http://127.0.0.1:${port}`);
  console.log(`Database ${process.env.DB_NAME || 'UBB-Space'} siap (6 tabel dan data awal diperiksa).`);
});
