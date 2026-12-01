#!/bin/bash
set -euo pipefail

APP=/usr/local/lib/kommex
DATA=/var/lib/kommex
ETC=/etc/kommex
API_PORT=58080
WEB_PORT=53000
DB_PORT=55432
HERE="$(cd "$(dirname "$0")" && pwd)"
PAYLOAD="$HERE/payload"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Execute o instalador como administrador."
  exit 1
fi
if [[ -f /opt/kommex/docker-compose.yml ]]; then
  echo "Esta máquina já tem o Kommex em execução pelo Docker. O instalador não altera esse servidor."
  exit 1
fi
if ! command -v systemctl >/dev/null 2>&1; then
  echo "Este instalador precisa do systemd."
  exit 1
fi
if ! command -v python3 >/dev/null 2>&1 || ! command -v openssl >/dev/null 2>&1 || ! command -v runuser >/dev/null 2>&1; then
  echo "Este instalador precisa do Python 3, do OpenSSL e do util-linux."
  exit 1
fi
for required in "$PAYLOAD/node/bin/node" "$PAYLOAD/postgres/bin/postgres" "$PAYLOAD/postgres/bin/initdb" "$PAYLOAD/api/dist/main.js" "$PAYLOAD/web/apps/web/server.js"; do
  if [[ ! -e "$required" ]]; then
    echo "O instalador está incompleto."
    exit 1
  fi
done

slug_of() {
  python3 -c 'import sys, unicodedata
value = sys.argv[1]
normalized = unicodedata.normalize("NFD", value)
builder = []
for character in normalized:
    if unicodedata.category(character) == "Mn":
        continue
    lower = character.lower()
    if ("a" <= lower <= "z") or ("0" <= lower <= "9"):
        builder.append(lower)
    elif builder and builder[-1] != "-":
        builder.append("-")
slug = "".join(builder).strip("-")
if not slug:
    slug = "empresa"
if len(slug) > 80:
    slug = slug[:80].rstrip("-")
print(slug)' "$1"
}

port_open() {
  python3 -c 'import socket, sys
port = int(sys.argv[1])
sock = socket.socket()
sock.settimeout(0.4)
try:
    sock.connect(("127.0.0.1", port))
except OSError:
    sys.exit(1)
finally:
    sock.close()' "$1"
}

wait_http() {
  local url="$1"
  local attempt
  for attempt in $(seq 1 120); do
    if python3 -c 'import sys, urllib.request
try:
    urllib.request.urlopen(sys.argv[1], timeout=2).read()
except Exception:
    sys.exit(1)' "$url"; then
      return 0
    fi
    sleep 1
  done
  return 1
}

show_service_log() {
  local unit="$1"
  journalctl -u "$unit" -n 40 --no-pager 2>/dev/null | grep -vi -e password -e 'postgresql://' || true
}

stop_services() {
  systemctl stop kommex-web kommex-api kommex-postgres >/dev/null 2>&1 || true
}

ensure_account() {
  if ! getent group kommex >/dev/null; then
    groupadd --system kommex
  fi
  if ! id kommex >/dev/null 2>&1; then
    useradd --system --gid kommex --home-dir "$DATA" --shell /usr/sbin/nologin kommex
  fi
}

ensure_company() {
  if [[ -f "$DATA/seal.json" ]]; then
    return 0
  fi
  local name slug db_password jwt_secret secrets_key url join
  url="${KOMMEX_DATABASE_URL:-}"
  if [[ -z "$url" ]]; then
    if [[ ! -t 0 ]]; then
      echo "Informe o endereço do banco online."
      exit 1
    fi
    read -r -p "Endereço do banco online (postgresql://...): " url
  fi
  url="$(printf '%s' "$url" | tr -d '\r' | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')"
  case "$url" in
    postgresql://*|postgres://*) ;;
    *)
      echo "O endereço do banco precisa começar com postgresql://."
      exit 1
      ;;
  esac
  join="${KOMMEX_JOIN:-}"
  if [[ -z "$join" ]]; then
    if [[ -t 0 ]]; then
      read -r -p "Esta empresa já está nesse banco? [s/N] " join
    else
      join="n"
    fi
  fi
  case "$join" in
    s|S|sim|yes|y) join="yes" ;;
    *) join="no" ;;
  esac
  if [[ "$join" == "yes" ]]; then
    name="Empresa"
    jwt_secret="${KOMMEX_JWT_SECRET:-}"
    secrets_key="${KOMMEX_SECRETS_KEY:-}"
    if [[ -z "$jwt_secret" || -z "$secrets_key" ]]; then
      if [[ ! -t 0 ]]; then
        echo "Informe o segredo do acesso e a chave dos arquivos."
        exit 1
      fi
      read -r -p "Segredo do acesso: " jwt_secret
      read -r -p "Chave dos arquivos: " secrets_key
    fi
    if [[ ${#jwt_secret} -lt 64 || ${#secrets_key} -lt 64 ]]; then
      echo "Copie o segredo do acesso e a chave dos arquivos do primeiro computador."
      exit 1
    fi
  else
    name="${KOMMEX_ORGANIZATION_NAME:-}"
    if [[ -z "$name" ]]; then
      if [[ ! -t 0 ]]; then
        echo "Informe o nome da empresa."
        exit 1
      fi
      read -r -p "Nome da empresa: " name
    fi
    name="$(printf '%s' "$name" | tr -d '\r' | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')"
    if [[ -z "$name" ]]; then
      echo "Informe o nome da empresa."
      exit 1
    fi
    jwt_secret="$(openssl rand -hex 64)"
    secrets_key="$(openssl rand -hex 64)"
  fi
  slug="$(slug_of "$name")"
  db_password="$(openssl rand -hex 32)"
  python3 -c 'import json, sys
json.dump({
  "organizationName": sys.argv[1],
  "organizationSlug": sys.argv[2],
  "branchName": "Matriz",
  "dbPassword": sys.argv[3],
  "jwtSecret": sys.argv[4],
  "secretsKey": sys.argv[5],
  "syncDatabaseUrl": sys.argv[6],
  "join": sys.argv[7] == "yes",
}, open(sys.argv[8], "w"), ensure_ascii=False)
open(sys.argv[8], "a").write("\n")' "$name" "$slug" "$db_password" "$jwt_secret" "$secrets_key" "$url" "$join" "$DATA/seal.json"
  if [[ "$join" == "no" ]]; then
    cat >"$DATA/adesao.txt" <<EOF
Endereço do banco:
$url

Segredo do acesso:
$jwt_secret

Chave dos arquivos:
$secrets_key
EOF
    chown root:root "$DATA/adesao.txt"
    chmod 600 "$DATA/adesao.txt"
  fi
  chown root:root "$DATA/seal.json"
  chmod 600 "$DATA/seal.json"
}

write_env() {
  local bootstrap="$1"
  python3 -c 'import json, os, socket, sys
seal = json.load(open(sys.argv[1], encoding="utf-8"))
bootstrap = sys.argv[2] == "yes"
api_port, web_port, db_port, path = sys.argv[3:]
version = open("/usr/local/lib/kommex/version.txt", encoding="utf-8").read().strip()
def line(key, value):
    escaped = str(value).replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "").replace("\r", "")
    return f'{key}="{escaped}"'
api = [
  line("NODE_ENV", "production"),
  line("HOST", "127.0.0.1"),
  line("PORT", api_port),
  line("DATABASE_URL", seal.get("databaseUrl") or f"postgresql://kommex:{seal['dbPassword']}@127.0.0.1:{db_port}/kommex"),
  line("SYNC_DATABASE_URL", seal.get("syncDatabaseUrl") or ""),
  line("SYNC_INTERVAL_SECONDS", "3"),
  line("APP_JWT_SECRET", seal["jwtSecret"]),
  line("APP_JWT_EXPIRATION_SECONDS", "43200"),
  line("APP_SECRETS_KEY", seal["secretsKey"]),
  line("APP_CORS_ALLOWED_ORIGINS", f"http://127.0.0.1:{web_port},http://localhost:{web_port}"),
  line("KOMMEX_VERSION", version),
  line("KOMMEX_LAN_NAME", socket.gethostname()),
  line("KOMMEX_LAN_PORT", web_port),
  line("KOMMEX_SYNC_FILE", "/var/lib/kommex/sync-link.json"),
  line("NODE_PATH", f"{path}/api/node_modules/.pnpm/node_modules"),
  line("HOME", "/var/lib/kommex"),
]
if bootstrap and not seal.get("join"):
    api.extend([
      line("APP_BOOTSTRAP_ORGANIZATION_NAME", seal["organizationName"]),
      line("APP_BOOTSTRAP_ORGANIZATION_SLUG", seal["organizationSlug"]),
      line("APP_BOOTSTRAP_BRANCH_NAME", seal["branchName"]),
    ])
web = [
  line("NODE_ENV", "production"),
  line("PORT", web_port),
  line("HOSTNAME", "0.0.0.0"),
  line("BACKEND_URL", f"http://127.0.0.1:{api_port}"),
  line("COOKIE_SECURE", "false"),
  line("NODE_PATH", f"{path}/web/node_modules/.pnpm/node_modules"),
  line("HOME", "/var/lib/kommex"),
]
os.makedirs("/etc/kommex", exist_ok=True)
open("/etc/kommex/api.env", "w", encoding="utf-8").write("\n".join(api) + "\n")
open("/etc/kommex/web.env", "w", encoding="utf-8").write("\n".join(web) + "\n")' \
    "$DATA/seal.json" "$bootstrap" "$API_PORT" "$WEB_PORT" "$DB_PORT" "$APP"
  chown root:kommex "$ETC/api.env" "$ETC/web.env"
  chmod 640 "$ETC/api.env" "$ETC/web.env"
}

install_files() {
  mkdir -p "$APP" "$DATA/tmp" "$DATA/logs" "$ETC"
  rm -rf "$APP/node" "$APP/postgres" "$APP/api" "$APP/web"
  cp -a "$PAYLOAD/node" "$PAYLOAD/postgres" "$PAYLOAD/api" "$PAYLOAD/web" "$APP/"
  cp -a "$PAYLOAD/version.txt" "$APP/version.txt"
  cp -a "$HERE/uninstall.sh" "$APP/uninstall.sh"
  chmod 755 "$APP/uninstall.sh" "$APP/node/bin/node" "$APP/postgres/bin/"*
  chown -R root:root "$APP"
  chown -R kommex:kommex "$DATA"
  cat >"$APP/api/kommex-paths.js" <<'EOF'
var fs = require('fs'), path = require('path'), Module = require('module');
var root = path.join(process.cwd(), 'node_modules', '.pnpm'), extra = [];
try {
  fs.readdirSync(root).forEach(function (name) {
    var dir = path.join(root, name, 'node_modules');
    if (fs.existsSync(dir)) extra.push(dir);
  });
} catch (e) {}
var orig = Module._nodeModulePaths;
Module._nodeModulePaths = function (from) { return orig.call(this, from).concat(extra); };
EOF
  cat >"$APP/wait-port.sh" <<'EOF'
#!/bin/bash
set -euo pipefail
port="$1"
for _ in $(seq 1 90); do
  if python3 -c 'import socket, sys
s = socket.socket(); s.settimeout(0.4)
try:
    s.connect(("127.0.0.1", int(sys.argv[1])))
except OSError:
    sys.exit(1)
finally:
    s.close()' "$port"; then
    exit 0
  fi
  sleep 1
done
exit 1
EOF
  chmod 755 "$APP/wait-port.sh"
}

write_units() {
  cat >"/etc/systemd/system/kommex-postgres.service" <<EOF
[Unit]
Description=Banco local do Kommex
After=network.target

[Service]
Type=simple
User=kommex
Group=kommex
Environment=LD_LIBRARY_PATH=$APP/postgres/lib
ExecStart=$APP/postgres/bin/postgres -D $DATA/database
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
  cat >"/etc/systemd/system/kommex-api.service" <<EOF
[Unit]
Description=API local do Kommex
After=$API_AFTER
Requires=$API_REQUIRES

[Service]
Type=simple
User=kommex
Group=kommex
WorkingDirectory=$APP/api
EnvironmentFile=$ETC/api.env
$API_PRESTART
ExecStart=$APP/node/bin/node -r $APP/api/kommex-paths.js dist/main.js
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
  cat >"/etc/systemd/system/kommex-web.service" <<EOF
[Unit]
Description=Kommex
After=kommex-api.service
Requires=kommex-api.service

[Service]
Type=simple
User=kommex
Group=kommex
WorkingDirectory=$APP/web
EnvironmentFile=$ETC/web.env
ExecStartPre=$APP/wait-port.sh $API_PORT
ExecStart=$APP/node/bin/node apps/web/server.js
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
}

prepare_database() {
  if [[ -f "$DATA/database/PG_VERSION" ]]; then
    return 0
  fi
  local password_file
  password_file="$(mktemp)"
  python3 -c 'import json, sys
seal = json.load(open(sys.argv[1], encoding="utf-8"))
open(sys.argv[2], "w").write(seal["dbPassword"] + "\n")' "$DATA/seal.json" "$password_file"
  chown kommex:kommex "$password_file"
  chmod 600 "$password_file"
  install -d -o kommex -g kommex -m 700 "$DATA/database"
  if ! runuser -u kommex -- env LD_LIBRARY_PATH="$APP/postgres/lib" \
    "$APP/postgres/bin/initdb" -D "$DATA/database" -U kommex --pwfile="$password_file" \
    --auth=scram-sha-256 --encoding=UTF8 --no-locale; then
    rm -f "$password_file"
    echo "Não foi possível preparar o banco local."
    exit 1
  fi
  rm -f "$password_file"
  cat >>"$DATA/database/postgresql.conf" <<EOF
listen_addresses = 'localhost'
port = $DB_PORT
EOF
  chown kommex:kommex "$DATA/database/postgresql.conf"
}

with_database() {
  python3 -c 'import json
seal = json.load(open("/var/lib/kommex/seal.json", encoding="utf-8"))
open("/var/lib/kommex/pgpass", "w").write("127.0.0.1:55432:*:kommex:" + seal["dbPassword"] + "\n")'
  chown kommex:kommex "$DATA/pgpass"
  chmod 600 "$DATA/pgpass"
  set +e
  runuser -u kommex -- env LD_LIBRARY_PATH="$APP/postgres/lib" PGPASSFILE="$DATA/pgpass" "$@"
  local status=$?
  set -e
  rm -f "$DATA/pgpass"
  return "$status"
}

ensure_database() {
  if with_database "$APP/postgres/bin/psql" -h 127.0.0.1 -p "$DB_PORT" -U kommex -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='kommex'" | grep -q 1; then
    return 0
  fi
  with_database "$APP/postgres/bin/createdb" -h 127.0.0.1 -p "$DB_PORT" -U kommex --maintenance-db=template1 kommex
}

open_firewall() {
  if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
    ufw allow "$WEB_PORT/tcp" comment Kommex >/dev/null
    ufw allow 53530/udp comment "Kommex descoberta" >/dev/null
  fi
  if command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then
    firewall-cmd --permanent --add-port="$WEB_PORT/tcp" >/dev/null
    firewall-cmd --permanent --add-port=53530/udp >/dev/null
    firewall-cmd --reload >/dev/null
  fi
}

install_printing() {
  local installer="$PAYLOAD/qz-tray.run"
  if [[ ! -f "$installer" ]]; then
    echo "A impressão não veio no instalador."
    return 0
  fi
  chmod 755 "$installer"
  if "$installer" --mode unattended --unattendedmodeui none; then
    return 0
  fi
  echo "A impressão não ficou pronta. As impressoras do Kommex dependem dela."
}

install_launcher() {
  cat >/usr/local/bin/kommex <<EOF
#!/bin/bash
url="http://127.0.0.1:$WEB_PORT/login"
if command -v xdg-open >/dev/null 2>&1; then
  xdg-open "\$url" >/dev/null 2>&1 || echo "Abra \$url"
else
  echo "Abra \$url"
fi
EOF
  chmod 755 /usr/local/bin/kommex
  if [[ -d /usr/share/applications ]]; then
    cat >/usr/share/applications/kommex.desktop <<EOF
[Desktop Entry]
Name=Kommex
Comment=Abrir o Kommex
Exec=/usr/local/bin/kommex
Terminal=false
Type=Application
Categories=Office;
EOF
  fi
}

echo "Instalando o Kommex..."
stop_services
ensure_account
install -d -o root -g root -m 755 "$DATA"
ensure_company
install_files
bootstrap="yes"
if [[ -f "$DATA/bootstrapped" ]]; then
  bootstrap="no"
fi
if python3 -c 'import json,sys; s=json.load(open("/var/lib/kommex/seal.json",encoding="utf-8")); sys.exit(0 if s.get("join") else 1)'; then
  bootstrap="no"
fi
online=0
if python3 -c 'import json,sys; s=json.load(open("/var/lib/kommex/seal.json",encoding="utf-8")); u=str(s.get("databaseUrl") or ""); sys.exit(0 if u.startswith("postgresql://") or u.startswith("postgres://") else 1)'; then
  online=1
fi
write_env "$bootstrap"
replica=0
if python3 -c 'import json,sys; s=json.load(open("/var/lib/kommex/seal.json",encoding="utf-8")); u=str(s.get("syncDatabaseUrl") or ""); sys.exit(0 if u.startswith("postgresql://") or u.startswith("postgres://") else 1)'; then
  replica=1
fi
if [[ "$online" -eq 1 ]]; then
  API_AFTER="network-online.target"
  API_REQUIRES="network-online.target"
  API_PRESTART=""
else
  API_AFTER="kommex-postgres.service"
  API_REQUIRES="kommex-postgres.service"
  API_PRESTART="ExecStartPre=$APP/wait-port.sh $DB_PORT"
fi
write_units
if [[ "$online" -eq 1 ]]; then
  systemctl enable kommex-api kommex-web >/dev/null
  systemctl start kommex-api
else
  prepare_database
  systemctl enable kommex-postgres kommex-api kommex-web >/dev/null
  systemctl start kommex-postgres
  database_ready=0
  for _ in $(seq 1 90); do
    if port_open "$DB_PORT"; then
      database_ready=1
      break
    fi
    sleep 1
  done
  if [[ "$database_ready" -ne 1 ]]; then
    echo "O banco local não ficou pronto."
    show_service_log kommex-postgres
    exit 1
  fi
  ensure_database
  systemctl start kommex-api
fi
if ! wait_http "http://127.0.0.1:$API_PORT/actuator/health"; then
  echo "A API local não ficou pronta."
  show_service_log kommex-api
  exit 1
fi
if [[ "$bootstrap" == "yes" ]]; then
  write_env no
  systemctl restart kommex-api
  if ! wait_http "http://127.0.0.1:$API_PORT/actuator/health"; then
    echo "A API local não ficou pronta."
    show_service_log kommex-api
    exit 1
  fi
  touch "$DATA/bootstrapped"
  chmod 600 "$DATA/bootstrapped"
fi
systemctl start kommex-web
if ! wait_http "http://127.0.0.1:$WEB_PORT/login"; then
  echo "O Kommex não ficou pronto."
  show_service_log kommex-web
  exit 1
fi
open_firewall
install_printing
install_launcher
echo "Kommex instalado."
echo "Neste computador: http://127.0.0.1:$WEB_PORT/login"
if [[ "$online" -eq 1 || "$replica" -eq 1 ]]; then
  echo "Nos outros computadores, instale o Kommex com as mesmas chaves e entre com a organização, o e-mail e a senha."
  if [[ -f "$DATA/adesao.txt" ]]; then
    echo "As chaves da adesão estão em $DATA/adesao.txt."
  fi
else
  address="$(hostname -I 2>/dev/null | awk '{print $1}')"
  if [[ -n "$address" ]]; then
    echo "Nos outros computadores da rede: http://$address:$WEB_PORT/login"
  fi
fi
