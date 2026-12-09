#!/bin/bash
set -euo pipefail

source_dir=""
output=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --source) source_dir="$2"; shift 2 ;;
    --output) output="$2"; shift 2 ;;
    *) echo "Uso: pack.sh --source DIR --output ARQUIVO.run"; exit 1 ;;
  esac
done
if [[ -z "$source_dir" || -z "$output" ]]; then
  echo "Uso: pack.sh --source DIR --output ARQUIVO.run"
  exit 1
fi

script_dir="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d /var/tmp/kommex-linux-pack.XXXXXX)"
cache="$work/cache"
stage="$work/stage"
swap_file="$work/swap"
cleanup() {
  docker rm -f kommex-linux-build kommex-linux-pg kommex-linux-smoke >/dev/null 2>&1 || true
  if [[ -f "$swap_file" ]]; then
    swapoff "$swap_file" >/dev/null 2>&1 || true
    rm -f "$swap_file"
  fi
  rm -rf "$work"
}
trap cleanup EXIT

echo "Preparando espaço de trabalho."
mkdir -p "$cache" "$stage/node/bin" "$stage/postgres" "$stage/api" "$stage/web"
available="$(df -Pm /var/tmp | awk 'NR==2 {print $4}')"
if [[ "$available" -lt 8000 ]]; then
  echo "É preciso ter pelo menos 8 GB livres para montar o instalador."
  exit 1
fi
swap_total="$(awk '/SwapTotal/ {print $2}' /proc/meminfo)"
if [[ "$swap_total" -eq 0 ]]; then
  echo "Reservando memória extra para a compilação."
  dd if=/dev/zero of="$swap_file" bs=1M count=4096 status=none
  chmod 600 "$swap_file"
  mkswap "$swap_file" >/dev/null
  swapon "$swap_file"
fi

echo "Baixando o Node."
node_archive="$cache/node.tar.xz"
curl -fsSL --retry 3 -o "$node_archive" "https://nodejs.org/dist/v22.19.0/node-v22.19.0-linux-x64.tar.xz"
tar -xJf "$node_archive" -C "$cache"
cp "$cache/node-v22.19.0-linux-x64/bin/node" "$stage/node/bin/node"
chmod 755 "$stage/node/bin/node"

echo "Baixando a impressão."
qz="$stage/qz-tray.run"
curl -fL --retry 3 -o "$qz" "https://github.com/qzind/tray/releases/download/v2.3.0/qz-tray-2.3.0%2B1-x86_64.run"
chmod 755 "$qz"
if [[ "$(stat -c%s "$qz")" -lt 50000000 ]]; then
  echo "O instalador da impressão não veio completo."
  exit 1
fi

echo "Preparando o Postgres."
docker rm -f kommex-linux-pg >/dev/null 2>&1 || true
docker run -d --name kommex-linux-pg ubuntu:24.04 sleep infinity >/dev/null
docker exec kommex-linux-pg bash -lc "apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y build-essential libssl-dev zlib1g-dev libreadline-dev wget ca-certificates bzip2 pkg-config"
docker exec kommex-linux-pg bash -lc "set -euo pipefail; cd /tmp; wget -q https://ftp.postgresql.org/pub/source/v16.10/postgresql-16.10.tar.bz2; tar -xjf postgresql-16.10.tar.bz2; cd postgresql-16.10; ./configure --prefix=/usr/local/lib/kommex/postgres --with-openssl --with-readline --without-icu; make -j1; make install"
mkdir -p "$stage/postgres"
docker cp kommex-linux-pg:/usr/local/lib/kommex/postgres/. "$stage/postgres/"
docker rm -f kommex-linux-pg >/dev/null
if [[ ! -x "$stage/postgres/bin/initdb" ]]; then
  echo "O Postgres não ficou pronto."
  exit 1
fi

echo "Construindo a API e o site."
docker rm -f kommex-linux-build >/dev/null 2>&1 || true
docker run --name kommex-linux-build \
  -v "$source_dir":/workspace \
  -v "$stage":/stage \
  -w /workspace \
  -e CI=true \
  -e NEXT_TELEMETRY_DISABLED=1 \
  node:22.19 \
  bash -lc "set -euo pipefail
    apt-get update
    apt-get install -y python3 make g++
    corepack enable
    corepack prepare pnpm@10.15.1 --activate
    pnpm install --frozen-lockfile
    pnpm --filter @kommex/contracts build
    pnpm --filter @kommex/api build
    pnpm --filter @kommex/web build
    pnpm --filter @kommex/api deploy --prod --legacy /stage/api"
docker rm kommex-linux-build >/dev/null

mkdir -p "$stage/web/apps/web/.next"
cp -a "$source_dir/apps/web/.next/standalone/." "$stage/web/"
cp -a "$source_dir/apps/web/.next/static" "$stage/web/apps/web/.next/static"
if [[ -d "$source_dir/apps/web/public" ]]; then
  cp -a "$source_dir/apps/web/public" "$stage/web/apps/web/public"
fi
printf '0.1.0\n' >"$stage/version.txt"
python3 - "$source_dir/.env" "$stage/cloud.json" <<'PY'
import json, sys
env = {}
try:
    for raw in open(sys.argv[1], encoding="utf-8"):
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        env[key.strip()] = value.strip().strip('"').strip("'")
except FileNotFoundError:
    pass
with open(sys.argv[2], "w", encoding="utf-8") as handle:
    json.dump({
        "syncDatabaseUrl": env.get("SYNC_DATABASE_URL", ""),
        "jwtSecret": env.get("APP_JWT_SECRET", ""),
        "secretsKey": env.get("APP_SECRETS_KEY", ""),
    }, handle)
    handle.write("\n")
PY
chmod 600 "$stage/cloud.json"
if ! python3 -c 'import json,sys; u=json.load(open(sys.argv[1],encoding="utf-8")).get("syncDatabaseUrl") or ""; sys.exit(0 if u.startswith("postgres") else 1)' "$stage/cloud.json"; then
  echo "Defina SYNC_DATABASE_URL no .env antes de empacotar. O instalador não pede esse endereço ao cliente." >&2
  exit 1
fi

mobile="$stage/api/node_modules/.pnpm"
if [[ -d "$mobile" ]]; then
  find "$mobile" -mindepth 1 -maxdepth 1 -type d \( -name 'react-native*' -o -name '@react-native*' -o -name 'expo*' -o -name '@expo*' \) -exec rm -rf {} +
fi
find "$stage" -type f \( -name '*.map' -o -name '*.ts' -o -name '*.tsx' \) -delete

echo "Conferindo o pacote."
cp "$script_dir/smoke.sh" "$work/smoke.sh"
sed -i 's/\r$//' "$work/smoke.sh"
chmod 755 "$work/smoke.sh"
docker run --rm --name kommex-linux-smoke \
  -v "$stage":/payload:ro \
  -v "$work/smoke.sh":/smoke.sh:ro \
  ubuntu:24.04 \
  bash -lc "apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y tzdata >/dev/null && bash /smoke.sh"

echo "Gravando o instalador."
assembly="$work/assembly"
mkdir -p "$assembly"
cp "$script_dir/install.sh" "$script_dir/uninstall.sh" "$assembly/"
chmod 755 "$assembly/install.sh" "$assembly/uninstall.sh"
cp -a "$stage" "$assembly/payload"
sed -i 's/\r$//' "$assembly/install.sh" "$assembly/uninstall.sh"
payload_tar="$work/payload.tar.gz"
tar -C "$assembly" -czf "$payload_tar" .
{
  cat <<'EOF'
#!/bin/bash
set -euo pipefail
if [[ "$(id -u)" -ne 0 ]]; then
  echo "Execute como administrador: sudo \"$0\""
  exit 1
fi
tmp="$(mktemp -d)"
cleanup() { rm -rf "$tmp"; }
trap cleanup EXIT
line="$(awk '/^__KOMMEX_ARCHIVE__$/ {print NR + 1; exit}' "$0")"
if [[ -z "$line" ]]; then
  echo "O instalador está incompleto."
  exit 1
fi
tail -n +"$line" "$0" | tar -xzf - -C "$tmp"
"$tmp/install.sh"
exit 0
__KOMMEX_ARCHIVE__
EOF
  cat "$payload_tar"
} >"$output"
chmod 755 "$output"
echo "Instalador pronto: $output"
