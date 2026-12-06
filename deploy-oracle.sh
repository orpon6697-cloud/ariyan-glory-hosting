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

echo "==> Installing OTP backend (real Gmail OTP on /api/)"
if ! command -v node >/dev/null 2>&1; then
  echo "    Installing Node.js 20 (NodeSource)"
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi
OTP_DIR="/opt/ariyan-otp-backend"
mkdir -p "$OTP_DIR"
if [ -d otp-backend ]; then
  cp -f otp-backend/server.js otp-backend/package.json "$OTP_DIR/"
fi
if [ -f "$OTP_DIR/package.json" ]; then
  (cd "$OTP_DIR" && npm install --omit=dev)
fi
if [ ! -f /etc/ariyan-otp.env ]; then
  cat > /etc/ariyan-otp.env <<'ENV'
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=ifmjfnene@gmail.com
SMTP_PASS=CHANGE_ME_WITH_GMAIL_APP_PASSWORD
ENV
  chmod 600 /etc/ariyan-otp.env
  echo "    !! IMPORTANT: edit /etc/ariyan-otp.env and set SMTP_PASS to your"
  echo "    !! Gmail App Password, then run:"
  echo "    !!   sudo systemctl restart ariyan-otp-backend"
fi
cat > /etc/systemd/system/ariyan-otp-backend.service <<UNIT
[Unit]
Description=ARIYAN OTP Backend (real Gmail OTP)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$OTP_DIR
EnvironmentFile=/etc/ariyan-otp.env
ExecStart=/usr/bin/node $OTP_DIR/server.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now ariyan-otp-backend || true

echo "==> Publishing this dashboard to $SITE_DIR"
cp -f index.html style.css app.js favicon.svg "$SITE_DIR/" 2>/dev/null || true
cat > /etc/nginx/sites-available/ariyan-hosting <<'NGINX'
server {
    listen 80 default_server;
    server_name _;
    root /var/www/html/ariyan-hosting;
    index index.html;
    location / { try_files $uri $uri/ =404; }
    location /api/ {
        proxy_pass http://127.0.0.1:20003;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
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
echo "    OTP logs:  journalctl -u ariyan-otp-backend -f"
echo "    OTP env:   /etc/ariyan-otp.env  (SMTP_PASS = Gmail App Password)"
echo "IMPORTANT (Oracle Console): Networking -> VCN -> Security List ->"
echo "  Add Ingress Rule: Source 0.0.0.0/0, TCP, Destination Port 80 (and 443 for HTTPS)"
