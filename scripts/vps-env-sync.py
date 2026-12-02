#!/usr/bin/env python3
"""Sinkronkan variabel backend yang diperlukan dari .env.local lokal -> VPS NAT baru
(Ubuntu 24.04 · JKT-CYBER · 31.58.103.5:21171 -> private 10.20.12.10, layanan port 21172).
Hanya mengisi variabel yang kosong/belum ada di VPS (tidak menimpa nilai yang sudah diatur),
serta memastikan PORT=21172, EUREKA_BIND_HOST=0.0.0.0, dan NODE_ENV=production terpasang.
Mendukung paramiko SFTP maupun OpenSSH standar (ssh) tanpa mencetak nilai rahasia ke log."""
import os
import pathlib
import subprocess
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

try:
    import paramiko  # type: ignore
except ImportError:
    paramiko = None

HOST = os.environ.get("VPS_HOST", "31.58.103.5")
SSH_PORT = int(os.environ.get("VPS_PORT", "21171"))
USER = os.environ.get("VPS_USER", "root")
PW = os.environ.get("VPS_PW", "")
KEY_PATH = os.environ.get(
    "VPS_KEY",
    str(pathlib.Path.home() / ".ssh" / "eureka_vps_deploy"),
)
REMOTE_ENV = os.environ.get("VPS_ENV_PATH", "/opt/eureka-ai/.env.local")

WANTED = [
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "SUPABASE_RELAY_URL",
    "SUPABASE_RELAY_SECRET",
    "DAHONO_API_KEY",
    "JUANROUTER_API_KEY",
    "JUANROUTER_BASE_URL",
    "JUANROUTER_MODEL",
    "OPENROUTER_API_KEY",
    "OPENROUTER_BASE_URL",
    "OPENROUTER_MODEL",
    "NUSAROUTER_API_KEY",
    "NUSAROUTER_BASE_URL",
    "NUSAROUTER_MODEL",
    "CIORA_API_KEY",
    "OPENAGENTIC_API_KEY",
    "OPENAGENTIC_BASE_URL",
    "OPENAGENTIC_MODEL",
    "OPENAGENTIC_IMAGE_MODEL",
    "AI_PROVIDER",
    "AI_API_KEY",
    "AI_BASE_URL",
    "AI_MODEL",
    "OPENAI_API_KEY",
    "OPENAI_BASE_URL",
    "FIRECRAWL_API_KEY",
    "ZAPI_API_KEY",
    "RESEND_API_KEY",
    "RESEND_FROM_EMAIL",
    "MAYAR_API_KEY",
    "MAYAR_SANDBOX",
    "EUREKA_APP_URL",
    "PAKASIR_PROJECT",
    "PAKASIR_API_KEY",
    "PAKASIR_REDIRECT_URL",
    "CLOUDFLARE_ACCOUNT_ID",
    "CLOUDFLARE_API_TOKEN",
    "NVIDIA_NIM_API_KEY",
    "ELEVENLABS_API_KEY",
    "ELEVENLABS_API_KEY_FALLBACK",
    "ELEVENLABS_STT_MODEL",
    "ELEVENLABS_VOICE_ID",
    "ELEVENLABS_MODEL_ID",
    "GEMINI_API_KEY",
    "MEET_TURN_URLS",
    "MEET_TURN_USERNAME",
    "MEET_TURN_CREDENTIAL",
    "E2B_API_KEY",
    "BOX_TOKEN",
    "BOX_OWNER_USER_ID",
    "BOX_USER_TOKENS_JSON",
    "CONNECTOR_PUBLIC_ORIGIN",
    "CONNECTOR_APP_ORIGIN",
    "CONNECTOR_ENCRYPTION_KEY",
    "CONNECTOR_GOOGLE_CLIENT_ID",
    "CONNECTOR_GOOGLE_CLIENT_SECRET",
    "CONNECTOR_CANVA_CLIENT_ID",
    "CONNECTOR_CANVA_CLIENT_SECRET",
    "CONNECTOR_NOTION_CLIENT_ID",
    "CONNECTOR_NOTION_CLIENT_SECRET",
    "CORS_ORIGIN",
    "CRON_SECRET",
    "EUREKA_EXTENSION_IDS",
    "VAPID_PUBLIC_KEY",
    "VAPID_PRIVATE_KEY",
    "NEXT_PUBLIC_VAPID_PUBLIC_KEY",
    "SUMOPOD_API_KEY",
]

NAT_DEFAULTS = {
    "NODE_ENV": "production",
    "PORT": "21172",
    "EUREKA_BIND_HOST": "0.0.0.0",
    "EUREKA_APP_URL": "https://www.eureka-ai.web.id",
    "CORS_ORIGIN": "https://www.eureka-ai.web.id,https://eureka-ai.web.id,https://eureka.kapibara.ai.id,http://localhost:3000",
}


def read_env(path):
    out = {}
    with open(path, encoding="utf-8") as f:
        for line in f:
            i = line.find("=")
            if i > 0 and not line.strip().startswith("#"):
                out[line[:i].strip()] = line[i + 1 :].strip()
    return out


def fetch_remote_env_ssh():
    res = subprocess.run(
        [
            "ssh",
            "-p",
            str(SSH_PORT),
            "-i",
            KEY_PATH,
            "-o",
            "BatchMode=yes",
            f"{USER}@{HOST}",
            f"cat {REMOTE_ENV} 2>/dev/null || true",
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
    )
    return res.stdout


def write_remote_env_ssh(new_content):
    remote_dir = os.path.dirname(REMOTE_ENV) or "/opt/eureka-ai"
    subprocess.run(
        [
            "ssh",
            "-p",
            str(SSH_PORT),
            "-i",
            KEY_PATH,
            "-o",
            "BatchMode=yes",
            f"{USER}@{HOST}",
            f"mkdir -p {remote_dir} && umask 077 && cat > {REMOTE_ENV} && chmod 600 {REMOTE_ENV}",
        ],
        input=new_content,
        text=True,
        encoding="utf-8",
        check=True,
    )


local = read_env(".env.local")

if paramiko is not None and (PW or os.path.exists(KEY_PATH)):
    t = paramiko.Transport((HOST, SSH_PORT))
    if PW:
        t.connect(username=USER, password=PW)
    else:
        pkey = paramiko.Ed25519Key.from_private_key_file(KEY_PATH)
        t.connect(username=USER, pkey=pkey)
    sftp = paramiko.SFTPClient.from_transport(t)
    try:
        with sftp.open(REMOTE_ENV, "r") as f:
            content = f.read().decode("utf-8")
    except FileNotFoundError:
        content = ""
elif os.path.exists(KEY_PATH):
    sftp = None
    t = None
    content = fetch_remote_env_ssh()
else:
    print(f"Set env VPS_PW (dengan paramiko) atau pasang SSH key {KEY_PATH}.pub di {HOST}:{SSH_PORT}", file=sys.stderr)
    sys.exit(2)

lines = content.splitlines()
existing = {}
for i, line in enumerate(lines):
    j = line.find("=")
    if j > 0 and not line.strip().startswith("#"):
        existing[line[:j].strip()] = i

changed = []
for k, default_val in NAT_DEFAULTS.items():
    if k not in existing:
        lines.append(f"{k}={default_val}")
        existing[k] = len(lines) - 1
        changed.append(f"{k} (default NAT)")

for k in WANTED:
    v = local.get(k, "")
    if not v:
        continue
    if k in existing:
        raw = lines[existing[k]]
        current = raw.split("=", 1)[1].strip() if "=" in raw else ""
        if current != "":
            continue
        lines[existing[k]] = f"{k}={v}"
        changed.append(f"{k} (mengisi kosong)")
    else:
        lines.append(f"{k}={v}")
        changed.append(k)

new_content = "\n".join(lines) + ("\n" if lines else "")
if sftp is not None and t is not None:
    with sftp.open(REMOTE_ENV, "w") as f:
        f.write(new_content)
    sftp.chmod(REMOTE_ENV, 0o600)
    sftp.close()
    t.close()
else:
    write_remote_env_ssh(new_content)

print(f"Variabel diperbarui di {HOST}:{SSH_PORT} ({REMOTE_ENV}):")
for c in changed:
    print("  -", c)
print(f"total: {len(changed)}")
