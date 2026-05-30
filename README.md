# Engineering Work Order System — Backend API

Node.js + Express + PostgreSQL + Socket.IO + Meta WhatsApp Cloud API

---

## 🚀 Quick Start

### Option A — Docker (Direkomendasikan)

```bash
# 1. Copy environment file
cp .env.example .env
# Edit .env dengan kredensial Anda

# 2. Jalankan seluruh stack
docker compose up -d

# 3. Cek log
docker compose logs -f api
```

API akan berjalan di: `http://localhost:3001`

---

### Option B — Manual (Local Development)

**Requirements:** Node.js 18+, PostgreSQL 14+

```bash
# 1. Install dependencies
npm install

# 2. Setup environment
cp .env.example .env
# Edit .env

# 3. Buat database PostgreSQL
psql -U postgres -c "CREATE DATABASE wos_hotel;"

# 4. Jalankan migrasi (buat semua tabel)
npm run db:migrate

# 5. Seed data demo
npm run db:seed

# 6. Jalankan server
npm run dev       # development (auto-reload)
npm start         # production
```

---

## 🔑 Demo Login

| Username | Password     | Role        |
|----------|--------------|-------------|
| sari     | password123  | EMPLOYEE    |
| budi     | password123  | ENGINEERING |
| reza     | password123  | ENGINEERING |
| admin    | password123  | ADMIN       |

---

## 📡 API Endpoints

### AUTH
```
POST   /api/auth/login          Login → return JWT token
GET    /api/auth/me             Get current user (auth required)
PUT    /api/auth/profile        Update nama & WhatsApp
PUT    /api/auth/password       Ganti password
```

### TICKETS
```
GET    /api/tickets             List tiket (filter: status, priority, area, search)
GET    /api/tickets/stats       Dashboard statistics
GET    /api/tickets/:id         Detail tiket + logs + photos
POST   /api/tickets             Buat tiket baru
PUT    /api/tickets/:id/status  Update status tiket
PUT    /api/tickets/:id/rate    Submit rating (1-5)
POST   /api/tickets/:id/photos  Upload foto (multipart, max 5 file)
```

**Query params untuk GET /api/tickets:**
```
?status=OPEN
?priority=URGENT
?area=Room+301
?search=AC
?page=1&limit=20
```

**Body untuk POST /api/tickets:**
```json
{
  "title": "AC tidak dingin",
  "description": "Kamar 301 sangat panas",
  "area": "Room 301",
  "priority": "URGENT"
}
```

**Body untuk PUT /api/tickets/:id/status:**
```json
{
  "status": "ON PROCESS",
  "notes": "Sedang memeriksa kondensor"
}
```
Status yang valid:
- `ON PROCESS` — Engineering
- `WAITING MATERIAL` — Engineering
- `DONE` — Engineering
- `CLOSED` — Pelapor saja
- `REOPEN` — Pelapor saja

### USERS (Admin only)
```
GET    /api/users               List semua user
POST   /api/users               Buat user baru
PUT    /api/users/:id           Update user
DELETE /api/users/:id           Nonaktifkan user (soft delete)
```

### NOTIFICATIONS
```
GET    /api/notifications       List notifikasi user
PUT    /api/notifications/read-all    Tandai semua dibaca
PUT    /api/notifications/:id/read    Tandai satu dibaca
```

### WHATSAPP WEBHOOK
```
GET    /api/webhook/whatsapp    Verifikasi webhook Meta
POST   /api/webhook/whatsapp    Terima pesan masuk
```

### HEALTH
```
GET    /api/health              Cek status server
```

---

## 📱 Setup Meta WhatsApp Cloud API

### Langkah 1 — Buat Meta App

1. Buka [developers.facebook.com](https://developers.facebook.com)
2. Klik **My Apps → Create App**
3. Pilih type: **Business**
4. Nama app: `WOS Hotel` (bebas)
5. Tambahkan produk: **WhatsApp**

### Langkah 2 — Ambil Credentials

Di dashboard WhatsApp → **API Setup**:

```
Phone Number ID  → isi META_WA_PHONE_ID di .env
Access Token     → isi META_WA_TOKEN di .env (temporary token untuk test)
```

> **Untuk Production:** Buat Permanent Token via System User di Business Manager

### Langkah 3 — Daftarkan Nomor WhatsApp

1. Di panel WhatsApp Developer, tambahkan nomor WA Anda sebagai **test number**
2. Atau gunakan nomor yang sudah diverifikasi sebagai business number

### Langkah 4 — Setup Webhook (untuk terima pesan)

```
Callback URL    : https://your-domain.com/api/webhook/whatsapp
Verify Token    : isi META_WA_VERIFY_TOKEN di .env (bebas, misal: wos_secret_2026)
Subscribe fields: messages, message_status
```

> Untuk development lokal gunakan [ngrok](https://ngrok.com):
> ```bash
> ngrok http 3001
> # Gunakan URL ngrok sebagai Callback URL
> ```

### Langkah 5 — Test Kirim Pesan

```bash
curl -X POST \
  "https://graph.facebook.com/v19.0/YOUR_PHONE_ID/messages" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "messaging_product": "whatsapp",
    "to": "628123456789",
    "type": "text",
    "text": { "body": "Test WOS notifikasi ✅" }
  }'
```

### Kapan Notifikasi WA Dikirim

| Event | Penerima | Isi Pesan |
|-------|----------|-----------|
| Tiket baru dibuat | Semua Engineering | Detail tiket + prioritas |
| Tiket diterima engineering | Pelapor | Nama engineer yang menangani |
| Status → ON PROCESS | Pelapor | Update status |
| Status → WAITING MATERIAL | Pelapor | Info menunggu material |
| Status → DONE | Pelapor | Permintaan verifikasi & close |
| Tiket di-REOPEN | Engineer assigned | Info reopen dari pelapor |
| Tiket CLOSED | Pelapor | Konfirmasi + tampilkan rating |
| SLA Breached | Admin | Tiket melebihi batas waktu |

---

## 🔌 Real-time Socket.IO Events

Dari frontend, connect Socket dan listen event:

```javascript
import { connectSocket } from './services/api';

const socket = connectSocket(user.id, user.role);

socket.on('ticket:new',       (ticket) => { /* tiket baru masuk */ });
socket.on('ticket:updated',   (ticket) => { /* status/data berubah */ });
socket.on('notification:new', (notif)  => { /* notif baru untuk user ini */ });
socket.on('sla:breached',     (ticket) => { /* tiket lewat deadline SLA */ });
```

---

## 🗄️ Database Schema

```
users           → akun user semua role
tickets         → data tiket work order
ticket_photos   → foto before/progress/after (URL Cloudinary)
ticket_logs     → timeline riwayat status
notifications   → notifikasi in-app per user
wa_logs         → audit trail pengiriman WhatsApp
```

---

## 📁 Struktur Project

```
wos-backend/
├── src/
│   ├── server.js               ← Entry point + Socket.IO
│   ├── routes/
│   │   └── index.js            ← Semua route
│   ├── controllers/
│   │   ├── authController.js   ← Login, profile
│   │   ├── ticketController.js ← CRUD tiket + status workflow
│   │   ├── userController.js   ← User management (Admin)
│   │   └── notificationController.js
│   ├── middleware/
│   │   └── auth.js             ← JWT + role guard
│   ├── services/
│   │   ├── whatsapp.js         ← Meta WA Cloud API
│   │   └── upload.js           ← Cloudinary upload
│   └── utils/
│       ├── db.js               ← PostgreSQL pool
│       ├── migrate.js          ← Buat semua tabel
│       ├── seed.js             ← Data demo
│       └── api-client.js       ← Frontend SDK
├── uploads/                    ← Temp upload folder
├── docker-compose.yml
├── Dockerfile
├── .env.example
└── package.json
```

---

## ⚙️ Environment Variables Lengkap

```env
# Server
PORT=3001
NODE_ENV=development
FRONTEND_URL=http://localhost:3000

# Database
DB_HOST=localhost
DB_PORT=5432
DB_NAME=wos_hotel
DB_USER=postgres
DB_PASSWORD=your_password

# JWT
JWT_SECRET=minimum_32_character_secret_key
JWT_EXPIRES_IN=7d

# Meta WhatsApp Cloud API
META_WA_TOKEN=EAAxxxxxxxxx
META_WA_PHONE_ID=12345678901234
META_WA_VERIFY_TOKEN=wos_webhook_secret
META_WA_VERSION=v19.0

# Cloudinary
CLOUDINARY_CLOUD_NAME=your_cloud
CLOUDINARY_API_KEY=your_key
CLOUDINARY_API_SECRET=your_secret

# Hotel
HOTEL_NAME=Grand Paradise Hotel & Resort
HOTEL_PHONE=+62811234567
```

---

## 🔐 Keamanan Production

```bash
# Generate JWT secret yang kuat
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
```

Checklist sebelum go-live:
- [ ] Ganti semua password default
- [ ] Set `NODE_ENV=production`
- [ ] Gunakan HTTPS (SSL/TLS)
- [ ] Setup firewall — hanya expose port 443
- [ ] Backup otomatis PostgreSQL
- [ ] Monitor dengan PM2 atau systemd
- [ ] Rate limiting sudah aktif
- [ ] Token Meta WA diganti ke Permanent Token

---

## 🏨 Dibuat untuk

Hotel, Resort, Villa, Apartment, Gedung, Property Management

Engineering Work Order System v1.0  
Grand Paradise Hotel & Resort
