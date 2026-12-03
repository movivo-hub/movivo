#!/usr/bin/env bash
# Configura o repositório no GitHub: proteção da main, merge só por squash,
# environment de produção e alertas do Dependabot. Idempotente: rodar de novo
# converge para o mesmo estado.
#
# Exige `gh` autenticado com uma conta ADMIN do repositório (dona da organização
# ou com papel Admin). Conta com "write" recebe 403/404.
#
# Uso:
#   bash scripts/setup-branch-protection.sh
#   REPO=movivo-hub/movivo bash scripts/setup-branch-protection.sh
#   DRY_RUN=1 bash scripts/setup-branch-protection.sh   # só mostra o que seria aplicado
#
# Proteção da main ("Movivo - Proteção da main"):
#   - mudança entra por PR, sem exigir aprovação de outra pessoa;
#   - o check "Movivo - Resultado" do CI precisa estar verde e o PR atualizado;
#   - conversas do PR precisam estar resolvidas;
#   - merge só por squash (um commit por PR na main);
#   - ninguém apaga a main nem faz force-push;
#   - quem é Admin do repositório pode ignorar as regras quando precisar.
set -euo pipefail

REPO="${REPO:-movivo-hub/movivo}"
DRY_RUN="${DRY_RUN:-0}"
NOME_REGRA='Movivo - Proteção da main'
GITHUB_ACTIONS_APP_ID=15368
PAPEL_ADMIN=5

read -r -d '' REGRA <<JSON || true
{
  "name": "${NOME_REGRA}",
  "target": "branch",
  "enforcement": "active",
  "conditions": { "ref_name": { "include": ["~DEFAULT_BRANCH"], "exclude": [] } },
  "bypass_actors": [
    { "actor_id": ${PAPEL_ADMIN}, "actor_type": "RepositoryRole", "bypass_mode": "always" }
  ],
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    {
      "type": "pull_request",
      "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": true,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": true,
        "allowed_merge_methods": ["squash"]
      }
    },
    {
      "type": "required_status_checks",
      "parameters": {
        "strict_required_status_checks_policy": true,
        "do_not_enforce_on_create": false,
        "required_status_checks": [
          { "context": "Movivo - Resultado", "integration_id": ${GITHUB_ACTIONS_APP_ID} }
        ]
      }
    }
  ]
}
JSON

read -r -d '' REPOSITORIO <<'JSON' || true
{
  "allow_squash_merge": true,
  "allow_merge_commit": false,
  "allow_rebase_merge": false,
  "squash_merge_commit_title": "PR_TITLE",
  "squash_merge_commit_message": "BLANK",
  "delete_branch_on_merge": true,
  "allow_update_branch": true
}
JSON

read -r -d '' AMBIENTE <<'JSON' || true
{
  "deployment_branch_policy": { "protected_branches": true, "custom_branch_policies": false }
}
JSON

echo "Movivo · configuração do GitHub em ${REPO}"

if [ "$DRY_RUN" = "1" ]; then
  printf '\nRegra da main:\n%s\n\nRepositório:\n%s\n\nEnvironment production:\n%s\n' \
    "$REGRA" "$REPOSITORIO" "$AMBIENTE"
  exit 0
fi

command -v gh >/dev/null 2>&1 || { echo "ERRO: instale o GitHub CLI (gh)." >&2; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "ERRO: rode 'gh auth login' com uma conta admin." >&2; exit 1; }

admin="$(gh api "repos/${REPO}" --jq '.permissions.admin')"
if [ "$admin" != true ]; then
  echo "ERRO: a conta logada no gh não é admin de ${REPO}." >&2
  exit 1
fi

echo "$REPOSITORIO" | gh api --method PATCH "repos/${REPO}" --input - >/dev/null
echo "  ✓ merge só por squash e branch apagada depois do merge"

id="$(gh api "repos/${REPO}/rulesets" --jq ".[] | select(.name == \"${NOME_REGRA}\") | .id")"
if [ -n "$id" ]; then
  echo "$REGRA" | gh api --method PUT "repos/${REPO}/rulesets/${id}" --input - >/dev/null
else
  echo "$REGRA" | gh api --method POST "repos/${REPO}/rulesets" --input - >/dev/null
fi
echo "  ✓ ${NOME_REGRA}"

echo "$AMBIENTE" | gh api --method PUT "repos/${REPO}/environments/production" --input - >/dev/null
echo "  ✓ environment production (só a main faz deploy)"

gh api --method PUT "repos/${REPO}/vulnerability-alerts" >/dev/null
gh api --method PUT "repos/${REPO}/automated-security-fixes" >/dev/null
echo "  ✓ alertas e correções de segurança do Dependabot"

echo "Confira em https://github.com/${REPO}/settings/rules"
