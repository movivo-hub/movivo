import { Injectable } from '@nestjs/common';
import type { PrivacyControl, PrivacyOverviewResponse } from '@movivo/shared';
import { sql } from 'drizzle-orm';

import { HealthCipherService } from '../../../core/database/health-cipher.service';
import { TenantDatabase } from '../../../core/database/tenant-database.service';

const TIMEZONE = 'America/Sao_Paulo' as const;

export const SENSITIVE_ACTIONS = [
  'HEALTH_DATA_VIEWED',
  'STUDENT_DETAIL_VIEWED_WITH_HEALTH',
  'STUDENT_EVOLUTION_VIEWED',
  'exception.anamnesis_viewed',
  'company_document.download',
  'system.secret.set',
  'system.secret.remove',
  'AUTH_STEP_UP_GRANTED',
  'AUTH_STEP_UP_FAILED',
  'AUTH_MFA_FAILED',
  'AUTH_LOGIN_FAILED',
  'staff.invite',
  'staff.role',
  'staff.activate',
  'staff.deactivate',
  'staff.mfa.reset',
  'staff.sessions.revoke',
  'AUDIT_LOG_VIEWED',
] as const;

type Row = Record<string, unknown>;

@Injectable()
export class PrivacyOverviewService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly cipher: HealthCipherService,
  ) {}

  async overview(): Promise<PrivacyOverviewResponse> {
    const cipherOk = await this.cipherRoundTrip();
    const data = await this.db.runAsSystem(async (tx) => {
      const run = async (query: ReturnType<typeof sql>) =>
        (await tx.execute(query)) as unknown as Row[];
      const [consents, reads, byActor, bulk, subjects, triggers, rls, secrets, staffMfa, events] =
        await Promise.all([
          run(sql`
            SELECT consent_type::text AS type,
              count(*) FILTER (WHERE accepted AND revoked_at IS NULL)::int AS active,
              count(*) FILTER (WHERE revoked_at IS NOT NULL)::int AS revoked
            FROM consents GROUP BY consent_type ORDER BY consent_type`),
          run(sql`
            SELECT
              count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS last7d,
              count(*) FILTER (WHERE created_at >= now() - interval '30 days')::int AS last30d
            FROM audit_logs WHERE action = 'HEALTH_DATA_VIEWED'`),
          run(sql`
            SELECT coalesce(s.name, 'Conta removida') AS name, count(*)::int AS total
            FROM audit_logs a LEFT JOIN staff s ON s.id = a.actor_id
            WHERE a.action = 'HEALTH_DATA_VIEWED' AND a.created_at >= now() - interval '7 days'
            GROUP BY 1 ORDER BY total DESC LIMIT 6`),
          run(sql`
            SELECT count(*)::int AS total FROM audit_logs
            WHERE action LIKE '%LIST_VIEWED' AND created_at >= now() - interval '7 days'`),
          run(sql`
            SELECT count(*)::int AS total,
              count(*) FILTER (WHERE anonymized_at IS NOT NULL)::int AS anonymized
            FROM users`),
          run(sql`
            SELECT count(*)::int AS total FROM pg_trigger
            WHERE tgrelid = 'public.audit_logs'::regclass
              AND tgname IN ('trg_audit_logs_chain', 'trg_audit_logs_immutable')
              AND tgenabled <> 'D'`),
          run(sql`
            SELECT count(*) FILTER (WHERE c.relrowsecurity AND c.relforcerowsecurity)::int AS forced
            FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind = 'r'`),
          run(sql`
            SELECT count(*)::int AS total FROM pg_constraint
            WHERE conrelid = to_regclass('public.system_secrets') AND contype = 'c'`),
          run(sql`
            SELECT count(*) FILTER (WHERE status = 'ACTIVE')::int AS active,
              count(*) FILTER (WHERE status = 'ACTIVE' AND mfa_enabled_at IS NULL)::int AS without_mfa
            FROM staff`),
          run(sql`
            SELECT a.id, a.action, a.entity_type, a.created_at, s.name AS actor_name
            FROM audit_logs a LEFT JOIN staff s ON s.id = a.actor_id
            WHERE a.action IN (${sql.join(
              SENSITIVE_ACTIONS.map((action) => sql`${action}`),
              sql`, `,
            )})
            ORDER BY a.created_at DESC, a.id DESC LIMIT 25`),
        ]);

      const num = (row: Row | undefined, key: string) => Number(row?.[key] ?? 0);
      const withoutMfa = num(staffMfa[0], 'without_mfa');
      const controls: PrivacyControl[] = [
        {
          key: 'audit-immutable',
          label: 'Trilha de auditoria imutável',
          ok: num(triggers[0], 'total') === 2,
          detail:
            num(triggers[0], 'total') === 2
              ? 'Gatilhos de hash encadeado e de bloqueio de alteração ativos.'
              : 'Faltam gatilhos da trilha: alterações deixariam de ser bloqueadas.',
        },
        {
          key: 'rls',
          label: 'Isolamento por linha (RLS)',
          ok: num(rls[0], 'forced') > 0,
          detail: `${num(rls[0], 'forced')} tabela(s) com RLS ativo e forçado.`,
        },
        {
          key: 'health-cipher',
          label: 'Cifra dos dados de saúde',
          ok: cipherOk,
          detail: cipherOk
            ? 'Cifrar e decifrar funcionando com a chave atual.'
            : 'Falha ao cifrar/decifrar: dados de saúde novos não seriam gravados.',
        },
        {
          key: 'secrets',
          label: 'Chaves do sistema cifradas',
          ok: num(secrets[0], 'total') > 0,
          detail:
            num(secrets[0], 'total') > 0
              ? 'O banco só aceita chaves cifradas e nenhuma volta para a tela.'
              : 'Tabela de chaves sem a trava de cifra.',
        },
        {
          key: 'staff-mfa',
          label: 'Autenticador na equipe',
          ok: withoutMfa === 0,
          detail:
            withoutMfa === 0
              ? num(staffMfa[0], 'active') === 1
                ? 'A única conta ativa usa autenticador.'
                : `Todas as ${num(staffMfa[0], 'active')} contas ativas usam autenticador.`
              : `${withoutMfa} conta(s) ativa(s) ainda sem autenticador.`,
        },
      ];

      return {
        consents: consents.map((row) => ({
          type: String(row.type),
          active: num(row, 'active'),
          revoked: num(row, 'revoked'),
        })),
        healthReads: {
          last7d: num(reads[0], 'last7d'),
          last30d: num(reads[0], 'last30d'),
          byActor: byActor.map((row) => ({ name: String(row.name), total: num(row, 'total') })),
        },
        bulkViews7d: num(bulk[0], 'total'),
        subjects: { total: num(subjects[0], 'total'), anonymized: num(subjects[0], 'anonymized') },
        controls,
        sensitiveEvents: events.map((row) => ({
          id: Number(row.id),
          action: String(row.action),
          actorName: (row.actor_name as string | null) ?? null,
          entityType: String(row.entity_type),
          createdAt: new Date(row.created_at as string).toISOString(),
        })),
      };
    });
    return {
      data,
      meta: { generatedAt: new Date().toISOString(), timezone: TIMEZONE, dataQuality: [] },
    };
  }

  private async cipherRoundTrip(): Promise<boolean> {
    try {
      const sealed = await this.cipher.encryptText('movivo-privacy-check');
      return (await this.cipher.decryptText(sealed)) === 'movivo-privacy-check';
    } catch {
      return false;
    }
  }
}
