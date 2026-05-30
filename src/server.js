// src/server.js
require('dotenv').config();
const express    = require('express');
const http       = require('http');
const { Server } = require('socket.io');
const cors       = require('cors');
const helmet     = require('helmet');
const morgan     = require('morgan');
const rateLimit  = require('express-rate-limit');
const path       = require('path');

const routes = require('./routes');
const { pool } = require('./utils/db');
const { startSchedulers } = require('./services/scheduler');

// ─── App & HTTP Server ───
const app    = express();
const server = http.createServer(app);

// ─── Socket.IO ───
const io = new Server(server, {
  cors: {
    origin: process.env.FRONTEND_URL || 'http://localhost:3000',
    methods: ['GET', 'POST'],
  },
});

// Make io accessible in controllers via req.app.get('io')
app.set('io', io);

// ─── Security & Middleware ───
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: process.env.FRONTEND_URL || 'http://localhost:3000', credentials: true }));
app.use(morgan('dev'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Rate limiting
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 200, standardHeaders: true });
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, message: 'Too many login attempts' });
app.use('/api/auth/login', authLimiter);
app.use('/api', limiter);

// ─── Routes ───
app.use('/api', routes);

// ─── Static (uploaded files fallback) ───
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// ─── 404 ───
app.use((req, res) => res.status(404).json({ success: false, message: 'Endpoint tidak ditemukan' }));

// ─── Global error handler ───
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ success: false, message: err.message || 'Internal server error' });
});

// ─────────────────────────────────────────────
// SOCKET.IO — Real-time Events
// ─────────────────────────────────────────────
io.on('connection', (socket) => {
  console.log(`🔌 Socket connected: ${socket.id}`);

  // Client joins personal room (userId) and role room
  socket.on('join', ({ userId, role }) => {
    socket.join(`user:${userId}`);
    socket.join(`role:${role}`);
    console.log(`   → joined rooms: user:${userId}, role:${role}`);
  });

  socket.on('disconnect', () => {
    console.log(`🔌 Socket disconnected: ${socket.id}`);
  });
});

// ─── Emit helpers (used by controllers) ───
// Call via: req.app.get('io').emitTicketUpdate(ticket)
io.emitTicketUpdate = (ticket) => {
  io.to('role:ENGINEERING').emit('ticket:updated', ticket);
  io.to('role:ADMIN').emit('ticket:updated', ticket);
  io.to(`user:${ticket.created_by}`).emit('ticket:updated', ticket);
};

io.emitNewTicket = (ticket) => {
  io.to('role:ENGINEERING').emit('ticket:new', ticket);
  io.to('role:ADMIN').emit('ticket:new', ticket);
};

io.emitNotification = (userId, notification) => {
  io.to(`user:${userId}`).emit('notification:new', notification);
};

// ─── DB connectivity check ───
async function checkDB() {
  try {
    await pool.query('SELECT 1');
    console.log('✅ PostgreSQL connected');
  } catch (err) {
    console.error('❌ PostgreSQL connection failed:', err.message);
    console.error('   Make sure PostgreSQL is running and .env is configured');
    process.exit(1);
  }
}

// ─── SLA Breached Checker (runs every 10 minutes) ───
setInterval(async () => {
  try {
    const breached = await pool.query(`
      SELECT t.*, u.whatsapp AS reporter_wa
      FROM tickets t
      JOIN users u ON t.created_by = u.id
      WHERE t.sla_deadline < NOW()
        AND t.sla_breached = FALSE
        AND t.status NOT IN ('DONE','CLOSED')
    `);

    if (breached.rows.length) {
      console.log(`⚠️  ${breached.rows.length} SLA breach(es) detected`);

      const adminNums = (await pool.query(
        `SELECT whatsapp FROM users WHERE role='ADMIN' AND is_active=TRUE AND whatsapp IS NOT NULL`
      )).rows.map(r => r.whatsapp);

      for (const ticket of breached.rows) {
        await pool.query(`UPDATE tickets SET sla_breached=TRUE WHERE id=$1`, [ticket.id]);

        if (adminNums.length) {
          const wa = require('./services/whatsapp');
          wa.notifySLABreach(ticket, adminNums).catch(console.error);
        }

        io.to('role:ADMIN').emit('sla:breached', ticket);
        io.to('role:ENGINEERING').emit('sla:breached', ticket);
      }
    }
  } catch (err) {
    console.error('SLA checker error:', err.message);
  }
}, 10 * 60 * 1000);

// ─── Start ───
const PORT = process.env.PORT || 3001;

checkDB().then(() => {
  server.listen(PORT, () => {
    console.log(`\n🚀 Engineering WOS API running on http://localhost:${PORT}`);
    console.log(`📡 WebSocket ready`);
    console.log(`\n📋 Endpoints:`);
    console.log(`   POST /api/auth/login`);
    console.log(`   GET  /api/tickets`);
    console.log(`   POST /api/tickets`);
    console.log(`   PUT  /api/tickets/:id/status`);
    console.log(`   GET  /api/tickets/stats`);
    console.log(`   GET  /api/reports/export?format=csv`);
    console.log(`   GET  /api/webhook/whatsapp  ← Meta verification`);
    console.log(`   POST /api/webhook/whatsapp  ← Incoming messages`);
    console.log(`\n🌱 First time? Run: npm run db:migrate && npm run db:seed\n`);

    // Start scheduled jobs
    startSchedulers(io);
  });
});

module.exports = { app, io };
