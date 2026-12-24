import { describe, expect, it } from 'vitest';

import {
  buildAiForbiddenTopicsImmutabilitySql,
  buildFaqEntriesImmutabilitySql,
  buildAiGuardrailRulesImmutabilitySql,
  buildKnowledgeDocumentsSecuritySql,
  buildRlsPoliciesSql,
  RLS_TENANT_TABLES,
} from './security-policies';

describe('buildAiForbiddenTopicsImmutabilitySql', () => {
  const sql = buildAiForbiddenTopicsImmutabilitySql('movivo_app');

  it('impede UPDATE, DELETE e TRUNCATE na trilha de temas proibidos', () => {
    expect(sql).toContain('BEFORE UPDATE OR DELETE ON public.ai_forbidden_topics');
    expect(sql).toContain('BEFORE TRUNCATE ON public.ai_forbidden_topics');
    expect(sql).toContain('REVOKE UPDATE, DELETE, TRUNCATE ON public.ai_forbidden_topics');
    expect(sql).toContain('GRANT SELECT, INSERT ON public.ai_forbidden_topics');
  });
});

describe('buildKnowledgeDocumentsSecuritySql', () => {
  const sql = buildKnowledgeDocumentsSecuritySql('movivo_app');

  it('aceita revisão aprovada por ADMIN ou profissional CREF ativo', () => {
    expect(sql).toContain("reviewer.role = 'ADMIN'");
    expect(sql).toContain("reviewer.role = 'PROFESSIONAL' AND reviewer.council_active = true");
  });
});

describe('buildRlsPoliciesSql', () => {
  const sql = buildRlsPoliciesSql();

  it('cobre exatamente as tabelas de titular', () => {
    expect(RLS_TENANT_TABLES).toEqual([
      'users',
      'staff',
      'consents',
      'anamnesis_sessions',
      'anamnesis_session_photos',
      'auth_sessions',
      'subscriptions',
      'subscription_cancellation_feedbacks',
      'conversations',
      'audit_logs',
      'access_link_tokens',
      'training_access_tokens',
      'user_status_transitions',
      'payments',
      'student_profiles',
      'student_health_records',
      'student_goals',
      'goal_milestones',
      'goal_tasks',
      'student_constraints',
      'student_preferences',
      'student_observations',
      'student_state_snapshots',
      'training_plans',
      'plan_sessions',
      'scheduled_sessions',
      'session_executions',
      'execution_sets',
      'execution_metrics',
      'nutrition_plans',
      'food_logs',
      'daily_check_ins',
      'student_memories',
      'conversation_summaries',
      'student_reports',
      'student_day_digests',
      'session_snapshots',
      'student_commitments',
      'agent_outreaches',
      'message_quality_reviews',
      'cycle_reassessments',
      'cycle_reassessment_photos',
      'body_measurements',
      'body_photos',
      'body_assessments',
      'check_ins',
      'weekly_reviews',
      'medical_exams',
      'wearable_connections',
      'student_races',
      'race_fueling_protocols',
      'fueling_trials',
      'coaching_proposals',
      'coaching_decisions',
      'decision_executions',
      'safety_events',
      'exception_cases',
      'domain_events',
      'model_runs',
      'protocol_guidances',
    ]);
  });

  it('ativa ENABLE e FORCE ROW LEVEL SECURITY em toda tabela', () => {
    for (const table of RLS_TENANT_TABLES) {
      expect(sql).toContain(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY;`);
      expect(sql).toContain(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY;`);
    }
  });

  it('lê os GUCs sempre via nullif — vazio conta como ausente (fix de pooling)', () => {
    expect(sql).toContain("nullif(current_setting('app.current_user_id', true), '')");
    expect(sql).toContain("nullif(current_setting('app.current_role', true), '')");
    expect(sql).not.toMatch(/[^(]current_setting\('app\.current_user_id', true\)(?!, '')/);
  });

  it('cadastro de alunos e staff exige SYSTEM/ADMIN, nunca contexto ausente ou autocadastro', () => {
    for (const table of ['users', 'staff']) {
      const insert = sql
        .split(';')
        .find((statement) => statement.includes(`CREATE POLICY "${table}_rls_insert"`));
      expect(insert).toContain("= 'SYSTEM'");
      expect(insert).toContain("= 'ADMIN'");
      expect(insert).not.toContain('IS NULL');
      expect(insert).not.toContain('current_user_id');
    }
  });

  it('escrita de registros filhos exige o mesmo titular do recurso-pai', () => {
    for (const [table, parent, column] of [
      ['payments', 'subscriptions', 'subscription_id'],
      ['goal_milestones', 'student_goals', 'goal_id'],
      ['goal_tasks', 'student_goals', 'goal_id'],
      ['plan_sessions', 'training_plans', 'plan_id'],
      ['scheduled_sessions', 'training_plans', 'plan_id'],
      ['scheduled_sessions', 'plan_sessions', 'plan_session_id'],
      ['execution_sets', 'session_executions', 'execution_id'],
      ['execution_metrics', 'session_executions', 'execution_id'],
      ['coaching_decisions', 'coaching_proposals', 'proposal_id'],
      ['decision_executions', 'coaching_decisions', 'decision_id'],
    ]) {
      for (const operation of ['insert', 'update']) {
        const policy = sql
          .split(';')
          .find((statement) => statement.includes(`CREATE POLICY "${table}_rls_${operation}"`));
        expect(policy).toContain(`FROM "${parent}" owner`);
        expect(policy).toContain(`owner.id = "${table}"."${column}"`);
        expect(policy).toContain(`owner.user_id = "${table}"."user_id"`);
      }
    }
  });

  it('consents é append-only: NÃO gera policy de DELETE', () => {
    expect(sql).not.toContain('CREATE POLICY "consents_rls_delete"');
    expect(sql).toContain('CREATE POLICY "auth_sessions_rls_delete"');
    const consentSelect = sql
      .split(';')
      .find((statement) => statement.includes('CREATE POLICY "consents_rls_select"'));
    expect(consentSelect).not.toContain("= 'PROFESSIONAL'");
    expect(consentSelect).toContain("= 'SYSTEM'");
    expect(consentSelect).toContain("= 'ADMIN'");
  });

  it('retira titulares sem consentimento vigente de todo acesso profissional operacional', () => {
    const usersSelect = sql
      .split(';')
      .find((statement) => statement.includes('CREATE POLICY "users_rls_select"'));
    expect(usersSelect).toContain('public.has_active_health_consent("users"."id")');
    const plansUpdate = sql
      .split(';')
      .find((statement) => statement.includes('CREATE POLICY "training_plans_rls_update"'));
    expect(plansUpdate).toContain('public.has_active_health_consent("training_plans"."user_id")');
  });

  it('acesso profissional depende só do papel e do consentimento de saúde', () => {
    const plansSelect = sql
      .split(';')
      .find((statement) => statement.includes('CREATE POLICY "training_plans_rls_select"'));
    expect(plansSelect).toContain("= 'PROFESSIONAL' AND public.has_active_health_consent");
    expect(sql).not.toContain('professional_assignments');
  });

  it('lookup anônimo exige token e consentimentos exigem sessão conhecida', () => {
    const sessionRead = sql
      .split(';')
      .find((statement) => statement.includes('CREATE POLICY "anamnesis_sessions_rls_select"'));
    expect(sessionRead).toContain("current_setting('app.current_anamnesis_token', true)");
    expect(sessionRead).not.toContain("current_anamnesis_session_id', true), '') IS NULL");
    const consentRead = sql
      .split(';')
      .find((statement) => statement.includes('CREATE POLICY "consents_rls_select"'));
    expect(consentRead).toContain("current_setting('app.current_anamnesis_session_id', true)");
    expect(consentRead).not.toContain('current_anamnesis_token');
    expect(consentRead).not.toContain("current_anamnesis_session_id', true), '') IS NULL");
  });

  it('admin só grava auditoria em nome do próprio ator autenticado', () => {
    const policy = sql
      .split(';')
      .findLast((statement) => statement.includes('CREATE POLICY "audit_logs_rls_insert"'));
    expect(policy).toContain(
      "actor_id::text = nullif(current_setting('app.current_user_id', true), '') AND nullif(current_setting('app.current_role', true), '') = 'ADMIN'",
    );
    expect(policy).not.toMatch(/OR nullif\(current_setting\('app\.current_role'.*\) = 'ADMIN'\)$/);
  });
});

describe('buildFaqEntriesImmutabilitySql', () => {
  const sql = buildFaqEntriesImmutabilitySql('movivo_app');

  it('combina trigger 55000 com revogação das mutações destrutivas', () => {
    expect(sql).toContain("RAISE EXCEPTION 'faq_entries is append-only' USING ERRCODE = '55000'");
    expect(sql).toContain('BEFORE UPDATE OR DELETE ON public.faq_entries');
    expect(sql).toContain('BEFORE TRUNCATE ON public.faq_entries');
    expect(sql).toContain('REVOKE UPDATE, DELETE, TRUNCATE ON public.faq_entries FROM movivo_app');
    expect(sql).toContain('GRANT SELECT, INSERT ON public.faq_entries TO movivo_app');
  });
});

describe('buildAiGuardrailRulesImmutabilitySql', () => {
  const sql = buildAiGuardrailRulesImmutabilitySql('movivo_app');

  it('combina trigger 55000 e revogação da role de runtime', () => {
    expect(sql).toContain(
      "RAISE EXCEPTION 'ai_guardrail_rules is append-only' USING ERRCODE = '55000'",
    );
    expect(sql).toContain('BEFORE UPDATE OR DELETE ON public.ai_guardrail_rules');
    expect(sql).toContain(
      'REVOKE UPDATE, DELETE, TRUNCATE ON public.ai_guardrail_rules FROM movivo_app',
    );
  });
});
