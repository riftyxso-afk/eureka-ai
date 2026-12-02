#!/usr/bin/env python3
"""Salin nilai JUANROUTER_API_KEY dari .env.local lokal -> .env.local VPS NAT JKT-CYBER.
Default: root@31.58.103.5 port 21171 (API Hono di port publik 21172). Key tidak pernah ditulis ke argumen/log."""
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
API_PORT = os.environ.get("VPS_API_PORT", "21172")
USER = os.environ.get("VPS_USER", "root")
PW = os.environ.get("VPS_PW", "")
KEY_PATH = os.environ.get(
    "VPS_KEY",
    str(pathlib.Path.home() / ".ssh" / "eureka_vps_deploy"),
)
REMOTE_ENV = os.environ.get("VPS_ENV_PATH", "/opt/eureka-ai/.env.local")

key = ""
with open(".env.local", encoding="utf-8") as f:
    for line in f:
        if line.startswith("JUANROUTER_API_KEY="):
            key = line.split("=", 1)[1].strip()
            break
if not key:
    print("JUANROUTER_API_KEY tidak ditemukan di .env.local lokal", file=sys.stderr)
    sys.exit(1)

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
    content = res.stdout
else:
    print(f"Set env VPS_PW atau pasang SSH key {KEY_PATH}.pub di {HOST}:{SSH_PORT}", file=sys.stderr)
    sys.exit(2)

lines = []
found = False
has_port = False
has_bind = False
for line in content.splitlines():
    if line.startswith("JUANROUTER_API_KEY="):
        lines.append(f"JUANROUTER_API_KEY={key}")
        found = True
    else:
        if line.startswith("PORT="):
            has_port = True
        if line.startswith("EUREKA_BIND_HOST="):
            has_bind = True
        lines.append(line)
if not found:
    lines.append(f"JUANROUTER_API_KEY={key}")
if not has_port:
    lines.append(f"PORT={API_PORT}")
if not has_bind:
    lines.append("EUREKA_BIND_HOST=0.0.0.0")
new_content = "\n".join(lines) + "\n"

if sftp is not None and t is not None:
    with sftp.open(REMOTE_ENV, "w") as f:
        f.write(new_content)
    sftp.chmod(REMOTE_ENV, 0o600)
    sftp.close()
    t.close()
else:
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

print(f"JUANROUTER_API_KEY diperbarui di {HOST}:{SSH_PORT} (PORT={API_PORT}, key tersembunyi).")
