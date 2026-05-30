// src/controllers/reportController.js
// Export tiket ke CSV/JSON — dapat dikonversi ke Excel oleh frontend
// Untuk PDF gunakan library puppeteer atau jsPDF di frontend
const { query } = require('../utils/db');

/**
 * GET /api/reports/export?format=csv&from=2026-01-01&to=2026-12-31
 * Export tiket sebagai CSV (bisa dibuka di Excel)
 */
const exportTickets = async (req, res) => {
  try {
    const { format = 'csv', from, to, status, priority, area } = req.query;

    const conditions = [];
    const params = [];
    let i = 1;

    if (from)     { conditions.push(`t.created_at >= $${i++}`); params.push(from); }
    if (to)       { conditions.push(`t.created_at <= $${i++}`); params.push(to + 'T23:59:59'); }
    if (status)   { conditions.push(`t.status = $${i++}`);      params.push(status); }
    if (priority) { conditions.push(`t.priority = $${i++}`);    params.push(priority); }
    if (area)     { conditions.push(`t.area ILIKE $${i++}`);    params.push(`%${area}%`); }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await query(`
      SELECT
        t.ticket_number          AS "No Tiket",
        t.title                  AS "Judul",
        t.area                   AS "Area",
        t.priority               AS "Prioritas",
        t.status                 AS "Status",
        cb.name                  AS "Pelapor",
        cb.department            AS "Departemen",
        at.name                  AS "Engineer",
        t.response_time          AS "Response Time (menit)",
        t.completion_time        AS "Completion Time (menit)",
        t.rating                 AS "Rating",
        t.feedback               AS "Feedback",
        CASE WHEN t.sla_breached THEN 'Ya' ELSE 'Tidak' END AS "SLA Breach",
        TO_CHAR(t.created_at, 'DD/MM/YYYY HH24:MI')  AS "Dibuat",
        TO_CHAR(t.updated_at, 'DD/MM/YYYY HH24:MI')  AS "Diperbarui",
        TO_CHAR(t.closed_at,  'DD/MM/YYYY HH24:MI')  AS "Ditutup"
      FROM tickets t
      JOIN  users cb ON t.created_by   = cb.id
      LEFT JOIN users at ON t.assigned_to = at.id
      ${where}
      ORDER BY t.created_at DESC
    `, params);

    if (format === 'json') {
      return res.json({ success: true, data: result.rows, total: result.rows.length });
    }

    // CSV output
    if (!result.rows.length) {
      return res.status(404).json({ success: false, message: 'Tidak ada data' });
    }

    const headers = Object.keys(result.rows[0]);
    const csvLines = [
      headers.join(','),
      ...result.rows.map(row =>
        headers.map(h => {
          const val = row[h] == null ? '' : String(row[h]);
          // Escape commas and quotes
          return val.includes(',') || val.includes('"')
            ? `"${val.replace(/"/g, '""')}"`
            : val;
        }).join(',')
      ),
    ];

    const filename = `WOS_Export_${new Date().toISOString().slice(0, 10)}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    // BOM for Excel UTF-8 compatibility
    return res.send('\uFEFF' + csvLines.join('\r\n'));

  } catch (err) {
    console.error('Export error:', err);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

/**
 * GET /api/reports/summary
 * Ringkasan untuk dashboard analytics
 */
const getSummary = async (req, res) => {
  try {
    const { period = '30' } = req.query; // days

    const [overview, topEngineers, topAreas, trend] = await Promise.all([
      query(`
        SELECT
          COUNT(*)                                               AS total,
          COUNT(*) FILTER (WHERE status = 'OPEN')               AS open,
          COUNT(*) FILTER (WHERE status = 'ON PROCESS')         AS on_process,
          COUNT(*) FILTER (WHERE status = 'WAITING MATERIAL')   AS waiting,
          COUNT(*) FILTER (WHERE status = 'DONE')               AS done,
          COUNT(*) FILTER (WHERE status = 'CLOSED')             AS closed,
          COUNT(*) FILTER (WHERE status = 'REOPEN')             AS reopen,
          COUNT(*) FILTER (WHERE priority = 'URGENT')           AS urgent,
          COUNT(*) FILTER (WHERE sla_breached = TRUE)           AS sla_breached,
          ROUND(AVG(response_time))                             AS avg_response_min,
          ROUND(AVG(completion_time))                           AS avg_completion_min,
          ROUND(AVG(rating) FILTER (WHERE rating IS NOT NULL), 1) AS avg_rating
        FROM tickets
        WHERE created_at >= NOW() - ($1 || ' days')::INTERVAL
      `, [period]),

      query(`
        SELECT
          u.name,
          COUNT(t.id)                                              AS total,
          COUNT(t.id) FILTER (WHERE t.status = 'CLOSED')          AS closed,
          ROUND(AVG(t.response_time))                              AS avg_response,
          ROUND(AVG(t.rating) FILTER (WHERE t.rating IS NOT NULL), 1) AS avg_rating
        FROM users u
        LEFT JOIN tickets t ON t.assigned_to = u.id
          AND t.created_at >= NOW() - ($1 || ' days')::INTERVAL
        WHERE u.role = 'ENGINEERING' AND u.is_active = TRUE
        GROUP BY u.id, u.name
        ORDER BY closed DESC
      `, [period]),

      query(`
        SELECT area, COUNT(*) AS count
        FROM tickets
        WHERE created_at >= NOW() - ($1 || ' days')::INTERVAL
        GROUP BY area ORDER BY count DESC LIMIT 10
      `, [period]),

      query(`
        SELECT
          TO_CHAR(created_at, 'YYYY-MM-DD') AS date,
          COUNT(*) AS created,
          COUNT(*) FILTER (WHERE status IN ('DONE','CLOSED')) AS completed
        FROM tickets
        WHERE created_at >= NOW() - ($1 || ' days')::INTERVAL
        GROUP BY date ORDER BY date
      `, [period]),
    ]);

    return res.json({
      success: true,
      period: parseInt(period),
      overview: overview.rows[0],
      topEngineers: topEngineers.rows,
      topAreas: topAreas.rows,
      trend: trend.rows,
    });
  } catch (err) {
    console.error('Summary error:', err);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

module.exports = { exportTickets, getSummary };
