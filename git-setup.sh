#!/bin/bash
# ============================================================
# git-setup.sh
# Script setup Git & push ke GitHub — jalankan SEKALI
# di komputer lokal Anda
#
# Usage:
#   chmod +x git-setup.sh
#   ./git-setup.sh
# ============================================================

echo ""
echo "╔══════════════════════════════════════════╗"
echo "║   WOS — Git & GitHub Setup Script       ║"
echo "╚══════════════════════════════════════════╝"
echo ""

# ─── Input dari user ───
read -p "👤 GitHub username Anda: " GITHUB_USER
read -p "📧 Email GitHub Anda   : " GITHUB_EMAIL
read -p "📦 Nama repository     : [engineering-wos] " REPO_NAME
REPO_NAME=${REPO_NAME:-engineering-wos}

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  Repo yang akan dibuat:"
echo "  https://github.com/$GITHUB_USER/$REPO_NAME"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
read -p "Lanjutkan? (y/n): " CONFIRM
if [ "$CONFIRM" != "y" ]; then
  echo "Dibatalkan."
  exit 0
fi

# ─── 1. Git config ───
echo ""
echo "⚙️  [1/5] Configuring Git..."
git config --global user.name  "$GITHUB_USER"
git config --global user.email "$GITHUB_EMAIL"
git config --global init.defaultBranch main
echo "   ✅ Git configured"

# ─── 2. Init repo ───
echo ""
echo "📁 [2/5] Initializing local repository..."
if [ ! -d ".git" ]; then
  git init
  echo "   ✅ Git initialized"
else
  echo "   ✅ Git already initialized"
fi

# ─── 3. Cek .env tidak ter-commit ───
echo ""
echo "🔒 [3/5] Security check..."
if [ -f ".env" ]; then
  if ! grep -q "^\.env$" .gitignore 2>/dev/null; then
    echo "   ⚠️  .gitignore belum ada — membuat sekarang..."
    cat > .gitignore << 'EOF'
.env
.env.local
.env.production
node_modules/
uploads/*
!uploads/.gitkeep
logs/
*.log
.DS_Store
Thumbs.db
.vscode/
.idea/
EOF
  fi
  echo "   ✅ .env dilindungi oleh .gitignore"
fi

# ─── 4. First commit ───
echo ""
echo "📝 [4/5] Creating initial commit..."
git add .
git status --short

# Pastikan .env tidak ter-stage
if git diff --cached --name-only | grep -q "^\.env$"; then
  echo "   ❌ BAHAYA: .env akan ter-commit! Membatalkan..."
  git reset HEAD .env
  echo "   ✅ .env di-unstage"
fi

git commit -m "feat: initial commit — Engineering Work Order System

- Node.js + Express REST API
- PostgreSQL database
- Socket.IO real-time
- Meta WhatsApp Cloud API integration
- JWT authentication
- Role-based access (Employee/Engineering/Admin)
- SLA monitoring + scheduler
- Cloudinary photo upload
- Docker + Nginx setup
- GitHub Actions CI/CD"

echo "   ✅ Initial commit created"

# ─── 5. Push ke GitHub ───
echo ""
echo "🚀 [5/5] Pushing to GitHub..."
echo ""
echo "  ┌─────────────────────────────────────────────┐"
echo "  │  BUKA GITHUB DAN BUAT REPO BARU:            │"
echo "  │                                             │"
echo "  │  1. Buka: https://github.com/new            │"
echo "  │  2. Repository name: $REPO_NAME"
echo "  │  3. Visibility: Private ✅                  │"
echo "  │  4. JANGAN centang Initialize README        │"
echo "  │  5. Klik Create Repository                  │"
echo "  └─────────────────────────────────────────────┘"
echo ""
read -p "  Sudah buat repo? Tekan ENTER untuk lanjut..."

# Set remote
if git remote get-url origin &> /dev/null; then
  git remote set-url origin "https://github.com/$GITHUB_USER/$REPO_NAME.git"
else
  git remote add origin "https://github.com/$GITHUB_USER/$REPO_NAME.git"
fi

git push -u origin main

echo ""
echo "╔══════════════════════════════════════════╗"
echo "║         ✅ BERHASIL DI-PUSH!             ║"
echo "╠══════════════════════════════════════════╣"
echo "║  Repository:                             ║"
echo "║  https://github.com/$GITHUB_USER/$REPO_NAME"
echo "╠══════════════════════════════════════════╣"
echo "║  NEXT — Setup GitHub Secrets:            ║"
echo "║  Repo → Settings → Secrets & Variables  ║"
echo "║  → Actions → New repository secret      ║"
echo "║                                          ║"
echo "║  Tambahkan secrets ini:                  ║"
echo "║  • SERVER_HOST      (IP VPS Anda)        ║"
echo "║  • SERVER_USER      (ubuntu/root)        ║"
echo "║  • SSH_PRIVATE_KEY  (isi ~/.ssh/id_rsa)  ║"
echo "║  • DOCKERHUB_USERNAME                    ║"
echo "║  • DOCKERHUB_TOKEN                       ║"
echo "║  • META_WA_TOKEN                         ║"
echo "║  • META_WA_PHONE_ID                      ║"
echo "║  • CLOUDINARY_API_SECRET                 ║"
echo "╚══════════════════════════════════════════╝"
echo ""
echo "💡 Perintah Git selanjutnya:"
echo "   git add . && git commit -m 'pesan' && git push"
echo ""
