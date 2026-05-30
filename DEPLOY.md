# 🚀 Panduan Deploy Lengkap — Engineering WOS

---

## BAGIAN 1 — Push ke GitHub (Komputer Lokal)

### Langkah 1: Jalankan script otomatis

```bash
chmod +x git-setup.sh
./git-setup.sh
```

Script akan otomatis:
- Konfigurasi Git dengan akun Anda
- Membuat `.gitignore` (proteksi `.env`)
- Commit semua file
- Push ke GitHub

### Langkah 2: Setup GitHub Secrets

Buka repo GitHub → **Settings → Secrets and variables → Actions → New repository secret**

Tambahkan secret berikut satu per satu:

| Secret Name | Nilai | Cara Dapat |
|-------------|-------|------------|
| `SERVER_HOST` | `123.456.789.0` | IP VPS dari provider |
| `SERVER_USER` | `ubuntu` atau `root` | User SSH server |
| `SSH_PRIVATE_KEY` | isi file `~/.ssh/id_rsa` | Lihat cara di bawah |
| `SERVER_PORT` | `22` | Port SSH (default 22) |
| `DOCKERHUB_USERNAME` | username Docker Hub | hub.docker.com |
| `DOCKERHUB_TOKEN` | access token | Docker Hub → Account Settings → Security |
| `META_WA_TOKEN` | `EAAxxxxxx` | Meta Developer Console |
| `META_WA_PHONE_ID` | `12345678901` | Meta Developer → WhatsApp → API Setup |
| `CLOUDINARY_API_SECRET` | secret key | cloudinary.com → Dashboard |

**Cara dapat SSH Private Key:**
```bash
# Di komputer lokal Anda:
cat ~/.ssh/id_rsa

# Jika belum ada SSH key:
ssh-keygen -t rsa -b 4096 -C "deploy@wos"
cat ~/.ssh/id_rsa      # ini yang diisi ke GitHub Secret
cat ~/.ssh/id_rsa.pub  # ini yang ditaruh di server
```

**Tambahkan public key ke server:**
```bash
ssh-copy-id -i ~/.ssh/id_rsa.pub user@IP_SERVER
# atau manual:
cat ~/.ssh/id_rsa.pub | ssh user@IP_SERVER "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys"
```

---

## BAGIAN 2 — Setup VPS Server

### Rekomendasi VPS

| Provider | Spek Minimum | Harga/bln |
|----------|-------------|-----------|
| DigitalOcean | 1 vCPU, 2GB RAM | ~$12 |
| Vultr | 1 vCPU, 2GB RAM | ~$10 |
| Hetzner | 2 vCPU, 4GB RAM | ~$6 |
| Biznet Gio (ID) | 2 vCPU, 4GB RAM | ~Rp 150rb |
| IDCloudHost (ID) | 2 vCPU, 4GB RAM | ~Rp 100rb |

Pilih **Ubuntu 22.04 LTS**.

### Langkah 1: SSH ke server

```bash
ssh root@IP_SERVER_ANDA
```

### Langkah 2: Clone repo & jalankan setup

```bash
# Di server
git clone https://github.com/YOUR_USERNAME/engineering-wos.git /opt/wos
cd /opt/wos

# Edit domain di script
nano setup-server.sh
# Ubah: DOMAIN="your-domain.com"
# Ubah: GITHUB_REPO="YOUR_USERNAME/engineering-wos"

# Jalankan
chmod +x setup-server.sh
bash setup-server.sh
```

### Langkah 3: Isi credentials WhatsApp & Cloudinary

```bash
nano /opt/wos/.env
```

Isi bagian yang masih kosong:
```env
META_WA_TOKEN=EAAxxxxxxxx
META_WA_PHONE_ID=12345678901234
META_WA_VERIFY_TOKEN=wos_webhook_rahasia
CLOUDINARY_CLOUD_NAME=nama_cloud_anda
CLOUDINARY_API_KEY=123456789012345
CLOUDINARY_API_SECRET=secret_key_anda
HOTEL_NAME=Grand Paradise Hotel & Resort
```

```bash
# Restart setelah edit .env
cd /opt/wos
docker compose restart api

# Isi data demo
docker compose exec api node src/utils/seed.js
```

### Langkah 4: Verifikasi

```bash
# Cek semua container jalan
docker compose ps

# Cek log API
docker compose logs api --tail=50

# Test endpoint
curl https://your-domain.com/api/health
```

---

## BAGIAN 3 — Setup Domain & DNS

### Jika pakai domain sendiri

Di panel DNS domain Anda (Cloudflare, Niagahoster, dll):

```
Type  Name    Value           TTL
A     @       IP_VPS_ANDA     Auto
A     www     IP_VPS_ANDA     Auto
A     api     IP_VPS_ANDA     Auto
```

Tunggu propagasi DNS 5-30 menit.

### Jika belum punya domain (untuk testing)

Gunakan [nip.io](https://nip.io) — gratis, otomatis:
```
http://123.456.789.0.nip.io
```
Ganti `123.456.789.0` dengan IP VPS Anda.

---

## BAGIAN 4 — Auto Deploy (CI/CD)

Setelah setup di atas selesai, setiap `git push` ke branch `main` akan otomatis:

```
1. GitHub Actions: Test (build + health check)
        ↓
2. GitHub Actions: Build Docker image
        ↓
3. GitHub Actions: SSH ke server → docker pull → restart
        ↓
4. Server: Running versi terbaru
```

**Cara push update:**
```bash
# Di komputer lokal, edit code, lalu:
git add .
git commit -m "fix: perbaiki tampilan dashboard"
git push

# Lihat progress deploy di:
# GitHub → repo → Actions tab
```

---

## BAGIAN 5 — Setup WhatsApp Webhook

Setelah domain aktif dan HTTPS jalan:

1. Buka [developers.facebook.com](https://developers.facebook.com)
2. Masuk ke app → WhatsApp → Configuration
3. Isi **Webhook**:
   ```
   Callback URL  : https://your-domain.com/api/webhook/whatsapp
   Verify Token  : (isi META_WA_VERIFY_TOKEN dari .env Anda)
   ```
4. Klik **Verify and Save**
5. Subscribe ke field: `messages`

**Test kirim notifikasi manual:**
```bash
curl -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"password123"}'
# Ambil token dari response

curl -X POST http://localhost:3001/api/tickets \
  -H "Authorization: Bearer TOKEN_ANDA" \
  -H "Content-Type: application/json" \
  -d '{"title":"Test WA notif","area":"Lobby","priority":"HIGH"}'
# Cek apakah WA masuk ke nomor engineering
```

---

## BAGIAN 6 — Monitoring & Maintenance

```bash
# Lihat status semua container
docker compose ps

# Lihat log realtime
docker compose logs -f api

# Restart API saja (tanpa database)
docker compose restart api

# Update ke versi terbaru manual
cd /opt/wos
git pull origin main
docker compose up -d --build api

# Backup database
docker compose exec postgres pg_dump -U postgres wos_hotel > backup_$(date +%Y%m%d).sql

# Restore database
cat backup_20260101.sql | docker compose exec -T postgres psql -U postgres wos_hotel

# Cek disk & memory
df -h
free -h
docker stats --no-stream
```

---

## Struktur Branch yang Direkomendasikan

```
main        ← production (auto deploy ke server)
develop     ← staging / testing
feature/*   ← fitur baru (merge ke develop dulu)
fix/*       ← bugfix
```

```bash
# Workflow fitur baru:
git checkout -b feature/export-pdf
# ... coding ...
git add . && git commit -m "feat: add PDF export"
git push origin feature/export-pdf
# Buat Pull Request di GitHub: feature/export-pdf → main
# Review → Merge → Auto deploy
```

---

## Troubleshooting

**API tidak bisa start:**
```bash
docker compose logs api | tail -30
# Biasanya: DB belum siap atau .env ada yang kosong
```

**WhatsApp tidak kirim notifikasi:**
```bash
# Cek WA logs di database
docker compose exec postgres psql -U postgres wos_hotel \
  -c "SELECT * FROM wa_logs ORDER BY created_at DESC LIMIT 10;"
```

**Database error:**
```bash
docker compose exec postgres psql -U postgres wos_hotel
\dt          # list tables
\q           # keluar
```

**Reset database (HATI-HATI — hapus semua data):**
```bash
docker compose down -v   # hapus volume
docker compose up -d
docker compose exec api node src/utils/migrate.js
docker compose exec api node src/utils/seed.js
```
