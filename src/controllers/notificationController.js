// src/controllers/notificationController.js
const { query } = require('../utils/db');

// GET /api/notifications
const getNotifications = async (req, res) => {
  try {
    const result = await query(`
      SELECT n.*, t.ticket_number, t.title AS ticket_title, t.status AS ticket_status
      FROM notifications n
      LEFT JOIN tickets t ON n.ticket_id = t.id
      WHERE n.user_id = $1
      ORDER BY n.created_at DESC
      LIMIT 50
    `, [req.user.id]);

    const unread = result.rows.filter(n => !n.is_read).length;
    return res.json({ success: true, notifications: result.rows, unread });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// PUT /api/notifications/read-all
const markAllRead = async (req, res) => {
  try {
    await query('UPDATE notifications SET is_read = TRUE WHERE user_id = $1', [req.user.id]);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// PUT /api/notifications/:id/read
const markRead = async (req, res) => {
  try {
    await query('UPDATE notifications SET is_read = TRUE WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

module.exports = { getNotifications, markAllRead, markRead };
