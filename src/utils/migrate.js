// src/utils/migrate.js
// Run: node src/utils/migrate.js
require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

const migrations = `
-- ============================================================
-- EXTENSIONS
-- ============================================================
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================
-- USERS
-- ============================================================
CREATE TABLE IF NOT EXISTS users (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name        VARCHAR(100) NOT NULL,
  username    VARCHAR(50) UNIQUE NOT NULL,
  password    VARCHAR(255) NOT NULL,
  role        VARCHAR(20) NOT NULL CHECK (role IN ('EMPLOYEE','ENGINEERING','ADMIN')),
  department  VARCHAR(100),
  whatsapp    VARCHAR(20),
  avatar_url  TEXT,
  is_active   BOOLEAN DEFAULT TRUE,
  last_login  TIMESTAMP,
  created_at  TIMESTAMP DEFAULT NOW(),
  updated_at  TIMESTAMP DEFAULT NOW()
);

-- ============================================================
-- TICKETS
-- ============================================================
CREATE TABLE IF NOT EXISTS tickets (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  ticket_number   VARCHAR(20) UNIQUE NOT NULL,
  title           VARCHAR(255) NOT NULL,
  description     TEXT,
  area            VARCHAR(100) NOT NULL,
  priority        VARCHAR(10) NOT NULL CHECK (priority IN ('LOW','MEDIUM','HIGH','URGENT')),
  status          VARCHAR(20) NOT NULL DEFAULT 'OPEN'
                  CHECK (status IN ('OPEN','ON PROCESS','WAITING MATERIAL','DONE','CLOSED','REOPEN')),
  created_by      UUID NOT NULL REFERENCES users(id),
  assigned_to     UUID REFERENCES users(id),
  response_time   INTEGER,             -- menit sejak buat sampai pertama diambil
  completion_time INTEGER,             -- menit sejak buat sampai DONE
  sla_deadline    TIMESTAMP,           -- deadline berdasarkan prioritas
  sla_breached    BOOLEAN DEFAULT FALSE,
  rating          SMALLINT CHECK (rating BETWEEN 1 AND 5),
  feedback        TEXT,
  closed_at       TIMESTAMP,
  created_at      TIMESTAMP DEFAULT NOW(),
  updated_at      TIMESTAMP DEFAULT NOW()
);

-- ============================================================
-- TICKET PHOTOS
-- ============================================================
CREATE TABLE IF NOT EXISTS ticket_photos (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  ticket_id   UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  photo_url   TEXT NOT NULL,
  public_id   TEXT,                -- cloudinary public_id for deletion
  type        VARCHAR(20) NOT NULL CHECK (type IN ('BEFORE','PROGRESS','AFTER')),
  caption     VARCHAR(255),
  uploaded_by UUID NOT NULL REFERENCES users(id),
  created_at  TIMESTAMP DEFAULT NOW()
);

-- ============================================================
-- TICKET LOGS (Timeline)
-- ============================================================
CREATE TABLE IF NOT EXISTS ticket_logs (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  ticket_id   UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  status      VARCHAR(20) NOT NULL,
  notes       TEXT,
  updated_by  UUID NOT NULL REFERENCES users(id),
  created_at  TIMESTAMP DEFAULT NOW()
);

-- ============================================================
-- NOTIFICATIONS (in-app)
-- ============================================================
CREATE TABLE IF NOT EXISTS notifications (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ticket_id   UUID REFERENCES tickets(id) ON DELETE CASCADE,
  title       VARCHAR(255) NOT NULL,
  message     TEXT NOT NULL,
  type        VARCHAR(30) DEFAULT 'INFO',
  is_read     BOOLEAN DEFAULT FALSE,
  created_at  TIMESTAMP DEFAULT NOW()
);

-- ============================================================
-- WHATSAPP LOG (audit trail pengiriman WA)
-- ============================================================
CREATE TABLE IF NOT EXISTS wa_logs (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  ticket_id     UUID REFERENCES tickets(id),
  recipient     VARCHAR(20) NOT NULL,
  template_name VARCHAR(100),
  message_id    VARCHAR(100),         -- Meta message ID
  status        VARCHAR(20) DEFAULT 'SENT',
  error_msg     TEXT,
  created_at    TIMESTAMP DEFAULT NOW()
);

-- ============================================================
-- INDEXES
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_tickets_status       ON tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_priority     ON tickets(priority);
CREATE INDEX IF NOT EXISTS idx_tickets_created_by   ON tickets(created_by);
CREATE INDEX IF NOT EXISTS idx_tickets_assigned_to  ON tickets(assigned_to);
CREATE INDEX IF NOT EXISTS idx_tickets_created_at   ON tickets(created_at);
CREATE INDEX IF NOT EXISTS idx_ticket_logs_ticket   ON ticket_logs(ticket_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user   ON notifications(user_id, is_read);

-- ============================================================
-- AUTO UPDATE updated_at
-- ============================================================
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ language 'plpgsql';

DROP TRIGGER IF EXISTS update_users_updated_at   ON users;
DROP TRIGGER IF EXISTS update_tickets_updated_at ON tickets;
CREATE TRIGGER update_users_updated_at   BEFORE UPDATE ON users   FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER update_tickets_updated_at BEFORE UPDATE ON tickets FOR EACH ROW EXECUTE FUNCTION update_updated_at();
`;

async function migrate() {
  const client = await pool.connect();
  try {
    console.log('🔄 Running migrations...');
    await client.query(migrations);
    console.log('✅ Migrations completed successfully');
  } catch (err) {
    console.error('❌ Migration failed:', err.message);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

migrate();
