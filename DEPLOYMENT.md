# Deployment Produksi — Eureka.AI (JKT-CYBER · Ubuntu 24.04 NAT)

Panduan go-live & migrasi backend Eureka.AI:

- **Frontend**: Next.js di **Vercel** (`https://www.eureka-ai.web.id`).
- **Backend API**: Hono (`backend/src/server.ts`) di **Ubuntu 24.04 LTS · JKT-CYBER (Jakarta Cyber)** dengan jaringan **IPv4 NAT Bersama**.

---

## 1. Spesifikasi Server Backend Baru (NAT VPS)

| Parameter | Nilai |
|---|---|
| **Sistem Operasi** | Ubuntu 24.04 LTS |
| **Zone Server** | `JKT-CYBER` · Jakarta Cyber |
| **Jaringan** | IPv4 NAT Bersama |
| **Alamat Private Server** | `10.20.12.10` (internal NIC, tidak diakses langsung dari internet) |
| **Akses SSH** | `ssh -p 21171 root@31.58.103.5` (port publik `21171` → port `22` server) |
| **Alokasi Port Publik** | `31.58.103.5:21171-21180` (`21172-21180` 1:1 ke port server yang sama) |
| **Port Utama Hono API** | `21172` (`EUREKA_BIND_HOST=0.0.0.0`, listen pada `10.20.12.10:21172` & `127.0.0.1:21172`) |
| **Port Proxy / Cadangan** | `21173` (Nginx reverse proxy opsional), `21174-21180` (layanan tambahan) |

> **Penting (HTTPS pada IPv4 NAT Bersama):**
> Karena port `80` dan `443` tidak dialokasikan langsung pada IPv4 NAT bersama, frontend HTTPS di Vercel (`https://www.eureka-ai.web.id`) serta OAuth callback (`Google`, `Canva`, `Notion`) & webhook pembayaran (`Mayar`, `Pakasir`) **wajib** terhubung melalui domain HTTPS (mis. `https://eureka-api.kapibara.ai.id`) menggunakan **Cloudflare Tunnel (`cloudflared`)** ke `http://127.0.0.1:21172` atau **Cloudflare Origin Rules** (`443` → `31.58.103.5:21172` / `21173`).

---

## 2. Langkah Migrasi Cepat ke VPS Baru

### 2.1 Daftarkan SSH Key Deploy (Opsional — Tanpa Password Berulang)
Dari laptop lokal, salin public key `~/.ssh/eureka_vps_deploy.pub` ke server baru:

```bash
ssh -p 21171 root@31.58.103.5 "mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys" < ~/.ssh/eureka_vps_deploy.pub
```

### 2.2 Provisioning Server & Menjalankan `eureka-api` (Port `21172`)
SSH ke server baru lalu jalankan `scripts/deploy-vps.sh`:

```bash
ssh -p 21171 root@31.58.103.5
curl -fsSL https://raw.githubusercontent.com/riftyxso-afk/eureka-ai/master/scripts/deploy-vps.sh -o deploy-vps.sh
bash deploy-vps.sh
```

Atau jalankan langsung dari laptop lokal menggunakan helper Python yang sudah diarahkan ke `31.58.103.5:21171`:

```powershell
# Sinkronisasi semua variabel backend dari .env.local lokal -> /opt/eureka-ai/.env.local (otomatis set PORT=21172 & EUREKA_BIND_HOST=0.0.0.0)
python scripts/vps-env-sync.py

# Restart & verifikasi health di dalam VPS
python scripts/vps-run.py "pm2 restart eureka-api --update-env && curl -s http://127.0.0.1:21172/api/health && curl -s http://10.20.12.10:21172/api/health"
```

Verifikasi dari internet (port publik NAT `21172`):

```bash
curl -s http://31.58.103.5:21172/api/health
```

### 2.3 Menghubungkan Domain HTTPS (`eureka-api.kapibara.ai.id`)
Pilih salah satu metode di `scripts/setup-nginx-ssl.sh`:

1. **Metode A — Cloudflare Tunnel (Paling bersih untuk NAT VPS):**
   - Buat tunnel di Cloudflare Zero Trust → arahkan `https://eureka-api.kapibara.ai.id` ke `http://127.0.0.1:21172`.
   - Di VPS jalankan:
     ```bash
     CF_TUNNEL_TOKEN="<token_tunnel>" bash /opt/eureka-ai/scripts/setup-nginx-ssl.sh
     ```
2. **Metode B — Cloudflare DNS Proxied + Origin Rule ke Port `21172` / `21173`:**
   - Arahkan DNS `A` record `eureka-api` → `31.58.103.5` (**Proxied / Orange Cloud ON**).
   - Buat **Origin Rule** di Cloudflare: jika Hostname `eureka-api.kapibara.ai.id`, rewrite Destination Port ke `21172` (langsung ke Hono) atau `21173` (melalui Nginx setelah menjalankan `bash /opt/eureka-ai/scripts/setup-nginx-ssl.sh`).
   - Set `TRUST_CLOUDFLARE_HEADERS=true` di `/opt/eureka-ai/.env.local` bila trafik masuk melalui Cloudflare.

---

## 3. Variabel Lingkungan Penting

### 3.1 Backend (`/opt/eureka-ai/.env.local` pada VPS)
- `PORT=21172` & `EUREKA_BIND_HOST=0.0.0.0`
- `CORS_ORIGIN=https://www.eureka-ai.web.id` (wajib origin frontend lengkap dengan `https://`)
- `NEXT_PUBLIC_SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY` (serta `SUPABASE_RELAY_URL` + `SUPABASE_RELAY_SECRET` bila ISP lokal membatasi koneksi langsung ke Supabase)
- Provider AI: `DAHONO_API_KEY`, `JUANROUTER_API_KEY`, `OPENROUTER_API_KEY`, `NUSAROUTER_API_KEY`, `OPENAGENTIC_API_KEY`, `CIORA_API_KEY`
- Pembayaran & Email: `MAYAR_API_KEY`, `PAKASIR_PROJECT`, `PAKASIR_API_KEY`, `PAKASIR_REDIRECT_URL`, `RESEND_API_KEY`, `CRON_SECRET`
- Konektor OAuth: `CONNECTOR_PUBLIC_ORIGIN=https://eureka-api.kapibara.ai.id`, `CONNECTOR_APP_ORIGIN=https://www.eureka-ai.web.id`, `CONNECTOR_ENCRYPTION_KEY`, serta kredensial Google / Canva / Notion

### 3.2 Frontend (Vercel → Environment Variables)
- `NEXT_PUBLIC_API_URL=https://eureka-api.kapibara.ai.id` (tanpa `/` di akhir)
- `NEXT_PUBLIC_SUPABASE_URL` & `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_RELAY_SECRET` (sama dengan nilai di VPS bila fitur relay `/api/internal/supabase` digunakan)

---

## 4. Checklist Verifikasi Pasca-Migrasi

- [ ] `curl -s http://10.20.12.10:21172/api/health` (dari dalam VPS) → `{"ok":true,"service":"eureka-ai-backend",...}`
- [ ] `curl -s http://31.58.103.5:21172/api/health` (dari luar via NAT port `21172`) → `200 OK`
- [ ] `curl -s https://eureka-api.kapibara.ai.id/api/health` → `200 OK` dengan header `strict-transport-security`, `x-content-type-options: nosniff`, `x-frame-options: DENY`
- [ ] Login Email/Google & OTP Resend berjalan lancar
- [ ] Chat Momo SSE streaming & pembuatan catatan tidak ter-buffer
- [ ] Webhook Mayar (`/api/payments/mayar/webhook`) & Pakasir (`/api/payments/webhook`) mengarah ke domain HTTPS backend baru
