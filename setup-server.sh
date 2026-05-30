#!/bin/bash
# ============================================================
# setup-server.sh
# Script setup otomatis untuk VPS Ubuntu 22.04
# Jalankan SEKALI di server baru:
#   chmod +x setup-server.sh && sudo bash setup-server.sh
# ============================================================

set -e  # Stop jika ada error

echo ""
echo "╔══════════════════════════════════════════╗"
echo "║   WOS Backend — Server Setup Script      ║"
echo "║   Ubuntu 22.04 LTS                       ║"
echo "╚══════════════════════════════════════════╝"
echo ""

# ─── Variabel — EDIT SEBELUM JALANKAN ───
DOMAIN="your-domain.com"           # ← Ganti domain Anda
GITHUB_REPO="YOUR_USERNAME/engineering-wos"  # ← Ganti username GitHub
APP_DIR="/opt/wos"
DB_PASSWORD=$(openssl rand -base64 24)
JWT_SECRET=$(openssl rand -base64 64 | tr -d '\n')

# ─── 1. Update sistem ───
echo "📦 [1/8] Updating system..."
apt-get update -qq && apt-get upgrade -y -qq

# ─── 2. Install Docker ───
echo "🐳 [2/8] Installing Docker..."
if ! command -v docker &> /dev/null; then
  curl -fsSL https://get.docker.com | sh
  usermod -aG docker $SUDO_USER
  systemctl enable docker
fi

# ─── 3. Install Docker Compose ───
if ! command -v docker compose &> /dev/null; then
  apt-get install -y docker-compose-plugin
fi

echo "   Docker: $(docker --version)"
echo "   Compose: $(docker compose version)"

# ─── 4. Install Nginx + Certbot ───
echo "🔒 [3/8] Installing Nginx + Certbot..."
apt-get install -y nginx certbot python3-certbot-nginx

# ─── 5. Firewall ───
echo "🛡️  [4/8] Configuring firewall..."
ufw allow 22/tcp    # SSH
ufw allow 80/tcp    # HTTP
ufw allow 443/tcp   # HTTPS
ufw --force enable
echo "   UFW status: $(ufw status | grep Status)"

# ─── 6. Clone repo & setup ───
echo "📁 [5/8] Setting up application directory..."
mkdir -p $APP_DIR $APP_DIR/nginx/ssl $APP_DIR/logs
cd $APP_DIR

if [ -d ".git" ]; then
  git pull origin main
else
  git clone https://github.com/$GITHUB_REPO.git .
fi

# ─── 7. Buat .env production ───
echo "⚙️  [6/8] Creating .env from template..."
if [ ! -f .env ]; then
  cp .env.example .env

  # Auto-fill generated secrets
  sed -i "s|your_password|$DB_PASSWORD|g"                   .env
  sed -i "s|your_super_secret_jwt_key_minimum_32_chars|$JWT_SECRET|g" .env
  sed -i "s|your-domain.com|$DOMAIN|g"                      nginx/nginx.conf

  echo ""
  echo "┌─────────────────────────────────────────┐"
  echo "│  SIMPAN CREDENTIALS INI DI TEMPAT AMAN! │"
  echo "├─────────────────────────────────────────┤"
  echo "│  DB_PASSWORD : $DB_PASSWORD"
  echo "│  JWT_SECRET  : (see /opt/wos/.env)"
  echo "└─────────────────────────────────────────┘"
  echo ""
  echo "⚠️  Edit /opt/wos/.env untuk isi:"
  echo "    META_WA_TOKEN, META_WA_PHONE_ID,"
  echo "    CLOUDINARY_*, HOTEL_NAME"
  echo ""
fi

# ─── 8. SSL Certificate ───
echo "🔒 [7/8] Getting SSL certificate..."
if [ ! -f /etc/letsencrypt/live/$DOMAIN/fullchain.pem ]; then
  certbot certonly --standalone \
    -d $DOMAIN \
    --non-interactive \
    --agree-tos \
    --email admin@$DOMAIN \
    --pre-hook "systemctl stop nginx" \
    --post-hook "systemctl start nginx" || echo "⚠️  SSL failed — bisa setup manual nanti"

  # Copy cert untuk nginx container
  if [ -f /etc/letsencrypt/live/$DOMAIN/fullchain.pem ]; then
    cp /etc/letsencrypt/live/$DOMAIN/fullchain.pem $APP_DIR/nginx/ssl/
    cp /etc/letsencrypt/live/$DOMAIN/privkey.pem   $APP_DIR/nginx/ssl/
  fi
fi

# Auto-renew SSL
echo "0 0 * * * certbot renew --quiet" | crontab -

# ─── 9. Start containers ───
echo "🚀 [8/8] Starting Docker containers..."
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d

echo ""
echo "⏳ Waiting for services to start (30s)..."
sleep 30

# Health check
HTTP_STATUS=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3001/api/health || echo "000")
if [ "$HTTP_STATUS" = "200" ]; then
  echo "✅ API is healthy!"
else
  echo "⚠️  API health check returned: $HTTP_STATUS"
  echo "   Check logs: docker compose logs api"
fi

echo ""
echo "╔══════════════════════════════════════════╗"
echo "║         ✅ SETUP SELESAI!                ║"
echo "╠══════════════════════════════════════════╣"
echo "║  API URL    : https://$DOMAIN/api        ║"
echo "║  Health     : https://$DOMAIN/api/health ║"
echo "║  DB Admin   : docker compose exec        ║"
echo "║               postgres psql -U postgres  ║"
echo "╠══════════════════════════════════════════╣"
echo "║  NEXT STEPS:                             ║"
echo "║  1. Edit /opt/wos/.env (isi WA & Cloud)  ║"
echo "║  2. docker compose restart api           ║"
echo "║  3. docker compose exec api              ║"
echo "║     node src/utils/seed.js               ║"
echo "╚══════════════════════════════════════════╝"
echo ""
