// src/controllers/ticketController.js
const { query, transaction } = require('../utils/db');
const { v4: uuidv4 } = require('uuid');
const wa = require('../services/whatsapp');

// ─── SLA deadlines per priority (hours) ───
const SLA_HOURS = { URGENT: 2, HIGH: 8, MEDIUM: 24, LOW: 72 };

// ─── Generate ticket number ───
async function generateTicketNumber() {
  const year = new Date().getFullYear();
  const res = await query(
    `SELECT COUNT(*) FROM tickets WHERE ticket_number LIKE $1`,
    [`WO-${year}-%`]
  );
  const seq = String(parseInt(res.rows[0].count) + 1).padStart(4, '0');
  return `WO-${year}-${seq}`;
}

// ─── Get engineering WA numbers ───
async function getEngineeringNumbers() {
  const res = await query(
    `SELECT whatsapp FROM users WHERE role IN ('ENGINEERING','ADMIN') AND is_active = TRUE AND whatsapp IS NOT NULL`
  );
  return res.rows.map(r => r.whatsapp).filter(Boolean);
}

// ─── Get user WA number ───
async function getUserWA(userId) {
  const res = await query('SELECT whatsapp FROM users WHERE id=$1', [userId]);
  return res.rows[0]?.whatsapp;
}

// ─────────────────────────────────────────────
// GET /api/tickets — list with filters
// ─────────────────────────────────────────────
const getTickets = async (req, res) => {
  try {
    const { status, priority, area, assigned_to, search, page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;
    const conditions = [];
    const params = [];
    let i = 1;

    // Role-based filter: employee only sees own tickets
    if (req.user.role === 'EMPLOYEE') {
      conditions.push(`t.created_by = $${i++}`);
      params.push(req.user.id);
    }

    if (status)      { conditions.push(`t.status = $${i++}`);      params.push(status); }
    if (priority)    { conditions.push(`t.priority = $${i++}`);    params.push(priority); }
    if (area)        { conditions.push(`t.area = $${i++}`);        params.push(area); }
    if (assigned_to) { conditions.push(`t.assigned_to = $${i++}`); params.push(assigned_to); }
    if (search)      {
      conditions.push(`(t.title ILIKE $${i} OR t.ticket_number ILIKE $${i} OR t.description ILIKE $${i})`);
      params.push(`%${search}%`); i++;
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const dataQ = `
      SELECT
        t.*,
        cb.name  AS reporter_name,   cb.department AS reporter_dept,
        cb.whatsapp AS reporter_wa,
        at.name  AS engineer_name,
        (SELECT COUNT(*) FROM ticket_photos tp WHERE tp.ticket_id = t.id) AS photo_count
      FROM tickets t
      JOIN users cb ON t.created_by = cb.id
      LEFT JOIN users at ON t.assigned_to = at.id
      ${where}
      ORDER BY
        CASE t.priority WHEN 'URGENT' THEN 1 WHEN 'HIGH' THEN 2 WHEN 'MEDIUM' THEN 3 ELSE 4 END,
        t.created_at DESC
      LIMIT $${i} OFFSET $${i+1}
    `;
    params.push(parseInt(limit), parseInt(offset));

    const countQ = `SELECT COUNT(*) FROM tickets t ${where}`;
    const countParams = params.slice(0, -2);

    const [data, count] = await Promise.all([
      query(dataQ, params),
      query(countQ, countParams),
    ]);

    return res.json({
      success: true,
      tickets: data.rows,
      pagination: { total: parseInt(count.rows[0].count), page: parseInt(page), limit: parseInt(limit) },
    });
  } catch (err) {
    console.error('getTickets error:', err);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ─────────────────────────────────────────────
// GET /api/tickets/:id — detail with logs & photos
// ─────────────────────────────────────────────
const getTicket = async (req, res) => {
  try {
    const { id } = req.params;
    const [ticketRes, logsRes, photosRes] = await Promise.all([
      query(`
        SELECT t.*, cb.name AS reporter_name, cb.department AS reporter_dept,
               cb.whatsapp AS reporter_wa, at.name AS engineer_name, at.whatsapp AS engineer_wa
        FROM tickets t
        JOIN users cb ON t.created_by = cb.id
        LEFT JOIN users at ON t.assigned_to = at.id
        WHERE t.id = $1
      `, [id]),
      query(`
        SELECT tl.*, u.name AS updater_name FROM ticket_logs tl
        JOIN users u ON tl.updated_by = u.id
        WHERE tl.ticket_id = $1 ORDER BY tl.created_at ASC
      `, [id]),
      query(`
        SELECT tp.*, u.name AS uploader_name FROM ticket_photos tp
        JOIN users u ON tp.uploaded_by = u.id
        WHERE tp.ticket_id = $1 ORDER BY tp.created_at ASC
      `, [id]),
    ]);

    if (!ticketRes.rows.length) {
      return res.status(404).json({ success: false, message: 'Tiket tidak ditemukan' });
    }

    // Employee can only see own tickets
    const ticket = ticketRes.rows[0];
    if (req.user.role === 'EMPLOYEE' && ticket.created_by !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Akses ditolak' });
    }

    return res.json({ success: true, ticket, logs: logsRes.rows, photos: photosRes.rows });
  } catch (err) {
    console.error('getTicket error:', err);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ─────────────────────────────────────────────
// POST /api/tickets — create ticket
// ─────────────────────────────────────────────
const createTicket = async (req, res) => {
  try {
    const { title, description, area, priority } = req.body;

    if (!title || !area || !priority) {
      return res.status(400).json({ success: false, message: 'title, area, priority wajib diisi' });
    }

    const ticketNumber = await generateTicketNumber();
    const slaDeadline  = new Date(Date.now() + SLA_HOURS[priority] * 3600000);

    const result = await transaction(async (client) => {
      const tRes = await client.query(`
        INSERT INTO tickets (ticket_number, title, description, area, priority, status, created_by, sla_deadline)
        VALUES ($1,$2,$3,$4,$5,'OPEN',$6,$7) RETURNING *
      `, [ticketNumber, title, description, area, priority, req.user.id, slaDeadline]);

      const ticket = tRes.rows[0];

      await client.query(`
        INSERT INTO ticket_logs (ticket_id, status, notes, updated_by)
        VALUES ($1,'OPEN','Tiket dibuat',$2)
      `, [ticket.id, req.user.id]);

      // In-app notification to all engineering
      const engineers = await client.query(
        `SELECT id FROM users WHERE role IN ('ENGINEERING','ADMIN') AND is_active = TRUE`
      );
      if (engineers.rows.length) {
        const notifValues = engineers.rows.map((e, idx) =>
          `($${idx * 4 + 1}, $${idx * 4 + 2}, $${idx * 4 + 3}, $${idx * 4 + 4})`
        ).join(',');
        const notifParams = engineers.rows.flatMap(e => [
          e.id, ticket.id,
          `Work Order Baru: ${title}`,
          `${area} — Prioritas: ${priority}`,
        ]);
        await client.query(
          `INSERT INTO notifications (user_id, ticket_id, title, message) VALUES ${notifValues}`,
          notifParams
        );
      }

      return ticket;
    });

    // WhatsApp notification (async — don't block response)
    getEngineeringNumbers().then(numbers => {
      if (numbers.length) {
        wa.notifyNewTicket({
          ticket_number: ticketNumber,
          title, area, priority, description,
          reporter_name: req.user.name,
          reporter_dept: req.user.department,
        }, numbers).catch(console.error);
      }
    });

    return res.status(201).json({ success: true, ticket: result });
  } catch (err) {
    console.error('createTicket error:', err);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ─────────────────────────────────────────────
// PUT /api/tickets/:id/status — update status
// ─────────────────────────────────────────────
const updateStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, notes } = req.body;
    const validStatuses = ['ON PROCESS', 'WAITING MATERIAL', 'DONE', 'CLOSED', 'REOPEN'];

    if (!validStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: 'Status tidak valid' });
    }

    // Get ticket with reporter info
    const tRes = await query(`
      SELECT t.*, cb.name AS reporter_name, cb.whatsapp AS reporter_wa,
             at.name AS engineer_name, at.whatsapp AS engineer_wa
      FROM tickets t
      JOIN users cb ON t.created_by = cb.id
      LEFT JOIN users at ON t.assigned_to = at.id
      WHERE t.id = $1
    `, [id]);

    if (!tRes.rows.length) {
      return res.status(404).json({ success: false, message: 'Tiket tidak ditemukan' });
    }

    const ticket = tRes.rows[0];

    // Permission checks
    if (status === 'CLOSED' || status === 'REOPEN') {
      if (req.user.role !== 'ADMIN' && ticket.created_by !== req.user.id) {
        return res.status(403).json({ success: false, message: 'Hanya pelapor yang dapat menutup/membuka tiket' });
      }
    } else {
      if (req.user.role === 'EMPLOYEE') {
        return res.status(403).json({ success: false, message: 'Engineering/Admin saja yang dapat mengubah status ini' });
      }
    }

    const updates = { status };
    let assignedTo = ticket.assigned_to;

    if (status === 'ON PROCESS' && !ticket.assigned_to) {
      assignedTo = req.user.id;
      const responseTime = Math.round((Date.now() - new Date(ticket.created_at)) / 60000);
      updates.assigned_to   = assignedTo;
      updates.response_time = responseTime;
    }

    if (status === 'DONE') {
      updates.completion_time = Math.round((Date.now() - new Date(ticket.created_at)) / 60000);
    }

    if (status === 'CLOSED') {
      updates.closed_at = 'NOW()';
    }

    if (status === 'REOPEN') {
      updates.closed_at = null;
    }

    // Build SET clause
    const setClauses = Object.entries(updates)
      .filter(([k]) => k !== 'closed_at' || updates.closed_at === 'NOW()')
      .map(([k, v], idx) => `${k} = ${v === 'NOW()' ? 'NOW()' : `$${idx + 2}`}`)
      .join(', ');

    const setParams = Object.entries(updates)
      .filter(([k, v]) => !(k === 'closed_at' && v === 'NOW()'))
      .map(([, v]) => v);

    await transaction(async (client) => {
      await client.query(
        `UPDATE tickets SET ${setClauses} WHERE id = $1`,
        [id, ...setParams]
      );
      await client.query(
        `INSERT INTO ticket_logs (ticket_id, status, notes, updated_by) VALUES ($1,$2,$3,$4)`,
        [id, status, notes || `Status diubah ke ${status}`, req.user.id]
      );

      // Notification to reporter
      await client.query(
        `INSERT INTO notifications (user_id, ticket_id, title, message)
         VALUES ($1,$2,$3,$4)`,
        [ticket.created_by, id, `Update Tiket ${ticket.ticket_number}`, `Status: ${status}`]
      );
    });

    // WhatsApp notifications (async)
    const reporterWA = ticket.reporter_wa;
    const engineerWA = ticket.engineer_wa || (assignedTo !== ticket.assigned_to
      ? (await query('SELECT whatsapp FROM users WHERE id=$1', [assignedTo])).rows[0]?.whatsapp
      : null);

    if (reporterWA) {
      if (status === 'ON PROCESS' && !ticket.assigned_to) {
        wa.notifyTicketAccepted(ticket, reporterWA, req.user.name).catch(console.error);
      } else if (['WAITING MATERIAL', 'DONE'].includes(status)) {
        wa.notifyStatusChanged(ticket, reporterWA, status, notes, req.user.name).catch(console.error);
      } else if (status === 'CLOSED') {
        wa.notifyTicketClosed({ ...ticket, rating: req.body.rating }, reporterWA).catch(console.error);
      }
    }

    if (status === 'REOPEN' && engineerWA) {
      wa.notifyTicketReopened(ticket, engineerWA, ticket.reporter_name).catch(console.error);
    }

    const updated = await query(`
      SELECT t.*, cb.name AS reporter_name, at.name AS engineer_name
      FROM tickets t JOIN users cb ON t.created_by = cb.id LEFT JOIN users at ON t.assigned_to = at.id
      WHERE t.id = $1`, [id]);

    return res.json({ success: true, ticket: updated.rows[0] });
  } catch (err) {
    console.error('updateStatus error:', err);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ─────────────────────────────────────────────
// PUT /api/tickets/:id/rate — submit rating
// ─────────────────────────────────────────────
const rateTicket = async (req, res) => {
  try {
    const { id } = req.params;
    const { rating, feedback } = req.body;

    if (!rating || rating < 1 || rating > 5) {
      return res.status(400).json({ success: false, message: 'Rating 1-5' });
    }

    const tRes = await query('SELECT * FROM tickets WHERE id=$1', [id]);
    if (!tRes.rows.length) return res.status(404).json({ success: false, message: 'Tiket tidak ditemukan' });

    const ticket = tRes.rows[0];
    if (ticket.created_by !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Hanya pelapor yang dapat memberikan rating' });
    }

    await query('UPDATE tickets SET rating=$1, feedback=$2 WHERE id=$3', [rating, feedback, id]);
    return res.json({ success: true, message: 'Rating berhasil disimpan' });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ─────────────────────────────────────────────
// POST /api/tickets/:id/photos — upload photo
// ─────────────────────────────────────────────
const { uploadToCloudinary } = require('../services/upload');

const uploadPhoto = async (req, res) => {
  try {
    const { id } = req.params;
    const { type = 'BEFORE', caption } = req.body;

    if (!req.files?.length) {
      return res.status(400).json({ success: false, message: 'Tidak ada file yang diupload' });
    }

    const uploaded = [];
    for (const file of req.files) {
      const result = await uploadToCloudinary(file.path, `wos/tickets/${id}`);
      const photoRes = await query(`
        INSERT INTO ticket_photos (ticket_id, photo_url, public_id, type, caption, uploaded_by)
        VALUES ($1,$2,$3,$4,$5,$6) RETURNING *
      `, [id, result.url, result.public_id, type, caption, req.user.id]);
      uploaded.push(photoRes.rows[0]);
    }

    return res.status(201).json({ success: true, photos: uploaded });
  } catch (err) {
    console.error('uploadPhoto error:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ─────────────────────────────────────────────
// GET /api/tickets/stats — dashboard stats
// ─────────────────────────────────────────────
const getStats = async (req, res) => {
  try {
    const [statusStats, priorityStats, areaStats, monthlyStats, slaStats] = await Promise.all([
      query(`SELECT status, COUNT(*) as count FROM tickets GROUP BY status`),
      query(`SELECT priority, COUNT(*) as count FROM tickets GROUP BY priority`),
      query(`SELECT area, COUNT(*) as count FROM tickets GROUP BY area ORDER BY count DESC LIMIT 10`),
      query(`
        SELECT TO_CHAR(created_at,'YYYY-MM') as month, COUNT(*) as count
        FROM tickets WHERE created_at >= NOW() - INTERVAL '12 months'
        GROUP BY month ORDER BY month
      `),
      query(`
        SELECT
          COUNT(*) FILTER (WHERE response_time IS NOT NULL AND response_time <= 60)  AS sla_met,
          COUNT(*) FILTER (WHERE response_time IS NOT NULL AND response_time > 120)  AS sla_breached,
          AVG(response_time)   AS avg_response,
          AVG(completion_time) AS avg_completion,
          AVG(rating) FILTER (WHERE rating IS NOT NULL) AS avg_rating
        FROM tickets
      `),
    ]);

    const engineerStats = await query(`
      SELECT
        u.name, u.id,
        COUNT(t.id)                                              AS total,
        COUNT(t.id) FILTER (WHERE t.status = 'CLOSED')          AS closed,
        AVG(t.response_time)                                     AS avg_response,
        AVG(t.completion_time)                                   AS avg_completion,
        AVG(t.rating) FILTER (WHERE t.rating IS NOT NULL)        AS avg_rating
      FROM users u
      LEFT JOIN tickets t ON t.assigned_to = u.id
      WHERE u.role = 'ENGINEERING'
      GROUP BY u.id, u.name
    `);

    return res.json({
      success: true,
      stats: {
        byStatus:   statusStats.rows,
        byPriority: priorityStats.rows,
        byArea:     areaStats.rows,
        monthly:    monthlyStats.rows,
        sla:        slaStats.rows[0],
        engineers:  engineerStats.rows,
      },
    });
  } catch (err) {
    console.error('getStats error:', err);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

module.exports = { getTickets, getTicket, createTicket, updateStatus, rateTicket, uploadPhoto, getStats };
