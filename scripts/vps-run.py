#!/usr/bin/env python3
"""Jalankan perintah di VPS NAT JKT-CYBER (Ubuntu 24.04) via SSH key atau password.
Default server: root@31.58.103.5 port 21171 (menuju port 22 internal 10.20.12.10).
Pakai:
  python scripts/vps-run.py "perintah" [--timeout detik]
"""
import os
import pathlib
import subprocess
import sys

try:
    import paramiko  # type: ignore
except ImportError:
    paramiko = None

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.stderr.reconfigure(encoding="utf-8", errors="replace")

HOST = os.environ.get("VPS_HOST", "31.58.103.5")
PORT = int(os.environ.get("VPS_PORT", "21171"))
USER = os.environ.get("VPS_USER", "root")
PW = os.environ.get("VPS_PW", "")
KEY_PATH = os.environ.get(
    "VPS_KEY",
    str(pathlib.Path.home() / ".ssh" / "eureka_vps_deploy"),
)

if len(sys.argv) < 2:
    print('Pakai: python scripts/vps-run.py "<perintah>" [--timeout detik]', file=sys.stderr)
    sys.exit(2)

cmd = sys.argv[1]
timeout = 600
if "--timeout" in sys.argv:
    timeout = int(sys.argv[sys.argv.index("--timeout") + 1])

if paramiko is not None and (PW or os.path.exists(KEY_PATH)):
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    connect_kwargs = {
        "hostname": HOST,
        "port": PORT,
        "username": USER,
        "timeout": 20,
    }
    if PW:
        connect_kwargs["password"] = PW
    else:
        connect_kwargs["key_filename"] = KEY_PATH
    client.connect(**connect_kwargs)
    chan = client.get_transport().open_session()
    chan.settimeout(timeout)
    chan.get_pty()
    chan.exec_command(cmd)
    while True:
        try:
            data = chan.recv(65536)
        except Exception as e:
            print(f"\n[timeout/error: {e}]", file=sys.stderr)
            break
        if not data:
            break
        sys.stdout.write(data.decode("utf-8", "replace"))
        sys.stdout.flush()
    code = chan.recv_exit_status() if chan.exit_status_ready() else -1
    client.close()
    sys.exit(code if code >= 0 else 1)

if os.path.exists(KEY_PATH):
    proc = subprocess.run(
        [
            "ssh",
            "-p",
            str(PORT),
            "-i",
            KEY_PATH,
            "-o",
            "BatchMode=yes",
            f"{USER}@{HOST}",
            cmd,
        ],
        timeout=timeout,
    )
    sys.exit(proc.returncode)

print(
    f"Set env VPS_PW (dengan paramiko) atau daftarkan SSH key {KEY_PATH}.pub ke {USER}@{HOST}:{PORT}",
    file=sys.stderr,
)
sys.exit(2)
