// src/routes/index.js
const router = require('express').Router();
const { auth, requireRole } = require('../middleware/auth');
const { upload } = require('../services/upload');

// ── Controllers ──
const authCtrl   = require('../controllers/authController');
const ticketCtrl = require('../controllers/ticketController');
const userCtrl   = require('../controllers/userController');
const notifCtrl  = require('../controllers/notificationController');
const reportCtrl = require('../controllers/reportController');
const wa         = require('../services/whatsapp');

// ────────────────────────────────
// AUTH
// ────────────────────────────────
router.post('/auth/login',          authCtrl.login);
router.get ('/auth/me',             auth, authCtrl.getMe);
router.put ('/auth/profile',        auth, authCtrl.updateProfile);
router.put ('/auth/password',       auth, authCtrl.changePassword);

// ────────────────────────────────
// TICKETS
// ────────────────────────────────
router.get ('/tickets/stats',       auth, ticketCtrl.getStats);
router.get ('/tickets',             auth, ticketCtrl.getTickets);
router.get ('/tickets/:id',         auth, ticketCtrl.getTicket);
router.post('/tickets',             auth, ticketCtrl.createTicket);
router.put ('/tickets/:id/status',  auth, ticketCtrl.updateStatus);
router.put ('/tickets/:id/rate',    auth, ticketCtrl.rateTicket);
router.post('/tickets/:id/photos',  auth, upload.array('photos', 5), ticketCtrl.uploadPhoto);

// ────────────────────────────────
// USERS (Admin only)
// ────────────────────────────────
router.get ('/users',       auth, requireRole('ADMIN'), userCtrl.getUsers);
router.post('/users',       auth, requireRole('ADMIN'), userCtrl.createUser);
router.put ('/users/:id',   auth, requireRole('ADMIN'), userCtrl.updateUser);
router.delete('/users/:id', auth, requireRole('ADMIN'), userCtrl.deleteUser);

// ────────────────────────────────
// NOTIFICATIONS
// ────────────────────────────────
router.get('/notifications',               auth, notifCtrl.getNotifications);
router.put('/notifications/read-all',      auth, notifCtrl.markAllRead);
router.put('/notifications/:id/read',      auth, notifCtrl.markRead);

// ────────────────────────────────
// REPORTS (Admin + Engineering)
// ────────────────────────────────
router.get('/reports/export',  auth, requireRole('ADMIN','ENGINEERING'), reportCtrl.exportTickets);
router.get('/reports/summary', auth, requireRole('ADMIN','ENGINEERING'), reportCtrl.getSummary);

// ────────────────────────────────
// WHATSAPP WEBHOOK
// GET  — Meta verification
// POST — Incoming messages
// ────────────────────────────────
router.get ('/webhook/whatsapp', wa.verifyWebhook);
router.post('/webhook/whatsapp', wa.handleWebhook);

// ────────────────────────────────
// HEALTH CHECK
// ────────────────────────────────
router.get('/health', (req, res) =>
  res.json({ status: 'ok', service: 'Engineering WOS API', timestamp: new Date().toISOString() })
);

module.exports = router;
