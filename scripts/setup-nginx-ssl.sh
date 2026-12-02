#!/usr/bin/env bash
#
# Eureka.AI — Setup HTTPS pada VPS IPv4 NAT Bersama (Ubuntu 24.04 · JKT-CYBER)
#
# Karena server memakai IPv4 NAT Bersama (31.58.103.5:21172-21180 -> 10.20.12.10),
# port 80 dan 443 TIDAK dialokasikan langsung ke VPS (sehingga Let's Encrypt HTTP-01
# biasa tidak bisa dipakai langsung di port 80).
#
# Ada 2 cara resmi & aman untuk melayani HTTPS publik (mis. https://eureka-api.kapibara.ai.id)
# ke backend Hono di 127.0.0.1:21172 / 10.20.12.10:21172:
#
#   Mode A (Direkomendasikan — Cloudflare Tunnel / cloudflared):
#     Zero inbound port perlu dibuka ke publik, SSL penuh otomatis, SSE streaming lancar.
#     Jalankan: CF_TUNNEL_TOKEN="<token_dari_cloudflare_zero_trust>" bash scripts/setup-nginx-ssl.sh
#
#   Mode B (Nginx Reverse Proxy pada port NAT 21173 + Cloudflare Origin Rules):
#     Nginx listen di 0.0.0.0:21173 -> upstream 127.0.0.1:21172.
#     Di Cloudflare Dashboard:
#       1. DNS A record `eureka-api` -> `31.58.103.5` (Proxied / Orange Cloud ON)
#       2. Rules -> Origin Rules -> If Hostname equals `eureka-api.kapibara.ai.id` -> Rewrite Port to `21173`
#     Jalankan: bash scripts/setup-nginx-ssl.sh
#
set -euo pipefail

DOMAIN="${DOMAIN:-eureka-api.kapibara.ai.id}"
UPSTREAM="${UPSTREAM:-127.0.0.1:21172}"
NAT_PROXY_PORT="${NAT_PROXY_PORT:-21173}"
CF_TUNNEL_TOKEN="${CF_TUNNEL_TOKEN:-}"

export DEBIAN_FRONTEND=noninteractive
apt-get update -y

if [ -n "$CF_TUNNEL_TOKEN" ]; then
  echo "==> [Mode A] Memasang Cloudflare Tunnel (cloudflared) untuk Ubuntu 24.04"
  if ! command -v cloudflared >/dev/null 2>&1; then
    mkdir -p --mode=0755 /usr/share/keyrings
    curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null
    echo "deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main" \
      > /etc/apt/sources.list.d/cloudflared.list
    apt-get update -y
    apt-get install -y cloudflared
  fi
  cloudflared service uninstall >/dev/null 2>&1 || true
  cloudflared service install "$CF_TUNNEL_TOKEN"
  systemctl enable --now cloudflared
  echo "✅ Cloudflare Tunnel aktif!"
  echo "   Pastikan Public Hostname di Cloudflare Zero Trust mengarah:"
  echo "   https://${DOMAIN} -> http://${UPSTREAM}"
  exit 0
fi

echo "==> [Mode B] Memasang Nginx reverse proxy pada port NAT ${NAT_PROXY_PORT} -> http://${UPSTREAM}"
apt-get install -y nginx

cat > /etc/nginx/sites-available/eureka-api <<EOF
# Eureka.AI NAT Reverse Proxy (31.58.103.5:${NAT_PROXY_PORT} -> 10.20.12.10:${NAT_PROXY_PORT} -> ${UPSTREAM})
server {
    listen 0.0.0.0:${NAT_PROXY_PORT};
    listen [::]:${NAT_PROXY_PORT};
    server_name ${DOMAIN} _;

    client_max_body_size 30m;

    # Percayai IP asli dari Cloudflare bila lewat Cloudflare Proxy
    real_ip_header CF-Connecting-IP;

    location / {
        proxy_pass http://${UPSTREAM};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$http_x_forwarded_proto;
        proxy_set_header CF-Connecting-IP \$http_cf_connecting_ip;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";

        # Wajib untuk SSE streaming chat & progress catatan
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
EOF

ln -sf /etc/nginx/sites-available/eureka-api /etc/nginx/sites-enabled/eureka-api
rm -f /etc/nginx/sites-enabled/default

nginx -t
systemctl enable nginx
systemctl reload nginx

if command -v ufw >/dev/null 2>&1; then
  ufw allow "${NAT_PROXY_PORT}/tcp" >/dev/null 2>&1 || true
fi

echo ""
echo "✅ Nginx NAT Proxy berjalan di port ${NAT_PROXY_PORT}!"
echo "   Lokal   : curl http://127.0.0.1:${NAT_PROXY_PORT}/api/health"
echo "   Private : curl http://10.20.12.10:${NAT_PROXY_PORT}/api/health"
echo "   Publik  : curl http://31.58.103.5:${NAT_PROXY_PORT}/api/health"
echo ""
echo "📌 Langkah akhir di Cloudflare untuk HTTPS penuh (${DOMAIN}):"
echo "   1. DNS A record: ${DOMAIN} -> 31.58.103.5 (Proxied / Orange Cloud ON)"
echo "   2. Rules -> Origin Rules -> Hostname equals ${DOMAIN} -> Destination Port: Rewrite to ${NAT_PROXY_PORT}"
echo "   3. SSL/TLS mode: Flexible (atau Full jika memasang Cloudflare Origin Certificate di port ${NAT_PROXY_PORT})"
