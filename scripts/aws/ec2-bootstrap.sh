#!/usr/bin/env bash
set -euo pipefail

# Bootstrap an Amazon Linux 2023 (or Debian/Ubuntu) EC2 host for PHANTOM Docker Compose.
# Run as root or with sudo.

APP_DIR="${PHANTOM_APP_DIR:-/opt/phantom}"
SWAP_SIZE_MB="${PHANTOM_SWAP_MB:-2048}"

if [[ $EUID -ne 0 ]]; then
  echo "Please run as root (e.g. sudo bash $0)." >&2
  exit 1
fi

echo "[bootstrap] Installing Docker, Compose plugin, git, and jq ..."
if command -v dnf >/dev/null 2>&1; then
  dnf update -y
  dnf install -y docker git jq
  systemctl enable --now docker
  mkdir -p /usr/local/lib/docker/cli-plugins
  if [[ ! -x /usr/local/lib/docker/cli-plugins/docker-compose ]]; then
    ARCH="$(uname -m)"
    curl -fsSL "https://github.com/docker/compose/releases/latest/download/docker-compose-linux-${ARCH}" \
      -o /usr/local/lib/docker/cli-plugins/docker-compose
    chmod +x /usr/local/lib/docker/cli-plugins/docker-compose
  fi
  usermod -aG docker ec2-user || true
elif command -v apt-get >/dev/null 2>&1; then
  apt-get update -y
  apt-get install -y docker.io docker-compose-v2 git jq curl
  systemctl enable --now docker
  usermod -aG docker ubuntu || true
else
  echo "Unsupported package manager." >&2
  exit 1
fi

echo "[bootstrap] Configuring Docker log rotation ..."
mkdir -p /etc/docker
cat <<'EOF' > /etc/docker/daemon.json
{
  "log-driver": "json-file",
  "log-opts": {
    "max-size": "10m",
    "max-file": "3"
  }
}
EOF
systemctl restart docker

if [[ ! -f /swapfile && "$SWAP_SIZE_MB" -gt 0 ]]; then
  echo "[bootstrap] Creating ${SWAP_SIZE_MB}MB swapfile ..."
  dd if=/dev/zero of=/swapfile bs=1M count="$SWAP_SIZE_MB" status=progress
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo "/swapfile none swap sw 0 0" >> /etc/fstab
fi

mkdir -p "$APP_DIR"
if id ec2-user >/dev/null 2>&1; then
  chown -R ec2-user:ec2-user "$APP_DIR"
elif id ubuntu >/dev/null 2>&1; then
  chown -R ubuntu:ubuntu "$APP_DIR"
fi

echo "[bootstrap] EC2 host ready at ${APP_DIR}."
