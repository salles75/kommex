#!/bin/bash
set -euo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Execute a remoção como administrador."
  exit 1
fi

systemctl disable --now kommex-web kommex-api kommex-postgres >/dev/null 2>&1 || true
rm -f /etc/systemd/system/kommex-web.service /etc/systemd/system/kommex-api.service /etc/systemd/system/kommex-postgres.service
systemctl daemon-reload
rm -f /usr/local/bin/kommex /usr/share/applications/kommex.desktop
rm -rf /usr/local/lib/kommex

remove_data=no
if [[ -t 0 && -d /var/lib/kommex/database ]]; then
  read -r -p "Remover também os dados da empresa deste computador? [s/N] " answer
  if [[ "$answer" == "s" || "$answer" == "S" ]]; then
    remove_data=yes
  fi
fi
if [[ "$remove_data" == "yes" ]]; then
  rm -rf /var/lib/kommex /etc/kommex
  if id kommex >/dev/null 2>&1; then
    userdel kommex >/dev/null 2>&1 || true
  fi
  if getent group kommex >/dev/null; then
    groupdel kommex >/dev/null 2>&1 || true
  fi
fi

if command -v ufw >/dev/null 2>&1; then
  ufw delete allow 53000/tcp >/dev/null 2>&1 || true
  ufw delete allow 53530/udp >/dev/null 2>&1 || true
fi
echo "Kommex removido."
