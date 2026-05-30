// src/services/scheduler.js
// Scheduled jobs: SLA monitoring, auto-close, daily report
const { query, pool } = require('../utils/db');
const wa = require('./whatsapp');

/**
 * SLA Breach Detector
 * Cek tiket yang melewati deadline — jalankan setiap 10 menit
 */
async function checkSLABreaches(io) {
  try {
    const breached = await query(`
      SELECT t.*, u.whatsapp AS reporter_wa,
             u.name AS reporter_name,
             a.whatsapp AS admin_wa
      FROM tickets t
      JOIN users u ON t.created_by = u.id
      CROSS JOIN (SELECT whatsapp FROM users WHERE role='ADMIN' AND is_active=TRUE LIMIT 1) a
      WHERE t.sla_deadline < NOW()
        AND t.sla_breached = FALSE
        AND t.status NOT IN ('DONE','CLOSED')
    `);

    if (!breached.rows.length) return;

    console.log(`⚠️  SLA breach: ${breached.rows.length} tiket`);

    const adminNums = (await query(
      `SELECT whatsapp FROM users WHERE role='ADMIN' AND is_active=TRUE AND whatsapp IS NOT NULL`
    )).rows.map(r => r.whatsapp);

    for (const ticket of breached.rows) {
      // Mark breached
      await query(`UPDATE tickets SET sla_breached=TRUE WHERE id=$1`, [ticket.id]);

      // Log
      await query(
        `INSERT INTO ticket_logs (ticket_id, status, notes, updated_by)
         SELECT $1, $2, $3, id FROM users WHERE role='ADMIN' LIMIT 1`,
        [ticket.id, ticket.status, '⚠️ SLA Deadline terlewati']
      );

      // WA to admins
      if (adminNums.length) {
        wa.notifySLABreach(ticket, adminNums).catch(console.error);
      }

      // Socket emit
      if (io) {
        io.to('role:ADMIN').emit('sla:breached', ticket);
        io.to('role:ENGINEERING').emit('sla:breached', ticket);
      }
    }
  } catch (err) {
    console.error('SLA checker error:', err.message);
  }
}

/**
 * Auto-reminder ke pelapor jika tiket DONE > 24 jam belum di-close
 */
async function remindPendingClose() {
  try {
    const pending = await query(`
      SELECT t.*, u.whatsapp AS reporter_wa, u.name AS reporter_name
      FROM tickets t
      JOIN users u ON t.created_by = u.id
      WHERE t.status = 'DONE'
        AND t.updated_at < NOW() - INTERVAL '24 hours'
        AND u.whatsapp IS NOT NULL
    `);

    for (const ticket of pending.rows) {
      const msg =
`⏰ *REMINDER* — ${process.env.HOTEL_NAME}

Tiket ${ticket.ticket_number} sudah selesai dikerjakan namun belum Anda tutup.

*Masalah:* ${ticket.title}
*Area:* ${ticket.area}

Silakan verifikasi dan tutup tiket melalui aplikasi WOS jika pekerjaan sudah memuaskan.`;

      wa.sendText(ticket.reporter_wa, msg).catch(console.error);
    }

    if (pending.rows.length) {
      console.log(`📩 Sent ${pending.rows.length} pending-close reminders`);
    }
  } catch (err) {
    console.error('Reminder error:', err.message);
  }
}

/**
 * Daily summary report ke Admin setiap jam 07:00
 */
async function sendDailyReport() {
  try {
    const [todayStats, openUrgent] = await Promise.all([
      query(`
        SELECT
          COUNT(*) FILTER (WHERE created_at::date = CURRENT_DATE)           AS created_today,
          COUNT(*) FILTER (WHERE status = 'OPEN')                            AS open,
          COUNT(*) FILTER (WHERE status = 'ON PROCESS')                      AS on_process,
          COUNT(*) FILTER (WHERE status = 'WAITING MATERIAL')                AS waiting,
          COUNT(*) FILTER (WHERE status IN ('DONE','CLOSED')
                           AND updated_at::date = CURRENT_DATE)              AS closed_today,
          COUNT(*) FILTER (WHERE sla_breached = TRUE AND status NOT IN ('DONE','CLOSED')) AS sla_breached
        FROM tickets
      `),
      query(`
        SELECT ticket_number, title, area, created_at
        FROM tickets
        WHERE priority = 'URGENT' AND status NOT IN ('DONE','CLOSED')
        ORDER BY created_at ASC LIMIT 5
      `),
    ]);

    const s = todayStats.rows[0];
    const adminNums = (await query(
      `SELECT whatsapp FROM users WHERE role='ADMIN' AND is_active=TRUE AND whatsapp IS NOT NULL`
    )).rows.map(r => r.whatsapp);

    if (!adminNums.length) return;

    const urgentList = openUrgent.rows.length
      ? openUrgent.rows.map(t => `  • ${t.ticket_number} — ${t.title} (${t.area})`).join('\n')
      : '  Tidak ada';

    const msg =
`📊 *DAILY REPORT* — ${process.env.HOTEL_NAME}
${new Date().toLocaleDateString('id-ID', { weekday:'long', year:'numeric', month:'long', day:'numeric' })}

*Tiket Hari Ini:*
🆕 Dibuat    : ${s.created_today}
🔓 Open      : ${s.open}
🔧 On Process: ${s.on_process}
⏳ Waiting   : ${s.waiting}
✅ Selesai   : ${s.closed_today}
⚠️  SLA Breach: ${s.sla_breached}

*URGENT Belum Selesai:*
${urgentList}`;

    await Promise.allSettled(adminNums.map(n => wa.sendText(n, msg)));
    console.log('📊 Daily report sent to', adminNums.length, 'admin(s)');
  } catch (err) {
    console.error('Daily report error:', err.message);
  }
}

/**
 * Start all schedulers
 * Dipanggil dari server.js
 */
function startSchedulers(io) {
  // SLA check every 10 minutes
  setInterval(() => checkSLABreaches(io), 10 * 60 * 1000);

  // Pending-close reminder every 4 hours
  setInterval(remindPendingClose, 4 * 60 * 60 * 1000);

  // Daily report at 07:00 — check every minute
  setInterval(() => {
    const now = new Date();
    if (now.getHours() === 7 && now.getMinutes() === 0) {
      sendDailyReport();
    }
  }, 60 * 1000);

  console.log('⏰ Schedulers started (SLA/reminder/daily-report)');
}

module.exports = { startSchedulers, checkSLABreaches, remindPendingClose, sendDailyReport };
