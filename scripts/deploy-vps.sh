#!/usr/bin/env bash
#
# Eureka.AI — Deploy backend API ke Ubuntu 24.04 LTS (JKT-CYBER · IPv4 NAT Bersama)
#
# Spesifikasi Server Produksi Baru:
#   - OS                : Ubuntu 24.04 LTS
#   - Zone              : JKT-CYBER · Jakarta Cyber
#   - Jaringan          : IPv4 NAT Bersama
#   - Private IP server : 10.20.12.10
#   - SSH               : ssh -p 21171 root@31.58.103.5  (menuju port 22 server)
#   - Port publik NAT   : 31.58.103.5:21172-21180 (1:1 ke port internal server)
#   - Port API utama    : 21172 (bind 0.0.0.0:21172 / 10.20.12.10:21172)
#
# Cara pakai:
#   1. SSH ke VPS:  ssh -p 21171 root@31.58.103.5
#   2. Jalankan:    bash deploy-vps.sh
#   3. Isi env:     nano /opt/eureka-ai/.env.local  (atau jalankan python scripts/vps-env-sync.py dari laptop)
#   4. Restart:     pm2 restart eureka-api
#   5. Cek lokal:   curl http://127.0.0.1:21172/api/health
#      Cek private: curl http://10.20.12.10:21172/api/health
#      Cek publik : curl http://31.58.103.5:21172/api/health
#
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/riftyxso-afk/eureka-ai.git}"
APP_DIR="${APP_DIR:-/opt/eureka-ai}"
BRANCH="${BRANCH:-master}"
PORT="${PORT:-21172}"
BIND_HOST="${EUREKA_BIND_HOST:-0.0.0.0}"
PRIVATE_IP="${PRIVATE_IP:-10.20.12.10}"
PUBLIC_NAT_IP="${PUBLIC_NAT_IP:-31.58.103.5}"

echo "==> [1/7] Update sistem Ubuntu 24.04 LTS & install dependensi dasar"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl git build-essential ca-certificates gnupg ufw python3 python3-reportlab

echo "==> [2/7] Install Node.js 22 (LTS)"
if ! command -v node >/dev/null 2>&1 || [[ "$(node -v)" != v22* ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
echo "    Node: $(node -v) | npm: $(npm -v)"

echo "==> [3/7] Clone / update repositori Eureka.AI"
if [ -d "$APP_DIR/.git" ]; then
  cd "$APP_DIR"
  git fetch origin
  git checkout "$BRANCH"
  git pull origin "$BRANCH"
else
  mkdir -p "$APP_DIR"
  git clone --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
fi

echo "==> [4/7] Install dependensi aplikasi & backend Hono"
cd "$APP_DIR"
npm install --omit=dev --no-audit --no-fund
cd "$APP_DIR/backend"
npm install --no-audit --no-fund

echo "==> [5/7] Konfigurasi firewall UFW aman untuk NAT (SSH 22/21171 + Layanan 21172-21180)"
# PENTING: Gateway NAT meneruskan 31.58.103.5:21171 -> port 22 internal server!
# Selalu izinkan port 22 DAN 21171 sebelum menyalakan UFW agar SSH tidak terkunci.
ufw allow 22/tcp >/dev/null 2>&1 || true
ufw allow 21171/tcp >/dev/null 2>&1 || true
ufw allow 21172:21180/tcp >/dev/null 2>&1 || true

echo "==> [6/7] Install & konfigurasi pm2"
if ! command -v pm2 >/dev/null 2>&1; then
  npm install -g pm2
fi

cat > "$APP_DIR/backend/ecosystem.config.cjs" <<EOF
/** pm2 config — Eureka.AI backend API (Ubuntu 24.04 · JKT-CYBER NAT) */
module.exports = {
  apps: [
    {
      name: "eureka-api",
      cwd: "${APP_DIR}/backend",
      script: "node_modules/.bin/tsx",
      args: "src/server.ts",
      instances: 1,
      autorestart: true,
      max_memory_restart: "650M",
      env: {
        NODE_ENV: "production",
        NODE_OPTIONS: "--max-old-space-size=512",
        PORT: "${PORT}",
        EUREKA_BIND_HOST: "${BIND_HOST}",
      },
    },
  ],
};
EOF

echo "==> [7/7] Mulai service eureka-api pada port ${PORT}"
cd "$APP_DIR/backend"
if [ ! -f "$APP_DIR/.env.local" ]; then
  echo "    ⚠️  $APP_DIR/.env.local belum ada."
  echo "    Salin dari laptop: scp -P 21171 .env.local root@${PUBLIC_NAT_IP}:${APP_DIR}/.env.local"
  echo "    Atau jalankan:     VPS_PW=... python scripts/vps-env-sync.py"
fi
pm2 startOrRestart ecosystem.config.cjs --update-env
pm2 save
pm2 startup systemd -u root --hp /root 2>/dev/null || true

echo ""
echo "✅ DEPLOY SELESAI!"
echo "   OS / Zone    : Ubuntu 24.04 LTS · JKT-CYBER (IPv4 NAT Bersama)"
echo "   Private Bind : http://${PRIVATE_IP}:${PORT}/api/health"
echo "   Public NAT   : http://${PUBLIC_NAT_IP}:${PORT}/api/health"
echo "   Port Alokasi : ${PUBLIC_NAT_IP}:21172-21180 (SSH: 21171 -> 22)"
echo ""
echo "📌 HTTPS untuk Frontend Vercel & Webhook (tanpa port 80/443 pada NAT):"
echo "   Jalankan scripts/setup-nginx-ssl.sh untuk memasang Cloudflare Tunnel"
echo "   (https://eureka-api.kapibara.ai.id -> http://127.0.0.1:${PORT}) atau"
echo "   gunakan Cloudflare Origin Rule (443 -> ${PUBLIC_NAT_IP}:${PORT})."
