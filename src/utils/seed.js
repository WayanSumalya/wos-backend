// src/utils/seed.js
require('dotenv').config();
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

const pool = new Pool({
  host: process.env.DB_HOST, port: process.env.DB_PORT,
  database: process.env.DB_NAME, user: process.env.DB_USER, password: process.env.DB_PASSWORD,
});

async function seed() {
  const client = await pool.connect();
  try {
    console.log('🌱 Seeding database...');
    const hash = await bcrypt.hash('password123', 10);

    // Users
    const userRes = await client.query(`
      INSERT INTO users (name, username, password, role, department, whatsapp) VALUES
        ('Sari Dewi',        'sari',    $1, 'EMPLOYEE',    'Housekeeping', '6281234567890'),
        ('Budi Santoso',     'budi',    $1, 'ENGINEERING', 'Engineering',  '6281234567891'),
        ('Reza Firmansyah',  'reza',    $1, 'ENGINEERING', 'Engineering',  '6281234567893'),
        ('Agus Setiawan',    'agus',    $1, 'ENGINEERING', 'Engineering',  '6281234567894'),
        ('Admin Hotel',      'admin',   $1, 'ADMIN',       'Management',   '6281234567892'),
        ('Chef Hendra',      'hendra',  $1, 'EMPLOYEE',    'F&B',          '6281234567895'),
        ('Nita Kusuma',      'nita',    $1, 'EMPLOYEE',    'Recreation',   '6281234567896'),
        ('Guntur Wibawa',    'guntur',  $1, 'EMPLOYEE',    'Security',     '6281234567897')
      ON CONFLICT (username) DO NOTHING
      RETURNING id, username
    `, [hash]);

    const u = {};
    userRes.rows.forEach(r => { u[r.username] = r.id; });

    if (!u.sari) {
      const r2 = await client.query('SELECT id, username FROM users');
      r2.rows.forEach(r => { u[r.username] = r.id; });
    }

    const now = new Date();
    const hoursAgo = (h) => new Date(now - h * 3600000).toISOString();

    // Tickets
    const ticketData = [
      ['WO-2026-001', 'AC tidak dingin di Room 301', 'AC unit di kamar 301 tidak mengeluarkan udara dingin sejak pagi.', 'Room 301', 'URGENT', 'ON PROCESS', u.sari, u.budi, 45, hoursAgo(3)],
      ['WO-2026-002', 'Lampu lobby utama mati', '3 titik lampu chandelier di lobby utama mati bersamaan.', 'Lobby', 'HIGH', 'WAITING MATERIAL', u.guntur, u.reza, 60, hoursAgo(20)],
      ['WO-2026-003', 'Kebocoran pipa di kitchen', 'Pipa air bawah sink di main kitchen bocor.', 'Kitchen', 'URGENT', 'DONE', u.hendra, u.budi, 20, hoursAgo(25)],
      ['WO-2026-004', 'Pompa kolam renang lemah', 'Sirkulasi air kolam renang sangat lemah.', 'Pool', 'MEDIUM', 'OPEN', u.nita, null, null, hoursAgo(1)],
      ['WO-2026-005', 'Pintu kamar 205 macet', 'Kunci elektronik kamar 205 tidak merespons kartu.', 'Room 205', 'HIGH', 'CLOSED', u.sari, u.reza, 15, hoursAgo(48)],
      ['WO-2026-006', 'CCTV Area Parkir Offline', 'Kamera CCTV nomor 3 dan 4 di area parkir offline.', 'Parkir', 'MEDIUM', 'ON PROCESS', u.guntur, u.agus, 90, hoursAgo(2)],
    ];

    for (const [tn, title, desc, area, priority, status, createdBy, assignedTo, responseTime, createdAt] of ticketData) {
      await client.query(`
        INSERT INTO tickets (ticket_number, title, description, area, priority, status, created_by, assigned_to, response_time, rating, closed_at, created_at, updated_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12)
        ON CONFLICT (ticket_number) DO NOTHING
      `, [tn, title, desc, area, priority, status, createdBy, assignedTo, responseTime,
          status === 'CLOSED' ? 5 : null,
          status === 'CLOSED' ? hoursAgo(46) : null,
          createdAt]);
    }

    console.log('✅ Seed completed!');
    console.log('\n🔑 Login credentials:');
    console.log('   Employee  : sari / password123');
    console.log('   Engineer  : budi / password123');
    console.log('   Admin     : admin / password123');
  } catch (err) {
    console.error('❌ Seed failed:', err.message);
  } finally {
    client.release();
    await pool.end();
  }
}

seed();
