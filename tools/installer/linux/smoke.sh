#!/bin/bash
set -euo pipefail

mkdir -p /usr/local/lib/kommex
cp -a /payload/postgres /usr/local/lib/kommex/postgres
/payload/node/bin/node -v
/usr/local/lib/kommex/postgres/bin/postgres --version

useradd --system --create-home kommex
data="$(mktemp -d)"
password="$(mktemp)"
printf 'teste\n' >"$password"
chown kommex "$data" "$password"
chmod 700 "$data" "$password"
runuser -u kommex -- /usr/local/lib/kommex/postgres/bin/initdb -D "$data" -U kommex --pwfile="$password" --auth=scram-sha-256 --encoding=UTF8 --no-locale
printf "\nlisten_addresses = 'localhost'\nport = 55432\n" >>"$data/postgresql.conf"
runuser -u kommex -- /usr/local/lib/kommex/postgres/bin/postgres -D "$data" &
pid="$!"
ready=0
for _ in $(seq 1 30); do
  if /usr/local/lib/kommex/postgres/bin/pg_isready -h 127.0.0.1 -p 55432 >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 1
done
kill "$pid" >/dev/null 2>&1 || true
wait "$pid" || true
if [[ "$ready" -ne 1 ]]; then
  echo "O Postgres do pacote não iniciou."
  exit 1
fi

cd /payload/api
/payload/node/bin/node -e 'require("argon2")'
echo "Pacote conferido."
