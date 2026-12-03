#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1

read_secret() {
  local path="secrets/desenvolvimento/$1"
  if [ ! -s "$path" ]; then
    echo "ERRO: secret '$path' ausente ou vazio. Rode: pnpm run infra:secrets" >&2
    exit 1
  fi
  tr -d '\r\n' < "$path"
}

case "${1:-help}" in
  psql)
    exec docker compose exec -e PGSSLMODE=verify-full -e PGSSLROOTCERT=/run/secrets/internal_ca -e PGPASSWORD="$(read_secret postgres_app_password)" \
      pgbouncer psql -h 127.0.0.1 -p 5433 -U movivo_app -d movivo "${@:2}"
    ;;

  psql-admin)
    exec docker compose exec -e PGSSLMODE=verify-full -e PGSSLROOTCERT=/run/secrets/internal_ca -e PGPASSWORD="$(read_secret postgres_migrator_password)" \
      postgres psql -h 127.0.0.1 -p 5432 -U movivo_migrator -d movivo "${@:2}"
    ;;

  pools)
    exec docker compose exec -e PGSSLMODE=verify-full -e PGSSLROOTCERT=/run/secrets/internal_ca -e PGPASSWORD="$(read_secret postgres_migrator_password)" \
      pgbouncer psql -h 127.0.0.1 -p 5433 -U movivo_migrator -d pgbouncer -c 'SHOW POOLS;'
    ;;

  stats)
    exec docker compose exec -e PGSSLMODE=verify-full -e PGSSLROOTCERT=/run/secrets/internal_ca -e PGPASSWORD="$(read_secret postgres_migrator_password)" \
      pgbouncer psql -h 127.0.0.1 -p 5433 -U movivo_migrator -d pgbouncer -c 'SHOW STATS;'
    ;;

  redis-cli)
    exec docker compose exec redis-master sh -c \
      'REDISCLI_AUTH="$(cat /run/secrets/redis_password)" redis-cli --tls --cacert /run/secrets/internal_ca --sni localhost'
    ;;

  sentinel)
    exec docker compose exec -T redis-sentinel sh -c \
      'REDISCLI_AUTH="$(cat /run/secrets/redis_password)" redis-cli --tls --cacert /run/secrets/internal_ca --sni localhost -p 26379 sentinel master movivo-master'
    ;;

  knowledge-status)
    key_prefix="${REDIS_KEY_PREFIX:-}"
    if [ -z "$key_prefix" ] && [ -f .env ]; then
      key_prefix="$(awk -F= '$1 == "REDIS_KEY_PREFIX" { value=$2 } END { print value }' .env)"
    fi
    key_prefix="${key_prefix:-movivo}:bull"
    exec docker compose exec -T -e MOVIVO_KB_QUEUE_KEY="$key_prefix:knowledge-processing" \
      -e MOVIVO_DLQ_KEY="$key_prefix:dead-letter" redis-master sh -c '
        set -eu
        redis() {
          REDISCLI_AUTH="$(cat /run/secrets/redis_password)" redis-cli --tls --cacert /run/secrets/internal_ca --sni localhost --raw "$@"
        }
        count_key() {
          kind="$(redis TYPE "$1")"
          case "$kind" in
            list) redis LLEN "$1" ;;
            zset) redis ZCARD "$1" ;;
            set) redis SCARD "$1" ;;
            none) printf "0\n" ;;
            *) printf "n/a\n" ;;
          esac
        }
        printf "queue\tstate\tcount\n"
        for state in wait active delayed failed paused; do
          printf "knowledge-processing\t%s\t%s\n" "$state" "$(count_key "$MOVIVO_KB_QUEUE_KEY:$state")"
        done
        for state in wait active delayed failed; do
          printf "dead-letter\t%s\t%s\n" "$state" "$(count_key "$MOVIVO_DLQ_KEY:$state")"
        done
      '
    ;;

  *)
    cat <<'EOF'
MOVIVO — scripts/infra.sh

  psql         psql como movivo_app VIA PGBOUNCER (5433) — o caminho da aplicação
  psql-admin   psql como movivo_migrator DIRETO na 5432 — só migração/DDL
  pools        SHOW POOLS no console admin do PgBouncer
  stats        SHOW STATS no console admin do PgBouncer
  redis-cli    redis-cli autenticado no master
  sentinel     estado do master conforme o Sentinel
  knowledge-status  contadores (sem payload) da ingestão e DLQ

Ciclo de vida do stack: pnpm run infra:up | infra:down | infra:reset | infra:verify
EOF
    ;;
esac
