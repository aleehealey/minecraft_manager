#!/bin/bash
# Idempotent EC2 setup for Minecraft Manager.
#
# Run this ON the EC2 instance (as the ubuntu user, or whatever user runs the
# Minecraft server). It can be re-run safely.
#
#   curl -fsSL https://raw.githubusercontent.com/aleehealey/minecraft_manager/main/ec2/setup.sh | bash
#
# or copy this file over and `bash setup.sh`.
#
# What it does:
#   1. Installs Java 21 (Corretto) and Python 3 if missing
#   2. Creates ~/backups and ~/downloads directories
#   3. Writes ~/jvm-args.env (only if missing)
#   4. Installs /etc/systemd/system/minecraft.service
#   5. Enables the service so Minecraft autostarts on boot
#   6. Removes any legacy @reboot crontab line that launched Minecraft directly

set -euo pipefail

if [[ "$(id -u)" -eq 0 ]]; then
  echo "Run this as a regular user (it will sudo as needed), not root." >&2
  exit 1
fi

MC_USER="$(whoami)"
MC_HOME="$(eval echo ~${MC_USER})"
SERVICE_SRC="$(dirname "$0")/minecraft.service"

echo "==> Installing Java 21 and Python 3 if needed"
if ! command -v java >/dev/null 2>&1; then
  if command -v apt-get >/dev/null; then
    sudo apt-get update
    # Try Corretto 21 first (what Amazon Linux AMIs ship), fall back to openjdk.
    sudo apt-get install -y openjdk-21-jre-headless
  else
    echo "No apt-get found; install Java 21 manually." >&2
    exit 1
  fi
fi
if ! command -v python3 >/dev/null 2>&1; then
  sudo apt-get install -y python3
fi

echo "==> Creating ${MC_HOME}/backups and ${MC_HOME}/downloads"
mkdir -p "${MC_HOME}/backups" "${MC_HOME}/downloads"

echo "==> Writing jvm-args.env (if missing)"
if [[ ! -f "${MC_HOME}/jvm-args.env" ]]; then
  cat > "${MC_HOME}/jvm-args.env" <<'EOF'
# JVM args consumed by minecraft.service. Edit heap sizes here.
JVM_ARGS=-Xmx4G -Xms2G
EOF
fi

echo "==> Installing minecraft.service"
# If the file lives next to this script, use it. Otherwise, write an embedded copy.
if [[ -f "${SERVICE_SRC}" ]]; then
  sudo cp "${SERVICE_SRC}" /etc/systemd/system/minecraft.service
else
  sudo tee /etc/systemd/system/minecraft.service >/dev/null <<EOF
[Unit]
Description=Minecraft Server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${MC_USER}
Group=${MC_USER}
WorkingDirectory=${MC_HOME}
EnvironmentFile=-${MC_HOME}/jvm-args.env
ExecStart=/bin/sh -c "exec /usr/bin/java \${JVM_ARGS:--Xmx4G -Xms2G} -jar ${MC_HOME}/server.jar nogui"
Restart=on-failure
RestartSec=10s
StandardOutput=journal
StandardError=journal
TimeoutStopSec=60

[Install]
WantedBy=multi-user.target
EOF
fi

sudo systemctl daemon-reload
sudo systemctl enable minecraft.service

echo "==> Cleaning up legacy @reboot cron entry (if any)"
(crontab -l 2>/dev/null | grep -v "/startup.sh" || true) | crontab -

echo
echo "Done."
echo
echo "Start Minecraft with:  sudo systemctl start minecraft.service"
echo "Logs:                  sudo journalctl -u minecraft.service -f"
echo "                       tail -f ${MC_HOME}/logs/latest.log"
echo
echo "Make sure ${MC_HOME}/server.jar exists and ${MC_HOME}/eula.txt contains 'eula=true'."
