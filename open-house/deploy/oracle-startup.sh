#!/bin/bash
# Online Open House – setup for a free Oracle Cloud server (Ubuntu 22.04).
#
# Easiest: paste the short starter from open-house/deploy/README.md into
# Create instance → Management → "Paste cloud-init script". It downloads and
# runs this file. You can also paste this whole file instead.
#
# Your site will be at https://<public-ip-with-dashes>.sslip.io/admin
# Progress and errors show in Oracle: instance → Actions → Console history.

GITHUB_TOKEN="${GITHUB_TOKEN:-}"            # read-only token while the repo is private
ANTHROPIC_API_KEY="${ANTHROPIC_API_KEY:-}"  # optional – leave empty for no AI charges

# ---------------------------------------------------------------------------
REPO="brianmontross/trading"
# Log to a file and to the serial console (visible in Oracle "Console history")
exec > >(tee -a /var/log/openhouse-setup.log > /dev/console) 2>&1
trap 'echo "OPENHOUSE SETUP FAILED at line $LINENO"' ERR
echo "OPENHOUSE: waiting for internet..."
# Wait for internet (lets you attach a public IP after the server is created)
until curl -fsS -m 10 https://api.ipify.org >/dev/null; do sleep 15; done
echo "OPENHOUSE: internet OK, starting setup"
set -eux

# Extra memory headroom for the small free server
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y git curl
command -v docker || curl -fsSL https://get.docker.com | sh

# Oracle's Ubuntu images block web traffic in the server firewall – open 80/443
iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
netfilter-persistent save || true

# Free web address that points at this server: 1.2.3.4 → 1-2-3-4.sslip.io
IP="$(curl -fsS https://api.ipify.org || curl -fsS https://ifconfig.me)"
HOST="$(echo "$IP" | tr . -).sslip.io"

mkdir -p /opt && cd /opt
if [ ! -d trading ]; then
  if [ -n "$GITHUB_TOKEN" ]; then
    git clone --depth 1 "https://x-access-token:${GITHUB_TOKEN}@github.com/${REPO}.git" trading
  else
    git clone --depth 1 "https://github.com/${REPO}.git" trading
  fi
fi
cd trading/open-house

cat > .env <<EOF
PUBLIC_URL=https://${HOST}
ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY}
SIGNUP_CODE=
EOF

cat > Caddyfile <<EOF
${HOST} {
  reverse_proxy app:3000
}
EOF

cat > docker-compose.yml <<'EOF'
services:
  app:
    build: .
    restart: unless-stopped
    env_file: .env
    environment:
      - DATA_DIR=/data
    volumes:
      - ./data:/data
  caddy:
    image: caddy:2
    restart: unless-stopped
    ports: ["80:80", "443:443"]
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile
      - caddy_data:/data
volumes:
  caddy_data:
EOF

docker compose up -d --build
echo "https://${HOST}/admin" > /opt/openhouse-url.txt
echo "OPENHOUSE SETUP DONE: https://${HOST}/admin"
