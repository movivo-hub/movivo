#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SECRETS_DIR="${REPO_ROOT}/secrets/desenvolvimento"

FORCE=0
for arg in "$@"; do
  case "$arg" in
    --force) FORCE=1 ;;
    --print-path) echo "$SECRETS_DIR"; exit 0 ;;
    -h|--help) sed -n '2,30p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "ERRO: argumento desconhecido '$arg'" >&2; exit 2 ;;
  esac
done

rand_token() {
  local len="${1:-40}"
  if command -v openssl >/dev/null 2>&1; then
    LC_ALL=C openssl rand -base64 256 | LC_ALL=C tr -dc 'A-Za-z0-9' | head -c "$len"
  else
    LC_ALL=C tr -dc 'A-Za-z0-9' < /dev/urandom | head -c "$len"
  fi
}

write_secret() {
  local name="$1" value="$2" path="${SECRETS_DIR}/$1"
  if [ -f "$path" ] && [ "$FORCE" -eq 0 ]; then
    echo "  = ${name} (mantido — use --force para rotacionar)"
    return 0
  fi
  printf '%s' "$value" > "$path"
  chmod 644 "$path" 2>/dev/null || true
  echo "  + ${name} (${#value} bytes)"
}

read_secret() { cat "${SECRETS_DIR}/$1"; }

write_jwt_keypair() {
  local priv="${SECRETS_DIR}/jwt_private_key" pub="${SECRETS_DIR}/jwt_public_key"
  if [ -f "$priv" ] && [ -f "$pub" ] && [ "$FORCE" -eq 0 ]; then
    echo "  = jwt_private_key/jwt_public_key (mantidos — use --force para rotacionar)"
    return 0
  fi
  if ! command -v openssl >/dev/null 2>&1; then
    echo "ERRO: openssl é necessário para gerar o par RS256 do JWT (US-1.4)." >&2
    exit 1
  fi
  openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$priv" >/dev/null 2>&1
  openssl pkey -in "$priv" -pubout -out "$pub" >/dev/null 2>&1
  chmod 644 "$priv" "$pub" 2>/dev/null || true
  echo "  + jwt_private_key + jwt_public_key (RS256, 2048 bits)"
}

mkdir -p "$SECRETS_DIR"
chmod 700 "$(dirname "$SECRETS_DIR")" 2>/dev/null || true
chmod 700 "$SECRETS_DIR" 2>/dev/null || true

echo "MOVIVO · gerando Docker Secrets locais em: ${SECRETS_DIR}"
[ "$FORCE" -eq 1 ] && echo "  (modo --force: TODOS os secrets serão rotacionados)"

write_secret "postgres_superuser_password" "$(rand_token 40)"
write_secret "postgres_app_password"       "$(rand_token 40)"
write_secret "postgres_migrator_password"  "$(rand_token 40)"
write_secret "redis_password"              "$(rand_token 48)"
write_secret "pgcrypto_key"                "$(rand_token 64)"
write_secret "evolution_postgres_password" "$(rand_token 40)"
write_secret "evolution_api_key"           "$(rand_token 40)"
write_secret "evolution_webhook_token"     "$(rand_token 48)"
write_secret "asaas_webhook_secret"        "$(rand_token 48)"
write_jwt_keypair

APP_USER="${POSTGRES_APP_USER:-movivo_app}"
MIGRATOR_USER="${POSTGRES_MIGRATOR_USER:-movivo_migrator}"
USERLIST="${SECRETS_DIR}/pgbouncer_userlist.txt"
{
  printf '"%s" "%s"\n' "$APP_USER"      "$(read_secret postgres_app_password)"
  printf '"%s" "%s"\n' "$MIGRATOR_USER" "$(read_secret postgres_migrator_password)"
} > "$USERLIST"
chmod 644 "$USERLIST" 2>/dev/null || true
echo "  + pgbouncer_userlist.txt (${APP_USER}, ${MIGRATOR_USER})"

if command -v git >/dev/null 2>&1 && git -C "$REPO_ROOT" rev-parse --git-dir >/dev/null 2>&1; then
  leaked="$(git -C "$REPO_ROOT" ls-files --cached --others --exclude-standard -- secrets/ \
            | grep -v -E '^secrets/(README\.md|\.gitkeep)$' || true)"
  if [ -n "$leaked" ]; then
    echo "ERRO CRÍTICO: arquivo de secret visível para o Git:" >&2
    echo "$leaked" >&2
    exit 1
  fi
  echo "  ✓ verificação: nenhum secret visível para o Git"
fi

missing_external=""
for key in asaas_api_key openai_api_key deepseek_api_key anthropic_api_key groq_api_key; do
  [ -s "${SECRETS_DIR}/${key}" ] || missing_external="${missing_external} ${key}"
done
if [ -n "$missing_external" ]; then
  echo "  ! chaves de terceiros ainda ausentes em secrets/desenvolvimento/:${missing_external}"
  echo "    (cole cada valor no arquivo de mesmo nome — o 'docker compose up' só sobe com todos)"
fi

python3 scripts/provision-security.py --root "$REPO_ROOT" --environment local

cat <<'EOF'

Pronto. Próximos passos:
  1. cp .env.example .env                       (raiz — perfil do Docker Compose)
  2. pnpm run infra:up                          (sobe dados + migração + API + web em Docker)
  3. (opcional) cp apps/api/.env.example apps/api/.env e apps/web/.env.example
     apps/web/.env.local — só para rodar API/web no host com hot reload (pnpm dev)

Nunca imprima, cole em chat/issue nem commite o conteúdo de secrets/.
EOF
