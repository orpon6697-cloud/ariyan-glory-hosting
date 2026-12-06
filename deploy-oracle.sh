#!/usr/bin/env bash
# ARIYAN GLORY PRO - Oracle Cloud Always Free deploy (24GB RAM VM)
# Run on Ubuntu 22.04/24.04 ARM (Ampere A1) after SSH login:
#   git clone https://github.com/orpon6697-cloud/ariyan-glory-hosting.git
#   cd ariyan-glory-hosting && sudo bash deploy-oracle.sh
set -euo pipefail

BOT_DIR="/opt/guild-glory-bot"
SITE_DIR="/var/www/html/ariyan-hosting"

echo "==> Machine: $(uname -m) | RAM: $(free -h | awk '/Mem:/{print $2}')"

echo "==> Installing packages (nginx, python3, git)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y nginx git python3 python3-pip ufw curl

mkdir -p "$BOT_DIR" "$SITE_DIR"

if [ ! -f "$BOT_DIR/main.py" ]; then
  cat > "$BOT_DIR/main.py" <<'PY'
print("Guild Glory Bot running on Oracle 24GB VM")
while True:
    cmd = input("guild> ").strip().lower()
    if cmd in ("quit", "exit", "stop"):
        break
    if cmd == "ping":
        print("[+] pong")
    elif cmd:
        print("[*] " + cmd)
PY
  echo "==> Sample bot written to $BOT_DIR/main.py (replace with your file)"
fi

cat > /etc/systemd/system/guild-glory-bot.service <<UNIT
[Unit]
Description=Guild Glory Bot (Python)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$BOT_DIR
ExecStart=/usr/bin/python3 -u $BOT_DIR/main.py
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable --now guild-glory-bot || true

echo "==> Publishing this dashboard to $SITE_DIR"
cp -f index.html style.css app.js favicon.svg "$SITE_DIR/" 2>/dev/null || true
cat > /etc/nginx/sites-available/ariyan-hosting <<'NGINX'
server {
    listen 80 default_server;
    server_name _;
    root /var/www/html/ariyan-hosting;
    index index.html;
    location / { try_files $uri $uri/ =404; }
}
NGINX
ln -sf /etc/nginx/sites-available/ariyan-hosting /etc/nginx/sites-enabled/ariyan-hosting
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl restart nginx

ufw allow 80/tcp || true
ufw allow 22/tcp || true

echo
echo "==> Done."
echo "    Dashboard: http://<YOUR_PUBLIC_IP>/"
echo "    Bot logs:  journalctl -u guild-glory-bot -f"
echo "    Bot dir:   $BOT_DIR"
echo "IMPORTANT (Oracle Console): Networking -> VCN -> Security List ->"
echo "  Add Ingress Rule: Source 0.0.0.0/0, TCP, Destination Port 80 (and 443 for HTTPS)"
