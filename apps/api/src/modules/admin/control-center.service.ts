import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  createWhatsappInstanceSchema,
  type ControlCenterIntegrationResponse,
  attributionLabel,
  canonicalChannel,
  UNMAPPED_CHANNEL,
  ATTRIBUTION_WINDOW_DAYS,
  MATURE_COHORT_MONTHS,
  LTV_TO_CAC_TARGET,
  PAYBACK_TARGET_MONTHS,
  type AcquisitionChannel,
  type ChannelEconomics,
  type CampaignEconomics,
  type ControlCenterCampaignsResponse,
  type ChannelSignal,
  DECLARED_GOAL_LABELS,
  PRIMARY_GOAL_LABELS,
  SESSION_MODALITY_LABELS,
  TRAINING_LOCATION_LABELS,
  type MarketingSegmentDimension,
  ControlCenterCapability as Capability,
  type ExpenseCategory,
  type ControlCenterEntryCohort,
  type ControlCenterFinanceResponse,
  type ControlCenterMarketingResponse,
  type ControlCenterMetric,
  type ControlCenterTrialConversion,
  type ControlCenterNorthStar,
  type ControlCenterOverviewResponse,
  type ControlCenterPillarSignal,
  type ControlCenterPillarSummary,
  type ControlCenterStudentDetailResponse,
  type ControlCenterStudentsResponse,
  type ControlCenterSystemResponse,
  type ControlCenterTimelineEvent,
  type ControlCenterComplianceResponse,
} from '@movivo/shared';
import {
  and,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  sql,
  type SQL,
  type SQLWrapper,
} from 'drizzle-orm';

import { DatabaseHealthService } from '../../core/database';
import {
  adSpend,
  modelRuns,
  anamnesisSessions,
  auditLogs,
  checkIns,
  coachingDecisions,
  coachingProposals,
  consents,
  conversations,
  exceptionCases,
  expenses,
  nutritionPlans,
  payments,
  scheduledSessions,
  sessionExecutions,
  studentGoals,
  studentProfiles,
  trainingPlans,
  subscriptions,
  users,
  userStatusTransitions,
  weeklyReviews,
} from '../../core/database/schema';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../core/database/tenant-database.service';
import { RedisHealthService } from '../../core/redis';
import { strictSafeParse } from '../../core/validation/strict-input';
import { roleHasCapabilities } from '../auth/capabilities';
import type { AuthenticatedUser } from '../auth/jwt.strategy';
import {
  EVOLUTION_TRANSPORT,
  latestEvolutionRelease,
  type EvolutionTransport,
} from '../whatsapp/evolution-transport';
import { AuditService } from './audit.service';
import { assessChurnRisk, CHURN_RISK_THRESHOLDS } from './churn-risk';
import { summarizeCostDistribution } from './cost-distribution';
import { buildFinancialProjection } from './financial-projection';
import { readStudentPhotoAssessments } from './student-photo-assessment.reader';

const TIMEZONE = 'America/Sao_Paulo' as const;
const MINIMUM_SEGMENT_SIZE = 10;
const NORTH_STAR_WINDOW_DAYS = 30;
const NORTH_STAR_TARGET = 8;
const RENEWAL_HORIZON_DAYS = 90;
const AT_RISK_WINDOW_DAYS = 30;
const RISK_SILENCE_DAYS = 14;
const AI_COST_WINDOW_DAYS = 30;

const PLAN_MONTHS: Record<string, number> = {
  MONTHLY: 1,
  QUARTERLY: 3,
  SEMIANNUAL: 6,
  ANNUAL: 12,
};

const WHATSAPP_PROBE_TIMEOUT_MS = 3000;
const INSIGHT_WINDOW_DAYS = 30;
const DAY_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const ANAMNESIS_FUNNEL_STEPS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
const ANAMNESIS_STEP_TITLES: Readonly<Record<number, string>> = {
  1: 'Cadastro',
  2: 'Objetivos',
  3: 'Treino com a MOVIVO',
  4: 'Sua semana',
  5: 'Preferências e saúde geral',
  6: 'Dores e limitações',
  7: 'Alimentação',
  8: 'Corpo',
  9: 'PAR-Q',
};

const SEGMENT_DIMENSIONS: readonly MarketingSegmentDimension[] = [
  'PRIMARY_GOAL',
  'MODALITY',
  'TRAINING_LOCATION',
  'PREFERRED_PERIOD',
  'AGE_BAND',
  'BIOLOGICAL_SEX',
];
const SEGMENT_LABELS: Readonly<
  Record<MarketingSegmentDimension, Readonly<Record<string, string>>>
> = {
  PRIMARY_GOAL: { ...PRIMARY_GOAL_LABELS, ...DECLARED_GOAL_LABELS },
  MODALITY: SESSION_MODALITY_LABELS,
  TRAINING_LOCATION: {
    ...TRAINING_LOCATION_LABELS,
    TRACK: 'Pista ou rua',
    HYROX_GYM: 'Box de HYROX',
  },
  PREFERRED_PERIOD: {
    MORNING: 'Manhã',
    AFTERNOON: 'Tarde',
    EVENING: 'Noite',
    NIGHT: 'Noite',
    ANY: 'Qualquer horário',
    VARIES: 'Qualquer horário',
  },
  AGE_BAND: {
    '18-24': '18 a 24 anos',
    '25-34': '25 a 34 anos',
    '35-44': '35 a 44 anos',
    '45-54': '45 a 54 anos',
    '55+': '55 anos ou mais',
  },
  BIOLOGICAL_SEX: { MALE: 'Masculino', FEMALE: 'Feminino' },
};

const STUDENT_TIMELINE_DAYS = 180;

const OVERVIEW_ATTENTION_THRESHOLDS = {
  financeAtRiskBrl: 300,
  marketingMinCompletionPercent: 40,
  aiMaxBlockedPercent: 5,
  marketingMaxChannelCacBrl: 117,
} as const;

type MetricUnit = ControlCenterMetric['unit'];

@Injectable()
export class ControlCenterService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly databaseHealth: DatabaseHealthService,
    private readonly redisHealth: RedisHealthService,
    private readonly audit: AuditService,
    @Inject(EVOLUTION_TRANSPORT) private readonly evolution: EvolutionTransport,
  ) {}

  async overview(
    actor: AuthenticatedUser,
    preloadedSystem?: Promise<ControlCenterSystemResponse>,
  ): Promise<ControlCenterOverviewResponse> {
    const pillars: ControlCenterOverviewResponse['data']['pillars'] = [];
    let systemSnapshot: Promise<ControlCenterSystemResponse> | null = preloadedSystem ?? null;
    const system = () => (systemSnapshot ??= this.system());

    if (roleHasCapabilities(actor.role, [Capability.STUDENTS_READ])) {
      pillars.push(await this.studentsPillarSummary(actor));
    }
    if (roleHasCapabilities(actor.role, [Capability.FINANCE_READ])) {
      pillars.push(await this.financePillarSummary());
    }
    if (roleHasCapabilities(actor.role, [Capability.MARKETING_READ])) {
      pillars.push(await this.marketingPillarSummary());
    }
    if (roleHasCapabilities(actor.role, [Capability.AI_CONFIG_READ])) {
      pillars.push(await this.aiPillarSummary(await system()));
    }
    if (roleHasCapabilities(actor.role, [Capability.SYSTEM_READ])) {
      pillars.push(await this.systemPillarSummary(await system()));
    }

    return this.envelope({ pillars }, [
      'Cada linha reaproveita o número que o próprio pilar de destino já exibe, nunca um cálculo paralelo.',
      'Um pilar sem a capability do papel não é calculado no servidor, não só escondido na tela.',
    ]);
  }

  private async studentsPillarSummary(
    actor: AuthenticatedUser,
  ): Promise<ControlCenterPillarSummary> {
    const students = await this.students(actor);
    const atRisk = students.data.students.filter((student) => student.churnRisk.score > 0).length;

    let criticalAlerts = 0;
    if (roleHasCapabilities(actor.role, [Capability.STUDENTS_HEALTH_READ])) {
      const [alerts] = await this.db.runAsSystem((tx) =>
        tx
          .select({
            total: sql<number>`(
            count(*) filter (where ${exceptionCases.status} <> 'RESOLVED' and ${exceptionCases.kind} = 'SAFETY')
            + (select count(*) from ${anamnesisSessions}
               where ${anamnesisSessions.parqState} = 'BLOQUEADO_AGUARDANDO_CLEARANCE')
          )::int`,
          })
          .from(exceptionCases),
      );
      criticalAlerts = alerts?.total ?? 0;
    }

    const state: ControlCenterPillarSummary['state'] =
      criticalAlerts > 0 ? 'CRITICAL' : atRisk > 0 ? 'ATTENTION' : 'OK';
    const reason =
      criticalAlerts > 0
        ? `${criticalAlerts} alerta(s) de segurança ou PAR-Q bloqueado aguardando decisão humana.`
        : atRisk > 0
          ? `${atRisk} aluno(s) com sinal de risco de cancelamento.`
          : null;

    return {
      pillar: 'STUDENTS',
      label: 'Alunos',
      state,
      href: '/dashboard/alunos',
      headline: {
        label: `Treinos nos primeiros ${NORTH_STAR_WINDOW_DAYS} dias pagos (meta ≥${NORTH_STAR_TARGET})`,
        metric: students.data.northStar.averageCompletions,
      },
      details: [
        {
          label: 'Taxa de reporte de treino',
          metric: students.data.northStar.reportingRate,
        },
        {
          label: 'Em risco de cancelamento',
          metric: this.metric(
            atRisk,
            'COUNT',
            'AVAILABLE',
            'Alunos com ao menos um sinal de risco comercial (silêncio, check-in sem resposta ou renovação próxima).',
          ),
        },
        ...(roleHasCapabilities(actor.role, [Capability.STUDENTS_HEALTH_READ])
          ? [
              {
                label: 'Alertas de segurança e PAR-Q bloqueado',
                metric: this.metric(
                  criticalAlerts,
                  'COUNT',
                  'AVAILABLE' as const,
                  'Casos de segurança abertos na fila de exceções mais PAR-Q bloqueado aguardando liberação humana.',
                ),
              },
            ]
          : []),
      ],
      signals: [],
      reason,
    };
  }

  private async financePillarSummary(): Promise<ControlCenterPillarSummary> {
    const finance = await this.finance();
    const atRisk = finance.data.revenueAtRisk30d.value ?? 0;
    const attention = atRisk > OVERVIEW_ATTENTION_THRESHOLDS.financeAtRiskBrl;

    return {
      pillar: 'FINANCE',
      label: 'Financeiro',
      state: attention ? 'ATTENTION' : 'OK',
      href: '/dashboard/financeiro',
      headline: { label: 'MRR contratado', metric: finance.data.contractedMrr },
      details: [
        { label: 'Receita em risco (30 dias)', metric: finance.data.revenueAtRisk30d },
        { label: 'Inadimplência', metric: finance.data.delinquencyRate },
      ],
      signals: [],
      reason: attention
        ? `Receita em risco nos próximos 30 dias acima de R$ ${OVERVIEW_ATTENTION_THRESHOLDS.financeAtRiskBrl}.`
        : null,
    };
  }

  private async marketingPillarSummary(): Promise<ControlCenterPillarSummary> {
    const marketing = await this.marketing();
    const started = marketing.data.funnel.formStarted.value ?? 0;
    const submitted = marketing.data.funnel.formSubmitted.value ?? 0;
    const completionRate = started > 0 ? (submitted / started) * 100 : null;
    const trial = marketing.data.trialConversion;
    const mainChannel = marketing.data.channelEconomics.reduce<ChannelEconomics | null>(
      (best, row) => (best === null || row.students > best.students ? row : best),
      null,
    );
    const cacAttention =
      mainChannel !== null &&
      mainChannel.cac.value !== null &&
      mainChannel.cac.value > OVERVIEW_ATTENTION_THRESHOLDS.marketingMaxChannelCacBrl;
    const attention =
      cacAttention ||
      (completionRate !== null &&
        completionRate < OVERVIEW_ATTENTION_THRESHOLDS.marketingMinCompletionPercent);

    return {
      pillar: 'MARKETING',
      label: 'Marketing',
      state: attention ? 'ATTENTION' : 'OK',
      href: '/dashboard/analytics',
      headline: { label: 'Cadastros iniciados', metric: marketing.data.funnel.formStarted },
      details: [
        {
          label: 'Taxa de conclusão da anamnese',
          metric:
            completionRate === null
              ? this.unavailable(
                  'PERCENT',
                  'Sem cadastros iniciados no período para calcular taxa.',
                )
              : this.metric(
                  completionRate,
                  'PERCENT',
                  'AVAILABLE',
                  'Formulários enviados sobre formulários iniciados.',
                ),
        },
        {
          label: 'Conversão do trial',
          metric:
            trial.status === 'AVAILABLE' && trial.conversionRatePercent !== null
              ? this.metric(
                  trial.conversionRatePercent,
                  'PERCENT',
                  'AVAILABLE',
                  'Entradas em trial que viraram assinatura ativa, dentro da janela de atribuição.',
                )
              : this.unavailable(
                  'PERCENT',
                  trial.reason ?? 'Sem entradas em trial suficientes para publicar a taxa.',
                ),
        },
        {
          label:
            mainChannel === null
              ? 'CAC do canal principal'
              : `CAC do canal principal (${mainChannel.channel})`,
          metric:
            mainChannel === null
              ? this.unavailable(
                  'BRL',
                  'Nenhum canal de origem atingiu o mínimo de cadastros para ser publicado.',
                )
              : mainChannel.cac,
        },
      ],
      signals: [],
      reason: cacAttention
        ? `CAC do canal principal acima de R$ ${OVERVIEW_ATTENTION_THRESHOLDS.marketingMaxChannelCacBrl}, o teto que a meta LTV/CAC ≥ ${LTV_TO_CAC_TARGET} admite.`
        : attention
          ? `Taxa de conclusão da anamnese abaixo de ${OVERVIEW_ATTENTION_THRESHOLDS.marketingMinCompletionPercent}%.`
          : null,
    };
  }

  private async aiPillarSummary(
    system: ControlCenterSystemResponse,
  ): Promise<ControlCenterPillarSummary> {
    const since = new Date(Date.now() - INSIGHT_WINDOW_DAYS * 86_400_000);
    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .select({
          blocked: sql<number>`count(*) filter (where ${conversations.validationPassed} = false)::int`,
          validated: sql<number>`count(*) filter (where ${conversations.validationPassed} is not null)::int`,
        })
        .from(conversations)
        .where(gte(conversations.createdAt, since)),
    );
    const blockedRate = this.blockedRate(row?.blocked ?? 0, row?.validated ?? 0);
    const blockedAttention =
      blockedRate.value !== null &&
      blockedRate.value > OVERVIEW_ATTENTION_THRESHOLDS.aiMaxBlockedPercent;

    const failedCalls = system.data.aiFailures.value ?? 0;

    return {
      pillar: 'AI',
      label: 'IA',
      state: blockedAttention || failedCalls > 0 ? 'ATTENTION' : 'OK',
      href: '/dashboard/ia/agentes',
      headline: { label: 'Resposta retida pela validação', metric: blockedRate },
      details: [
        { label: 'Resposta no WhatsApp (p95)', metric: system.data.whatsappLatency.p95 },
        {
          label: `Chamadas de IA com falha (${INSIGHT_WINDOW_DAYS} dias)`,
          metric: this.metric(
            failedCalls,
            'COUNT',
            'AVAILABLE',
            'Chamadas de modelo em que todas as rotas do nível falharam.',
          ),
        },
      ],
      signals: [],
      reason: blockedAttention
        ? `Taxa de resposta retida pela validação acima de ${OVERVIEW_ATTENTION_THRESHOLDS.aiMaxBlockedPercent}%.`
        : failedCalls > 0
          ? `${failedCalls} chamada(s) de IA falharam em todas as rotas: confira créditos e chaves dos fornecedores.`
          : null,
    };
  }

  private async whatsappSignal(): Promise<ControlCenterPillarSignal> {
    const label = 'WhatsApp';
    if (!this.evolution.hasCredentials()) {
      return { label, state: 'ATTENTION', text: 'Não configurado' };
    }
    const unreadable: ControlCenterPillarSignal = {
      label,
      state: 'ATTENTION',
      text: 'Não foi possível consultar a conexão',
    };
    const withTimeout = <T>(promise: Promise<T>): Promise<T> =>
      Promise.race([
        promise,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('timeout')), WHATSAPP_PROBE_TIMEOUT_MS).unref(),
        ),
      ]);
    try {
      const instanceName = await withTimeout(this.evolution.currentInstanceName());
      if (!instanceName) return { label, state: 'ATTENTION', text: 'Nenhuma instância criada' };
      const status = await withTimeout(this.evolution.connectionState(instanceName));
      if (status === 'CONNECTED') return { label, state: 'OK', text: 'Conectado' };
      if (status === 'CONNECTING') {
        return { label, state: 'ATTENTION', text: 'Aguardando leitura do QR Code' };
      }
      if (status === 'NOT_CONFIGURED') {
        return { label, state: 'ATTENTION', text: 'Não configurado' };
      }
      return {
        label,
        state: 'CRITICAL',
        text: 'Desconectado: alunos sem mensagens; reconecte pelo QR Code',
      };
    } catch {
      return unreadable;
    }
  }

  private async systemPillarSummary(
    system: ControlCenterSystemResponse,
  ): Promise<ControlCenterPillarSummary> {
    const rank: Record<(typeof system.data.slos)[number]['status'], number> = {
      RED: 3,
      YELLOW: 2,
      UNKNOWN: 1,
      GREEN: 0,
    };
    const worst = system.data.slos.reduce((worstSlo, slo) =>
      rank[slo.status] > rank[worstSlo.status] ? slo : worstSlo,
    );
    const sloState: ControlCenterPillarSummary['state'] =
      worst.status === 'RED' ? 'CRITICAL' : worst.status === 'YELLOW' ? 'ATTENTION' : 'OK';
    const whatsapp = await this.whatsappSignal();
    const stateRank = { OK: 0, ATTENTION: 1, CRITICAL: 2 } as const;
    const state = stateRank[whatsapp.state] > stateRank[sloState] ? whatsapp.state : sloState;

    return {
      pillar: 'SYSTEM',
      label: 'Sistema',
      state,
      href: '/dashboard/sistema',
      headline: {
        label: worst.title,
        metric: this.metric(
          worst.currentPercent ?? 0,
          'PERCENT',
          worst.currentPercent === null ? 'UNAVAILABLE' : 'AVAILABLE',
          worst.objective,
        ),
      },
      details: [
        {
          label: 'Orçamento de erro consumido',
          metric:
            worst.errorBudgetConsumedPercent === null
              ? this.unavailable('PERCENT', 'Sem amostra no período para este SLO.')
              : this.metric(
                  worst.errorBudgetConsumedPercent,
                  'PERCENT',
                  'AVAILABLE',
                  'Quanto da margem de erro permitida pela meta já foi consumido no período.',
                ),
        },
      ],
      signals: [whatsapp],
      reason:
        sloState !== 'OK'
          ? `${worst.title}: fora da meta (${worst.objective}).`
          : whatsapp.state !== 'OK'
            ? `WhatsApp: ${whatsapp.text}.`
            : null,
    };
  }

  async marketing(): Promise<ControlCenterMarketingResponse> {
    const result = await this.db.runAsSystem(async (tx) => {
      const [funnel] = await tx
        .select({
          formStarted: sql<number>`count(distinct ${anamnesisSessions.id})::int`,
          formSubmitted: sql<number>`count(distinct ${anamnesisSessions.id}) filter (where ${anamnesisSessions.submittedAt} is not null)::int`,
          planActive: sql<number>`count(distinct ${trainingPlans.userId}) filter (where ${trainingPlans.status} = 'ACTIVE')::int`,
          subscriptionActive: sql<number>`count(distinct ${subscriptions.userId}) filter (where ${subscriptions.status} = 'ACTIVE')::int`,
        })
        .from(anamnesisSessions)
        .leftJoin(trainingPlans, eq(trainingPlans.userId, anamnesisSessions.userId))
        .leftJoin(subscriptions, eq(subscriptions.userId, anamnesisSessions.userId));

      const anamnesisFunnel = await this.anamnesisFunnel(tx);
      const trialConversion = await this.trialConversion(tx);

      const seasonalityRows = await tx
        .select({
          dayOfWeek: this.localPart('dow', anamnesisSessions.createdAt),
          hour: this.localPart('hour', anamnesisSessions.createdAt),
          total: count(),
        })
        .from(anamnesisSessions)
        .where(
          gte(anamnesisSessions.createdAt, new Date(Date.now() - INSIGHT_WINDOW_DAYS * 86_400_000)),
        )
        .groupBy(sql`1`, sql`2`);

      const attributionRows = await tx
        .select({
          source: anamnesisSessions.utmSource,
          medium: anamnesisSessions.utmMedium,
          total: count(),
        })
        .from(anamnesisSessions)
        .where(isNotNull(anamnesisSessions.firstTouchAt))
        .groupBy(anamnesisSessions.utmSource, anamnesisSessions.utmMedium);

      const [notCaptured] = await tx
        .select({ total: count() })
        .from(anamnesisSessions)
        .where(isNull(anamnesisSessions.firstTouchAt));

      const byChannel = new Map<string, AcquisitionChannel>();
      for (const row of attributionRows) {
        const canonical = canonicalChannel(row.source, row.medium);
        const key = canonical.mapped ? canonical.channel : `${UNMAPPED_CHANNEL}:${canonical.raw}`;
        const current = byChannel.get(key);
        byChannel.set(key, {
          channel: canonical.channel,
          mapped: canonical.mapped,
          raw: canonical.mapped ? canonical.channel : canonical.raw,
          count: (current?.count ?? 0) + row.total,
        });
      }
      const allChannels = [...byChannel.values()].sort((a, b) => b.count - a.count);
      const acquisitionChannels = allChannels.filter(
        (channel) => channel.count >= MINIMUM_SEGMENT_SIZE,
      );
      const suppressedChannels = allChannels.length - acquisitionChannels.length;
      const attributed = allChannels.reduce((sum, channel) => sum + channel.count, 0);

      const cohorts = await this.entryCohorts(tx);
      const matureBefore = new Date();
      matureBefore.setUTCMonth(matureBefore.getUTCMonth() - MATURE_COHORT_MONTHS);
      const matureCohorts = cohorts.cohorts.filter(
        (cohort) => cohort.month <= matureBefore.toISOString().slice(0, 7),
      ).length;
      const economics = await this.channelEconomics(tx, acquisitionChannels, matureCohorts);
      const { segments, suppressedSegments } = await this.audienceSegments(tx);

      return {
        anamnesisFunnel,
        acquisitionChannels,
        channelEconomics: economics.economics,
        mediaInvestmentBrl: economics.mediaInvestmentBrl,
        attributionWindowDays: ATTRIBUTION_WINDOW_DAYS,
        matureCohorts,
        suppressedChannels,
        attributionNotCaptured: notCaptured?.total ?? 0,
        attributed,
        signupSeasonality: this.fillHeatmap(seasonalityRows),
        funnel: {
          formStarted: this.marketingMetric(
            funnel?.formStarted ?? 0,
            'Sessões de formulário criadas.',
          ),
          formSubmitted: this.marketingMetric(
            funnel?.formSubmitted ?? 0,
            'Sessões de formulário enviadas.',
          ),
          planActive: this.marketingMetric(
            funnel?.planActive ?? 0,
            'Titulares distintos com protocolo ativo.',
          ),
          subscriptionActive: this.marketingMetric(
            funnel?.subscriptionActive ?? 0,
            'Titulares distintos com assinatura ativa.',
          ),
        },
        acquisition: this.marketingMetric(
          attributed,
          'Cadastros com origem de primeiro toque registrada (inclui `desconhecida` explícita).',
        ),
        trialConversion,
        segments,
        suppressedSegments,
        minimumSegmentSize: MINIMUM_SEGMENT_SIZE as 10,
      };
    });
    return this.envelope(result, [
      'Só entram respostas de múltipla escolha do cadastro; nada de saúde ou texto livre.',
      'Perfil de clientes: considera quem concluiu o cadastro pela primeira vez, inclusive cadastros feitos no formulário antigo.',
      'Grupos com menos de 10 pessoas ficam ocultos; quando um grupo de uma dimensão é pequeno, a dimensão inteira sai, para não ser descoberta por subtração.',
      'Etapas do cadastro com poucas desistências (menos de 10) aparecem somadas com as seguintes.',
      'A origem só é registrada nos cadastros feitos depois que a medição de origem entrou no ar; os anteriores aparecem como origem não capturada, nunca como orgânicos.',
      'Canais com menos de 10 cadastros ficam ocultos; links com uma origem que o sistema não reconhece aparecem como "Origem não reconhecida", com o texto do link ao lado.',
      'O abandono por etapa só conta cadastros já encerrados (enviados ou com o link vencido); quem ainda está preenchendo não conta como desistência.',
      `O mapa de horários cobre os últimos ${INSIGHT_WINDOW_DAYS} dias, no horário de São Paulo.`,
      'A faixa etária é calculada a partir da data de nascimento, que nunca sai do banco.',
      'Conversão de trial em pagante: hoje conta quem teve o pagamento autorizado.',
      `A conversão de trial fica oculta enquanto houver menos de ${MINIMUM_SEGMENT_SIZE} trials.`,
      `Custo por cliente: conta quem virou pagante em até ${ATTRIBUTION_WINDOW_DAYS} dias depois do cadastro, no canal pelo qual a pessoa chegou da primeira vez.`,
      'Canal sem investimento lançado aparece como "sem investimento direto"; custo por cliente e retorno ficam vazios, nunca R$ 0,00.',
      'O retorno sobre investimento usa só dinheiro que de fato entrou, nunca valor apenas contratado.',
      `O valor do cliente só é considerado confiável com ao menos 3 meses de entrada com ${MATURE_COHORT_MONTHS} meses ou mais de histórico; antes disso é uma estimativa.`,
      'Investimento em anúncios é lançado em Campanhas; outros gastos de marketing ficam no Financeiro, sem contar duas vezes.',
    ]);
  }

  async campaigns(): Promise<ControlCenterCampaignsResponse> {
    return this.db.runAsSystem(async (tx) => {
      const cohorts = await this.entryCohorts(tx);
      const matureBefore = new Date();
      matureBefore.setUTCMonth(matureBefore.getUTCMonth() - MATURE_COHORT_MONTHS);
      const matureCohorts = cohorts.cohorts.filter(
        (cohort) => cohort.month <= matureBefore.toISOString().slice(0, 7),
      ).length;

      const originRows = await tx.execute<{
        source: string | null;
        medium: string | null;
        campaign: string;
        students: number;
        converted: number;
        received_cents: string;
      }>(sql`
        with origin as (
          select distinct on (a.user_id)
                 a.user_id, a.utm_source as source, a.utm_medium as medium,
                 a.utm_campaign as campaign, a.created_at as signed_up_at
          from ${anamnesisSessions} a
          where a.user_id is not null and a.first_touch_at is not null
            and a.utm_campaign is not null
          order by a.user_id, a.created_at
        ),
        conv as (
          select user_id, min(occurred_at) as converted_at
          from ${userStatusTransitions}
          where to_status = 'CONVERTED'
          group by user_id
        )
        select o.source, o.medium, o.campaign,
               count(*)::int as students,
               count(*) filter (
                 where c.converted_at is not null
                   and c.converted_at <= o.signed_up_at + ${ATTRIBUTION_WINDOW_DAYS} * interval '1 day'
               )::int as converted,
               coalesce(sum(pay.cents), 0)::text as received_cents
        from origin o
        left join conv c on c.user_id = o.user_id
        left join lateral (
          select coalesce(sum(p.amount_cents), 0) as cents
          from ${payments} p
          where p.user_id = o.user_id and p.status <> 'FAILED'
        ) pay on true
        group by 1, 2, 3
      `);

      const spendRows = await tx
        .select({
          channel: adSpend.channel,
          campaign: sql<string>`lower(trim(${adSpend.campaign}))`,
          cents: sql<string>`coalesce(sum(${adSpend.amountCents}), 0)::text`,
        })
        .from(adSpend)
        .groupBy(adSpend.channel, sql`lower(trim(${adSpend.campaign}))`);
      const investment = new Map(
        spendRows.map((row) => [`${row.channel}|${row.campaign}`, this.number(row.cents)]),
      );
      const mediaInvestmentBrl =
        spendRows.reduce((sum, row) => sum + this.number(row.cents), 0) / 100;
      const [observed] = await tx
        .select({
          months: sql<number>`count(distinct to_char(${payments.occurredAt} at time zone ${TIMEZONE}, 'YYYY-MM'))::int`,
        })
        .from(payments)
        .where(sql`${payments.status} <> 'FAILED'`);
      const observedMonths = Math.max(1, observed?.months ?? 0);
      const hasPayments = (observed?.months ?? 0) > 0;

      const all = originRows.map((row) => {
        const channel = canonicalChannel(row.source, row.medium).channel;
        return { ...row, channel };
      });
      const publishable = all.filter((row) => row.students >= MINIMUM_SEGMENT_SIZE);
      const campaigns: CampaignEconomics[] = publishable.map((row) => ({
        campaign: row.campaign,
        channel: row.channel,
        students: row.students,
        ...this.economicMetrics({
          label: `campanha ${row.campaign}`,
          converted: row.converted,
          receivedCents: this.number(row.received_cents),
          investmentCents: investment.get(`${row.channel}|${row.campaign}`) ?? 0,
          hasPayments,
          matureCohorts,
          observedMonths,
        }),
      }));

      const creativeRows = await tx.execute<{
        content: string;
        campaign: string | null;
        students: number;
        converted: number;
      }>(sql`
        with origin as (
          select distinct on (a.user_id)
                 a.user_id, a.utm_content as content, a.utm_campaign as campaign,
                 a.created_at as signed_up_at
          from ${anamnesisSessions} a
          where a.user_id is not null and a.first_touch_at is not null
            and a.utm_content is not null and a.utm_content <> ''
          order by a.user_id, a.created_at
        ),
        conv as (
          select user_id, min(occurred_at) as converted_at
          from ${userStatusTransitions}
          where to_status = 'CONVERTED'
          group by user_id
        )
        select o.content, o.campaign,
               count(*)::int as students,
               count(*) filter (
                 where c.converted_at is not null
                   and c.converted_at <= o.signed_up_at + ${ATTRIBUTION_WINDOW_DAYS} * interval '1 day'
               )::int as converted
        from origin o
        left join conv c on c.user_id = o.user_id
        group by 1, 2
        order by 3 desc
      `);
      const creatives = creativeRows
        .map((row) => ({
          content: row.content,
          campaign: row.campaign,
          students: this.number(row.students),
          converted: this.number(row.converted),
        }))
        .filter((row) => row.students >= MINIMUM_SEGMENT_SIZE);

      const monthlySpendRows = await tx
        .select({
          month: sql<string>`to_char(${adSpend.spentOn}, 'YYYY-MM')`,
          channel: adSpend.channel,
          cents: sql<string>`coalesce(sum(${adSpend.amountCents}), 0)::text`,
        })
        .from(adSpend)
        .where(gte(adSpend.spentOn, sql`(current_date - interval '12 months')::date`))
        .groupBy(sql`1`, adSpend.channel)
        .orderBy(sql`1`);

      return this.envelope({
        campaigns,
        suppressedCampaigns: all.length - publishable.length,
        creatives,
        suppressedCreatives: creativeRows.length - creatives.length,
        monthlySpend: monthlySpendRows.map((row) => ({
          month: row.month,
          channel: row.channel,
          amountBrl: this.number(row.cents) / 100,
        })),
        minimumSegmentSize: MINIMUM_SEGMENT_SIZE as 10,
        attributionWindowDays: ATTRIBUTION_WINDOW_DAYS,
        matureCohorts,
        mediaInvestmentBrl,
      });
    });
  }

  private async anamnesisFunnel(
    tx: TenantTransaction,
  ): Promise<ControlCenterMarketingResponse['data']['anamnesisFunnel']> {
    const settled = sql`(${anamnesisSessions.flow} = 'INITIAL' and (${anamnesisSessions.submittedAt} is not null or ${anamnesisSessions.expiresAt} < now()))`;
    const reachedColumns = Object.fromEntries(
      ANAMNESIS_FUNNEL_STEPS.slice(1).map((step) => [
        `reached${step}`,
        sql<number>`count(*) filter (where ${anamnesisSessions.lastStep} >= ${step})::int`,
      ]),
    ) as Record<`reached${number}`, SQL<number>>;
    const [row] = await tx
      .select({
        settledSessions: sql<number>`count(*)::int`,
        ...reachedColumns,
        submitted: sql<number>`count(*) filter (where ${anamnesisSessions.submittedAt} is not null)::int`,
      })
      .from(anamnesisSessions)
      .where(settled);

    const values = (row ?? {}) as Record<string, number | undefined>;
    const settledSessions = values.settledSessions ?? 0;
    const reached = (step: number) =>
      step === 1 ? settledSessions : Math.min(values[`reached${step}`] ?? 0, settledSessions);
    const completed = (step: number) =>
      step === ANAMNESIS_FUNNEL_STEPS.length ? (values.submitted ?? 0) : reached(step + 1);

    const unavailable = (reason: string) => ({
      settledSessions: settledSessions < MINIMUM_SEGMENT_SIZE ? 0 : settledSessions,
      steps: [],
      worstStep: null,
      exitPoint: {
        status: 'UNAVAILABLE' as const,
        step: null,
        checkpoint: null,
        count: null,
        reason,
      },
    });
    if (settledSessions < MINIMUM_SEGMENT_SIZE) {
      return unavailable(
        `Amostra insuficiente: menos de ${MINIMUM_SEGMENT_SIZE} cadastros com desfecho definido.`,
      );
    }

    const groups: Array<{ from: number; to: number }> = [];
    let from = 1;
    for (const step of ANAMNESIS_FUNNEL_STEPS) {
      const abandoned = reached(from) - completed(step);
      const closes = abandoned === 0 || abandoned >= MINIMUM_SEGMENT_SIZE;
      if (closes || step === ANAMNESIS_FUNNEL_STEPS.length) {
        groups.push({ from, to: step });
        from = step + 1;
      }
    }
    const isSmall = (group: { from: number; to: number }) => {
      const abandoned = reached(group.from) - completed(group.to);
      return (
        (abandoned > 0 && abandoned < MINIMUM_SEGMENT_SIZE) ||
        (reached(group.from) > 0 && reached(group.from) < MINIMUM_SEGMENT_SIZE)
      );
    };
    for (
      let last = groups.at(-1);
      groups.length > 1 && last && isSmall(last);
      last = groups.at(-1)
    ) {
      groups.pop();
      const previous = groups.at(-1);
      if (previous) previous.to = last.to;
    }
    if (groups.some(isSmall)) {
      return unavailable(
        `Amostra insuficiente: alguma etapa ficaria com menos de ${MINIMUM_SEGMENT_SIZE} sessões e permitiria reidentificação.`,
      );
    }

    const steps = groups.map(({ from: first, to: last }) => {
      const stepReached = reached(first);
      const stepCompleted = completed(last);
      const abandoned = Math.max(stepReached - stepCompleted, 0);
      const label =
        first === last
          ? `Etapa ${first}: ${ANAMNESIS_STEP_TITLES[first]}`
          : `Etapas ${first} a ${last}: de ${ANAMNESIS_STEP_TITLES[first]} a ${ANAMNESIS_STEP_TITLES[last]}`;
      return {
        step: first,
        toStep: last,
        label,
        reached: stepReached,
        completed: stepCompleted,
        abandoned,
        abandonRate: stepReached === 0 ? null : abandoned / stepReached,
      };
    });

    const worst = steps.reduce((a, b) => ((b.abandonRate ?? -1) > (a.abandonRate ?? -1) ? b : a));
    return {
      settledSessions,
      steps,
      worstStep: worst.abandonRate === null ? null : worst.step,
      exitPoint: await this.exitPoint(tx, worst.step, worst.toStep, settled),
    };
  }

  private async audienceSegments(tx: TenantTransaction): Promise<{
    segments: ControlCenterMarketingResponse['data']['segments'];
    suppressedSegments: number;
  }> {
    const base = sql`${anamnesisSessions} a where a.flow = 'INITIAL' and a.submitted_at is not null`;
    const modalities = sql`case when jsonb_typeof(a.blocks->'modalities'->'modalities') = 'array'
      then a.blocks->'modalities'->'modalities' else '[]'::jsonb end`;
    const windows = sql`case when jsonb_typeof(a.blocks->'routine'->'windows') = 'array'
      then a.blocks->'routine'->'windows' else '[]'::jsonb end`;
    const birthDate = sql`coalesce(a.blocks->'registration'->>'birthDate', a.data_block_1->>'birthDate')`;
    const rows = await tx.execute<{ dimension: string; value: string | null; total: number }>(sql`
      select 'PRIMARY_GOAL' as dimension,
             coalesce(a.blocks->'goals'->'goal'->>'primary', a.data_block_3->>'primaryGoal') as value,
             count(*)::int as total
      from ${base} group by 2
      union all
      select 'MODALITY', m.item->>'modality', count(distinct a.id)::int
      from ${anamnesisSessions} a
      cross join lateral jsonb_array_elements(${modalities}) as m(item)
      where a.flow = 'INITIAL' and a.submitted_at is not null
      group by 2
      union all
      select 'TRAINING_LOCATION',
             coalesce(a.blocks->'modalities'->'modalities'->0->>'venue', a.data_block_3->>'location'),
             count(*)::int
      from ${base} group by 2
      union all
      select 'PREFERRED_PERIOD',
             coalesce(
               (select w.item->>'slot' from jsonb_array_elements(${windows}) as w(item)
                group by 1 order by count(*) desc, 1 limit 1),
               a.data_block_3->>'preferredPeriod'),
             count(*)::int
      from ${base} group by 2
      union all
      select 'AGE_BAND',
             case
               when ${birthDate} !~ '^\\d{4}-\\d{2}-\\d{2}$' then null
               when extract(year from age((${birthDate})::date)) < 25 then '18-24'
               when extract(year from age((${birthDate})::date)) < 35 then '25-34'
               when extract(year from age((${birthDate})::date)) < 45 then '35-44'
               when extract(year from age((${birthDate})::date)) < 55 then '45-54'
               else '55+' end,
             count(*)::int
      from ${base} group by 2
      union all
      select 'BIOLOGICAL_SEX',
             coalesce(a.blocks->'registration'->>'biologicalSex', a.data_block_1->>'biologicalSex'),
             count(*)::int
      from ${base} group by 2
    `);

    const segments: ControlCenterMarketingResponse['data']['segments'] = [];
    let suppressedSegments = 0;
    for (const dimension of SEGMENT_DIMENSIONS) {
      const labels = SEGMENT_LABELS[dimension];
      const dimensionRows = rows.filter((row) => row.dimension === dimension && row.value !== null);
      const valid = dimensionRows.filter((row) => Object.hasOwn(labels, row.value as string));
      suppressedSegments += dimensionRows.length - valid.length;
      const merged = new Map<string, { value: string; label: string; count: number }>();
      for (const row of valid) {
        const label = labels[row.value as string] ?? (row.value as string);
        const current = merged.get(label);
        merged.set(label, {
          value: current?.value ?? (row.value as string),
          label,
          count: (current?.count ?? 0) + this.number(row.total),
        });
      }
      const cells = [...merged.values()];
      if (cells.some((cell) => cell.count < MINIMUM_SEGMENT_SIZE)) {
        suppressedSegments += cells.length;
        continue;
      }
      for (const cell of cells.sort((a, b) => b.count - a.count)) {
        segments.push({ dimension, value: cell.value, label: cell.label, count: cell.count });
      }
    }
    return { segments, suppressedSegments };
  }

  private async exitPoint(
    tx: TenantTransaction,
    step: number,
    toStep: number,
    settled: SQLWrapper,
  ): Promise<ControlCenterMarketingResponse['data']['anamnesisFunnel']['exitPoint']> {
    if (step !== 1) {
      return {
        status: 'UNAVAILABLE',
        step,
        checkpoint: null,
        count: null,
        reason: `Da etapa 2 em diante o formulário só salva a etapa quando ela é concluída, então não dá para saber em qual pergunta a pessoa parou ${toStep > step ? `entre as etapas ${step} e ${toStep}` : `na etapa ${step}`}.`,
      };
    }
    const [row] = await tx
      .select({
        identification: sql<number>`count(*) filter (where ${anamnesisSessions.phoneE164} is null)::int`,
        codeSent: sql<number>`count(*) filter (where ${anamnesisSessions.phoneE164} is not null and ${anamnesisSessions.phoneVerifiedAt} is null)::int`,
        afterVerification: sql<number>`count(*) filter (where ${anamnesisSessions.phoneVerifiedAt} is not null)::int`,
      })
      .from(anamnesisSessions)
      .where(and(settled, sql`${anamnesisSessions.lastStep} < 2`));

    const candidates = [
      { checkpoint: 'Identificação (nome, nascimento, telefone)', count: row?.identification ?? 0 },
      { checkpoint: 'Código de verificação do WhatsApp', count: row?.codeSent ?? 0 },
      {
        checkpoint: 'Consentimentos, após verificar o WhatsApp',
        count: row?.afterVerification ?? 0,
      },
    ];
    const top = candidates.reduce((a, b) => (b.count > a.count ? b : a));
    if (top.count < MINIMUM_SEGMENT_SIZE) {
      return {
        status: 'UNAVAILABLE',
        step,
        checkpoint: null,
        count: null,
        reason: `Nenhum ponto de parada da etapa 1 acumulou ao menos ${MINIMUM_SEGMENT_SIZE} sessões abandonadas.`,
      };
    }
    return {
      status: 'AVAILABLE',
      step,
      checkpoint: top.checkpoint,
      count: top.count,
      reason:
        'Na etapa 1 o sistema sabe se a pessoa parou antes ou depois de confirmar o WhatsApp.',
    };
  }

  async students(actor: AuthenticatedUser): Promise<ControlCenterStudentsResponse> {
    const { rows, ai } = await this.db.runAsUser(actor.userId, actor.role, async (tx) => {
      const found = await tx
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          phoneNumber: users.phoneNumber,
          status: users.status,
          subscriptionStatus: this.latestSubscriptionStatus(),
          subscriptionPlan: this.latestSubscriptionPlan(),
          planStatus: this.latestPlanStatus(),
          enrolledAt: sql<Date | null>`(
            select min(a.submitted_at) from ${anamnesisSessions} a
            where a.user_id = users.id and a.submitted_at is not null
          )`,
          lastInboundAt: sql<Date | null>`(
            select max(c.created_at) from ${conversations} c
            where c.user_id = users.id and c.direction = 'INBOUND'
          )`,
          unansweredCheckinSentAt: sql<Date | null>`(
            select min(k.created_at) from ${checkIns} k
            where k.user_id = users.id and k.status = 'SENT'
          )`,
          renewalAt: sql<Date | null>`(
            select coalesce(s.trial_ends_at, s.current_period_end) from ${subscriptions} s
            where s.user_id = users.id order by s.created_at desc limit 1
          )`,
        })
        .from(users)
        .where(eq(users.role, 'USER'))
        .orderBy(desc(users.createdAt))
        .limit(200);
      const [quality] = await tx
        .select({
          blocked: sql<number>`count(*) filter (where ${conversations.validationPassed} = false)::int`,
          validated: sql<number>`count(*) filter (where ${conversations.validationPassed} is not null)::int`,
        })
        .from(conversations);
      await this.auditListAccess(tx, actor, 'STUDENTS_LIST_VIEWED', 'student_list', found.length);
      return { rows: found, ai: quality };
    });
    const northStar = await this.northStar();
    const declaredAdherenceRate = await this.declaredAdherenceRate();
    const students = rows
      .map(({ lastInboundAt, unansweredCheckinSentAt, renewalAt, enrolledAt, ...student }) => ({
        ...student,
        enrolledAt: this.date(enrolledAt)?.toISOString() ?? null,
        churnRisk: assessChurnRisk({
          lastInboundAt: this.date(lastInboundAt),
          unansweredCheckinSentAt: this.date(unansweredCheckinSentAt),
          renewalAt: this.date(renewalAt),
        }),
      }))
      .sort((a, b) => b.churnRisk.score - a.churnRisk.score);
    return this.envelope(
      {
        students,
        aiBlockedRate: this.blockedRate(ai?.blocked ?? 0, ai?.validated ?? 0),
        northStar,
        declaredAdherenceRate,
      },
      [
        'Risco de cancelamento é comercial: soma de três sinais nomeados (silêncio no canal, check-in sem resposta, renovação próxima), não um score preditivo.',
        `Limiares vigentes: ${CHURN_RISK_THRESHOLDS.silentDays} dias sem mensagem, ${CHURN_RISK_THRESHOLDS.unansweredCheckinDays} dias de check-in sem resposta, ${CHURN_RISK_THRESHOLDS.renewalWindowDays} dias até a renovação.`,
        `North Star (treino verificado): média de treinos registrados nos primeiros ${NORTH_STAR_WINDOW_DAYS} dias de assinatura paga, meta ≥${NORTH_STAR_TARGET}. Coorte de ${northStar.cohortSize} aluno(s).`,
        'Adesão verificada e adesão declarada coexistem: a primeira conta treino registrado, a segunda conta resposta a check-in. A divergência entre elas é informação, não erro.',
        `Taxa de reporte de ${northStar.reportingRate.value ?? 0}%: abaixo de 100%, a North Star é um piso, não uma medida, quem nunca respondeu entra na média como zero.`,
      ],
    );
  }

  private async northStar(): Promise<ControlCenterNorthStar> {
    const [row] = await this.db.runAsSystem((tx) =>
      tx.execute<{
        cohort_size: number;
        total_completions: number;
        reporting: number;
      }>(sql`
        with cohort as (
          select user_id, min(current_period_start) as paid_start
          from ${subscriptions}
          where current_period_start is not null
            and status in ('ACTIVE', 'PAST_DUE', 'CANCELED', 'EXPIRED')
          group by user_id
        ),
        cohort_window as (
          select cohort.user_id, count(e.id)::int as total
          from cohort
          left join ${sessionExecutions} e
            on e.user_id = cohort.user_id
           and e.status in ('COMPLETED', 'PARTIAL')
           and e.performed_on >= cohort.paid_start::date
           and e.performed_on < (cohort.paid_start + make_interval(days => ${NORTH_STAR_WINDOW_DAYS}))::date
          group by cohort.user_id
        )
        select
          count(*)::int as cohort_size,
          coalesce(sum(total), 0)::int as total_completions,
          count(*) filter (where total > 0)::int as reporting
        from cohort_window
      `),
    );
    const cohortSize = this.number(row?.cohort_size);
    const bySource = await this.northStarBySource();
    const definition = `Média de treinos registrados nos primeiros ${NORTH_STAR_WINDOW_DAYS} dias de assinatura paga (meta ≥${NORTH_STAR_TARGET}). Treino verificado, não declarado.`;
    const reportingDefinition = `Percentual da coorte paga com ao menos 1 treino registrado na janela. Abaixo de 100%, a North Star é um piso.`;
    if (cohortSize === 0) {
      return {
        averageCompletions: this.unavailable(
          'COUNT',
          `${definition} Sem nenhum aluno pago na base ainda.`,
        ),
        target: NORTH_STAR_TARGET,
        reportingRate: this.unavailable('PERCENT', reportingDefinition),
        cohortSize: 0,
        bySource: [],
      };
    }
    const average = this.number(row?.total_completions) / cohortSize;
    const reporting = (this.number(row?.reporting) / cohortSize) * 100;
    return {
      averageCompletions: this.metric(
        Math.round(average * 100) / 100,
        'COUNT',
        'AVAILABLE',
        definition,
      ),
      target: NORTH_STAR_TARGET,
      reportingRate: this.metric(
        Math.round(reporting * 10) / 10,
        'PERCENT',
        'AVAILABLE',
        reportingDefinition,
      ),
      cohortSize,
      bySource,
    };
  }

  private async northStarBySource() {
    const rows = await this.db.runAsSystem((tx) =>
      tx.execute<{ source: string; completions: number }>(sql`
        with cohort as (
          select user_id, min(current_period_start) as paid_start
          from ${subscriptions}
          where current_period_start is not null
            and status in ('ACTIVE', 'PAST_DUE', 'CANCELED', 'EXPIRED')
          group by user_id
        )
        select e.source, count(*)::int as completions
        from cohort
        join ${sessionExecutions} e
          on e.user_id = cohort.user_id
         and e.status in ('COMPLETED', 'PARTIAL')
         and e.performed_on >= cohort.paid_start::date
         and e.performed_on < (cohort.paid_start + make_interval(days => ${NORTH_STAR_WINDOW_DAYS}))::date
        group by e.source
      `),
    );
    return (
      ['LINK', 'WHATSAPP_TEXT', 'WHATSAPP_SCREENSHOT', 'FIT_FILE', 'GPX_FILE', 'STAFF'] as const
    ).map((source) => ({
      source,
      completions: this.number(rows.find((row) => row.source === source)?.completions),
    }));
  }

  private async declaredAdherenceRate(): Promise<ControlCenterMetric> {
    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .select({
          sent: sql<number>`count(*)::int`,
          responded: sql<number>`count(*) filter (where ${checkIns.status} = 'ANSWERED')::int`,
        })
        .from(checkIns),
    );
    const sent = this.number(row?.sent);
    const definition =
      'Adesão declarada: percentual de check-ins enviados que foram respondidos. Mede engajamento com a pergunta, não treino executado.';
    if (sent === 0) return this.unavailable('PERCENT', `${definition} Nenhum check-in enviado.`);
    const rate = (this.number(row?.responded) / sent) * 100;
    return this.metric(Math.round(rate * 10) / 10, 'PERCENT', 'AVAILABLE', definition);
  }

  async student(
    actor: AuthenticatedUser,
    studentId: string,
    periodDays = STUDENT_TIMELINE_DAYS,
  ): Promise<ControlCenterStudentDetailResponse> {
    const canReadHealth = roleHasCapabilities(actor.role, [Capability.STUDENTS_HEALTH_READ]);
    const since = new Date(Date.now() - periodDays * 86_400_000);
    const adherenceSince = new Date(Date.now() - 28 * 86_400_000).toISOString().slice(0, 10);
    const raw = await this.db.runAsUser(actor.userId, actor.role, async (tx) => {
      const [row] = await tx
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          phoneNumber: users.phoneNumber,
          status: users.status,
          subscriptionStatus: this.latestSubscriptionStatus(),
          subscriptionPlan: this.latestSubscriptionPlan(),
          planStatus: this.latestPlanStatus(),
          anamnesisStatus: sql<string | null>`(
            select a.status::text from ${anamnesisSessions} a
            where a.user_id = users.id order by a.created_at desc limit 1
          )`,
          parqState: sql<string | null>`(
            select a.parq_state::text from ${anamnesisSessions} a
            where a.user_id = users.id order by a.created_at desc limit 1
          )`,
          lastInboundAt: sql<Date | null>`(
            select max(c.created_at) from ${conversations} c
            where c.user_id = users.id and c.direction = 'INBOUND'
          )`,
          unansweredCheckinSentAt: sql<Date | null>`(
            select min(k.created_at) from ${checkIns} k
            where k.user_id = users.id and k.status = 'SENT'
          )`,
          renewalAt: sql<Date | null>`(
            select coalesce(s.trial_ends_at, s.current_period_end) from ${subscriptions} s
            where s.user_id = users.id order by s.created_at desc limit 1
          )`,
        })
        .from(users)
        .where(and(eq(users.id, studentId), eq(users.role, 'USER')));
      if (!row) return null;

      const anamnesisRows = await tx
        .select({
          createdAt: anamnesisSessions.createdAt,
          submittedAt: anamnesisSessions.submittedAt,
          status: anamnesisSessions.status,
          utmSource: anamnesisSessions.utmSource,
          utmMedium: anamnesisSessions.utmMedium,
          utmCampaign: anamnesisSessions.utmCampaign,
          utmContent: anamnesisSessions.utmContent,
          referrerHost: anamnesisSessions.referrerHost,
          firstTouchAt: anamnesisSessions.firstTouchAt,
        })
        .from(anamnesisSessions)
        .where(eq(anamnesisSessions.userId, studentId))
        .orderBy(desc(anamnesisSessions.createdAt))
        .limit(10);
      const [trainingPlan] = await tx
        .select({
          version: sql<number>`coalesce(${trainingPlans.deliveredVersion}, ${trainingPlans.version})`,
          publishedAt: trainingPlans.publishedAt,
        })
        .from(trainingPlans)
        .where(and(eq(trainingPlans.userId, studentId), eq(trainingPlans.status, 'ACTIVE')));
      const [nutritionPlan] = await tx
        .select({
          version: sql<number>`coalesce(${nutritionPlans.deliveredVersion}, ${nutritionPlans.version})`,
          publishedAt: nutritionPlans.publishedAt,
        })
        .from(nutritionPlans)
        .where(and(eq(nutritionPlans.userId, studentId), eq(nutritionPlans.status, 'ACTIVE')));
      const [profile] = await tx
        .select({ profile: studentProfiles.profile })
        .from(studentProfiles)
        .where(eq(studentProfiles.userId, studentId));
      const [goal] = await tx
        .select({ declared: studentGoals.declared, strategy: studentGoals.strategy })
        .from(studentGoals)
        .where(and(eq(studentGoals.userId, studentId), eq(studentGoals.status, 'ACTIVE')))
        .orderBy(desc(studentGoals.version))
        .limit(1);
      const [adherence] = await tx
        .select({
          planned: sql<number>`count(*)::int`,
          done: sql<number>`count(*) filter (where ${scheduledSessions.status} in ('DONE', 'PARTIAL'))::int`,
        })
        .from(scheduledSessions)
        .where(
          and(
            eq(scheduledSessions.userId, studentId),
            gte(scheduledSessions.scheduledOn, adherenceSince),
            lte(scheduledSessions.scheduledOn, new Date().toISOString().slice(0, 10)),
            inArray(scheduledSessions.status, ['DONE', 'PARTIAL', 'MISSED']),
          ),
        );
      const [checkinStats] = await tx
        .select({
          sent: sql<number>`count(*)::int`,
          answered: sql<number>`count(*) filter (where ${checkIns.status} = 'ANSWERED')::int`,
        })
        .from(checkIns)
        .where(eq(checkIns.userId, studentId));
      const executions = await tx
        .select({
          id: sessionExecutions.id,
          performedOn: sessionExecutions.performedOn,
          modality: sessionExecutions.modality,
          status: sessionExecutions.status,
          rpe: sessionExecutions.rpe,
          durationMinutes: sessionExecutions.durationMinutes,
          painReports: sessionExecutions.painReports,
          finishedAt: sessionExecutions.finishedAt,
        })
        .from(sessionExecutions)
        .where(
          and(eq(sessionExecutions.userId, studentId), gte(sessionExecutions.createdAt, since)),
        )
        .orderBy(desc(sessionExecutions.performedOn))
        .limit(30);
      const cases = canReadHealth
        ? await tx
            .select({
              id: exceptionCases.id,
              kind: exceptionCases.kind,
              priority: exceptionCases.priority,
              domain: exceptionCases.domain,
              status: exceptionCases.status,
              summary: exceptionCases.summary,
              createdAt: exceptionCases.createdAt,
              resolvedAt: exceptionCases.resolvedAt,
            })
            .from(exceptionCases)
            .where(and(eq(exceptionCases.userId, studentId), gte(exceptionCases.createdAt, since)))
            .orderBy(desc(exceptionCases.createdAt))
            .limit(50)
        : [];
      const decisions = canReadHealth
        ? await tx
            .select({
              action: coachingProposals.actionType,
              verdict: coachingDecisions.verdict,
              decidedBy: coachingDecisions.decidedBy,
              createdAt: coachingProposals.createdAt,
            })
            .from(coachingProposals)
            .leftJoin(coachingDecisions, eq(coachingDecisions.proposalId, coachingProposals.id))
            .where(eq(coachingProposals.userId, studentId))
            .orderBy(desc(coachingProposals.createdAt))
            .limit(15)
        : [];
      const checkInEvents = await tx
        .select({ answeredAt: checkIns.answeredAt })
        .from(checkIns)
        .where(and(eq(checkIns.userId, studentId), eq(checkIns.status, 'ANSWERED')))
        .orderBy(desc(checkIns.answeredAt))
        .limit(30);
      const [followUp] = canReadHealth
        ? await tx
            .select({
              weekStart: weeklyReviews.weekStart,
              status: weeklyReviews.status,
              record: weeklyReviews.record,
            })
            .from(weeklyReviews)
            .where(
              and(
                eq(weeklyReviews.userId, studentId),
                gte(weeklyReviews.createdAt, new Date(Date.now() - 14 * 86_400_000)),
              ),
            )
            .orderBy(desc(weeklyReviews.weekStart))
            .limit(1)
        : [];
      const subscriptionRows = await tx
        .select({
          createdAt: subscriptions.createdAt,
          status: subscriptions.status,
          plan: subscriptions.plan,
          trialEndsAt: subscriptions.trialEndsAt,
          currentPeriodStart: subscriptions.currentPeriodStart,
          canceledAt: subscriptions.canceledAt,
        })
        .from(subscriptions)
        .where(eq(subscriptions.userId, studentId))
        .orderBy(desc(subscriptions.createdAt))
        .limit(5);
      const [quality] = await tx
        .select({
          blocked: sql<number>`count(*) filter (where ${conversations.validationPassed} = false)::int`,
          validated: sql<number>`count(*) filter (where ${conversations.validationPassed} is not null)::int`,
        })
        .from(conversations)
        .where(eq(conversations.userId, studentId));
      const conversationDays = canReadHealth
        ? await tx
            .select({
              day: this.localDay(conversations.createdAt),
              messages: sql<number>`count(*)::int`,
              at: sql<Date>`max(${conversations.createdAt})`,
            })
            .from(conversations)
            .where(and(eq(conversations.userId, studentId), gte(conversations.createdAt, since)))
            .groupBy(sql`1`)
        : [];
      await this.audit.append(tx, {
        actorId: actor.userId,
        userId: studentId,
        action: canReadHealth ? 'STUDENT_DETAIL_VIEWED_WITH_HEALTH' : 'STUDENT_DETAIL_VIEWED',
        entityType: 'student',
        entityId: studentId,
        changes: { periodDays },
      });
      return {
        row,
        anamnesisRows,
        trainingPlan,
        nutritionPlan,
        modalities: (profile?.profile?.modalities ?? []).map((m) => m.modality),
        goal,
        adherence,
        checkinStats,
        executions,
        cases,
        decisions,
        checkInEvents,
        subscriptionRows,
        quality,
        conversationDays,
        followUp,
      };
    });
    if (!raw) throw new NotFoundException('Aluno não encontrado.');
    const { row } = raw;
    const photoAssessment = canReadHealth
      ? await readStudentPhotoAssessments(this.db, actor, studentId)
      : null;

    const firstSession = raw.anamnesisRows.at(-1) ?? null;
    const acquisition =
      firstSession?.firstTouchAt != null
        ? {
            ...canonicalChannel(firstSession.utmSource, firstSession.utmMedium),
            campaign: firstSession.utmCampaign,
            content: firstSession.utmContent,
            referrerHost: firstSession.referrerHost,
            capturedAt: firstSession.firstTouchAt.toISOString(),
          }
        : null;

    const at = (value: Date | string | null) => this.date(value);
    const events: ControlCenterTimelineEvent[] = [];
    const push = (
      when: Date | null,
      kind: ControlCenterTimelineEvent['kind'],
      code: ControlCenterTimelineEvent['code'],
      params: ControlCenterTimelineEvent['params'] = {},
    ) => {
      if (when) events.push({ at: when.toISOString(), kind, code, params });
    };
    for (const item of raw.anamnesisRows) {
      push(
        item.createdAt,
        'ANAMNESIS',
        'ANAMNESIS_STARTED',
        item === firstSession ? { origin: attributionLabel(acquisition) } : {},
      );
      push(item.submittedAt, 'ANAMNESIS', 'ANAMNESIS_SUBMITTED', { status: item.status });
    }
    if (raw.trainingPlan) {
      push(at(raw.trainingPlan.publishedAt), 'PLAN', 'PLAN_PUBLISHED', {
        version: raw.trainingPlan.version,
      });
    }
    for (const execution of raw.executions) {
      if (execution.status === 'COMPLETED' || execution.status === 'PARTIAL') {
        push(at(execution.finishedAt), 'TRAINING', 'SESSION_COMPLETED', {
          modality: execution.modality,
          status: execution.status,
        });
      }
    }
    for (const item of raw.checkInEvents) push(at(item.answeredAt), 'CHECKIN', 'CHECKIN_ANSWERED');
    for (const item of raw.subscriptionRows) {
      push(item.createdAt, 'SUBSCRIPTION', 'SUBSCRIPTION_CREATED', {
        status: item.status,
        plan: item.plan,
      });
      push(at(item.trialEndsAt), 'SUBSCRIPTION', 'TRIAL_ENDED');
      push(at(item.currentPeriodStart), 'SUBSCRIPTION', 'PAID_PERIOD_STARTED', { plan: item.plan });
      push(at(item.canceledAt), 'SUBSCRIPTION', 'SUBSCRIPTION_CANCELED');
    }
    for (const item of raw.cases) {
      push(item.createdAt, 'EXCEPTION', 'EXCEPTION_OPENED', {
        kind: item.kind,
        summary: item.summary,
      });
      push(at(item.resolvedAt), 'EXCEPTION', 'EXCEPTION_RESOLVED', { kind: item.kind });
    }
    for (const item of raw.conversationDays) {
      push(at(item.at), 'CONVERSATION', 'CONVERSATION_DAY', { messages: item.messages });
    }
    events.sort((a, b) => b.at.localeCompare(a.at));

    const adherence = raw.adherence ?? { planned: 0, done: 0 };
    const sent = raw.checkinStats?.sent ?? 0;
    const answered = raw.checkinStats?.answered ?? 0;
    const strategy = raw.goal?.strategy?.title ?? null;
    const declaredGoal = raw.goal?.declared?.primary ?? null;
    const painReports = raw.executions.flatMap((execution) =>
      execution.painReports.map((pain) => ({
        at: (at(execution.finishedAt) ?? new Date()).toISOString(),
        text: `${pain.region}: ${pain.intensity}/10`,
      })),
    );

    return this.envelope(
      {
        student: {
          id: row.id,
          name: row.name,
          email: row.email,
          phoneNumber: row.phoneNumber,
          status: row.status,
          subscriptionStatus: row.subscriptionStatus,
          subscriptionPlan: row.subscriptionPlan,
          planStatus: row.planStatus,
          enrolledAt:
            (raw.anamnesisRows.find((a) => a.submittedAt) ?? null)?.submittedAt?.toISOString() ??
            null,
          churnRisk: assessChurnRisk({
            lastInboundAt: this.date(row.lastInboundAt),
            unansweredCheckinSentAt: this.date(row.unansweredCheckinSentAt),
            renewalAt: this.date(row.renewalAt),
          }),
          anamnesisStatus: row.anamnesisStatus,
          acquisition,
          plan: {
            training: raw.trainingPlan
              ? {
                  version: raw.trainingPlan.version,
                  publishedAt: at(raw.trainingPlan.publishedAt)?.toISOString() ?? null,
                }
              : null,
            nutrition: raw.nutritionPlan
              ? {
                  version: raw.nutritionPlan.version,
                  publishedAt: at(raw.nutritionPlan.publishedAt)?.toISOString() ?? null,
                }
              : null,
            strategy,
            goal: declaredGoal,
            modalities: raw.modalities,
          },
          adherence: {
            windowDays: 28,
            planned: adherence.planned,
            done: adherence.done,
            rate:
              adherence.planned === 0
                ? this.unavailable('PERCENT', 'Nenhuma sessão agendada nos últimos 28 dias.')
                : this.metric(
                    Math.round((adherence.done / adherence.planned) * 1000) / 10,
                    'PERCENT',
                    'AVAILABLE',
                    'Sessões concluídas sobre as agendadas e já vencidas nos últimos 28 dias.',
                  ),
          },
          checkins: {
            sent,
            answered,
            responseRate:
              sent === 0
                ? this.unavailable('PERCENT', 'Nenhum check-in enviado.')
                : this.metric(
                    Math.round((answered / sent) * 1000) / 10,
                    'PERCENT',
                    'AVAILABLE',
                    'Adesão declarada: check-ins respondidos sobre os enviados.',
                  ),
          },
          executions: raw.executions.slice(0, 10).map((execution) => ({
            id: execution.id,
            performedOn: execution.performedOn,
            modality: execution.modality,
            status: execution.status,
            rpe: execution.rpe,
            durationMinutes: execution.durationMinutes,
          })),
          exceptions: raw.cases
            .filter((item) => item.status !== 'RESOLVED')
            .map((item) => ({
              id: item.id,
              kind: item.kind,
              priority: item.priority,
              domain: item.domain,
              summary: item.summary,
              createdAt: item.createdAt.toISOString(),
            })),
          decisions: raw.decisions.map((item) => ({
            action: item.action,
            verdict: item.verdict,
            decidedBy: item.decidedBy,
            createdAt: item.createdAt.toISOString(),
          })),
          timeline: events,
          aiQuality: {
            blockedRate: this.blockedRate(raw.quality?.blocked ?? 0, raw.quality?.validated ?? 0),
            blocked: raw.quality?.blocked ?? 0,
            validated: raw.quality?.validated ?? 0,
          },
          health:
            canReadHealth && photoAssessment
              ? { parqState: row.parqState, painReports, photoAssessment }
              : null,
          followUp: raw.followUp
            ? {
                weekStart: raw.followUp.weekStart,
                status: raw.followUp.record.status,
                summary: raw.followUp.record.summary,
                recovery: raw.followUp.record.analyses?.recovery ?? null,
                habits: raw.followUp.record.analyses?.habits ?? null,
              }
            : null,
        },
      },
      [
        'A ficha lê o Estado do Aluno: plano e estratégia vigentes, adesão verificada (sessões), adesão declarada (check-ins), decisões automáticas e humanas e casos da fila.',
        canReadHealth
          ? 'Esta leitura de saúde foi registrada na trilha de auditoria.'
          : 'Seu papel não lê dados de saúde: dor, PAR-Q, decisões e casos da fila não são enviados.',
      ],
    );
  }

  private blockedRate(blocked: number, validated: number): ControlCenterMetric {
    if (validated === 0) {
      return this.unavailable(
        'PERCENT',
        'Nenhuma resposta passou pela validação de compliance ainda; não há denominador.',
      );
    }
    return this.metric(
      (blocked / validated) * 100,
      'PERCENT',
      'AVAILABLE',
      'Respostas bloqueadas pela validação de compliance sobre o total validado. Concentração num aluno indica que a IA está falhando com aquele perfil.',
    );
  }

  private date(value: Date | string | null): Date | null {
    if (!value) return null;
    const parsed = value instanceof Date ? value : new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  async system(): Promise<ControlCenterSystemResponse> {
    const since = new Date(Date.now() - INSIGHT_WINDOW_DAYS * 86_400_000);
    const [database, redis, db] = await Promise.all([
      this.databaseHealth.ping().catch(() => null),
      this.redisHealth.ping().catch(() => null),
      this.db.runAsSystem(async (tx) => {
        const [ai] = await tx
          .select({
            total: sql<number>`count(*)::int`,
            completed: sql<number>`count(*) filter (where ${modelRuns.status} = 'COMPLETED')::int`,
            failed: sql<number>`count(*) filter (where ${modelRuns.status} = 'FAILED')::int`,
            primaryRoute: sql<number>`count(*) filter (where ${modelRuns.status} = 'COMPLETED' and ${modelRuns.attempt} = 1)::int`,
            samples: sql<number>`count(${modelRuns.latencyMs})::int`,
            p50: this.percentile(0.5, modelRuns.latencyMs),
            p95: this.percentile(0.95, modelRuns.latencyMs),
            p99: this.percentile(0.99, modelRuns.latencyMs),
          })
          .from(modelRuns)
          .where(gte(modelRuns.createdAt, since));

        const planRows = (await tx.execute(sql`
          select
            count(*)::int as delivered,
            count(*) filter (where plan.created_at - a.submitted_at <= interval '2 hours')::int as within_sla
          from anamnesis_sessions a
          join lateral (
            select tp.created_at from training_plans tp
            where tp.user_id = a.user_id and tp.created_at >= a.submitted_at
            order by tp.created_at asc limit 1
          ) plan on true
          where a.submitted_at >= ${since.toISOString()}::timestamptz
        `)) as unknown as Array<{ delivered: number; within_sla: number }>;
        const plans = planRows[0] ?? { delivered: 0, within_sla: 0 };

        const byModel = await tx
          .select({
            model: sql<string | null>`${modelRuns.model}`,
            jobType: sql<string>`${modelRuns.taskId}`,
            samples: sql<number>`count(${modelRuns.latencyMs})::int`,
            p50: this.percentile(0.5, modelRuns.latencyMs),
            p95: this.percentile(0.95, modelRuns.latencyMs),
            p99: this.percentile(0.99, modelRuns.latencyMs),
          })
          .from(modelRuns)
          .where(and(gte(modelRuns.createdAt, since), isNotNull(modelRuns.latencyMs)))
          .groupBy(modelRuns.model, modelRuns.taskId);

        const aiDaily = await tx
          .select({
            day: this.localDay(modelRuns.createdAt),
            total: this.percentile(0.95, modelRuns.latencyMs),
          })
          .from(modelRuns)
          .where(and(gte(modelRuns.createdAt, since), isNotNull(modelRuns.latencyMs)))
          .groupBy(sql`1`);

        const [whatsapp] = await tx
          .select({
            samples: sql<number>`count(${conversations.latencyMs})::int`,
            p50: this.percentile(0.5, conversations.latencyMs),
            p95: this.percentile(0.95, conversations.latencyMs),
            p99: this.percentile(0.99, conversations.latencyMs),
            withinSla: sql<number>`count(*) filter (where ${conversations.latencyMs} <= 30000)::int`,
          })
          .from(conversations)
          .where(
            and(
              gte(conversations.createdAt, since),
              eq(conversations.direction, 'OUTBOUND'),
              isNotNull(conversations.latencyMs),
            ),
          );

        const whatsappDaily = await tx
          .select({
            day: this.localDay(conversations.createdAt),
            total: this.percentile(0.95, conversations.latencyMs),
          })
          .from(conversations)
          .where(
            and(
              gte(conversations.createdAt, since),
              eq(conversations.direction, 'OUTBOUND'),
              isNotNull(conversations.latencyMs),
            ),
          )
          .groupBy(sql`1`);

        return { ai, plans, byModel, aiDaily, whatsapp, whatsappDaily };
      }),
    ]);

    const ai = db.ai;
    const callsWithOutcome = (ai?.completed ?? 0) + (ai?.failed ?? 0);
    return this.envelope(
      {
        databaseLatency: database
          ? this.metric(
              database.latencyMs,
              'MILLISECONDS',
              'AVAILABLE',
              'Latência do SELECT 1 via PgBouncer.',
            )
          : this.unavailable('MILLISECONDS', 'Probe do PostgreSQL falhou.'),
        redisLatency: redis
          ? this.metric(
              redis.latencyMs,
              'MILLISECONDS',
              'AVAILABLE',
              'Latência do PING ao master descoberto por Sentinel.',
            )
          : this.unavailable('MILLISECONDS', 'Probe do Redis falhou.'),
        aiJobs: this.metric(
          ai?.total ?? 0,
          'COUNT',
          'AVAILABLE',
          `Chamadas de modelo registradas nos últimos ${INSIGHT_WINDOW_DAYS} dias.`,
        ),
        aiFailures: this.metric(
          ai?.failed ?? 0,
          'COUNT',
          'AVAILABLE',
          'Chamadas em que todas as rotas do nível falharam.',
        ),
        aiLatency: this.percentiles(
          ai,
          'Tempo que o modelo levou para responder, só a chamada de IA, sem fila nem WhatsApp.',
          'Nenhuma chamada de modelo registrou latência na janela.',
        ),
        aiLatencyByModel: db.byModel.map((row) => ({
          model: row.model ?? 'não registrado',
          jobType: row.jobType,
          samples: row.samples,
          p50: this.nullableNumber(row.p50),
          p95: this.nullableNumber(row.p95),
          p99: this.nullableNumber(row.p99),
        })),
        aiLatencyP95Daily: this.fillDays(this.roundSeries(db.aiDaily)),
        whatsappLatency: this.percentiles(
          db.whatsapp,
          'Tempo que o aluno de fato espera pela resposta no WhatsApp, inclui fila, IA e envio.',
          'Nenhuma mensagem enviada registrou latência ponta-a-ponta na janela.',
        ),
        whatsappLatencyP95Daily: this.fillDays(this.roundSeries(db.whatsappDaily)),
        slos: [
          this.slo({
            key: 'PLAN_DELIVERY',
            title: 'Plano entregue em até 2 horas',
            objective: 'De cada 100 planos gerados, ao menos 95 ficam prontos em até 2 horas.',
            explanation:
              'Mede o tempo entre o envio da anamnese e a publicação do plano. É a promessa feita ao aluno no cadastro.',
            targetPercent: 95,
            good: db.plans.within_sla,
            total: db.plans.delivered,
          }),
          this.slo({
            key: 'COACH_RESPONSE',
            title: 'Resposta no WhatsApp em até 30 segundos',
            objective:
              'De cada 100 respostas enviadas no WhatsApp, ao menos 95 chegam em até 30 segundos.',
            explanation:
              'Conta o tempo que o aluno espera, do envio da pergunta até a resposta chegar, não só o tempo do modelo.',
            targetPercent: 95,
            good: db.whatsapp?.withinSla ?? 0,
            total: db.whatsapp?.samples ?? 0,
          }),
          this.slo({
            key: 'MODEL_SUCCESS',
            title: 'Chamadas de IA que terminam bem',
            objective: 'Ao menos 99 de cada 100 chamadas de modelo terminam sem erro.',
            explanation:
              'Cada tarefa dos agentes (plano, conversa, leitura de imagem, revisão) é uma chamada. Aqui entram as que falharam em todas as rotas do nível.',
            targetPercent: 99,
            good: ai?.completed ?? 0,
            total: callsWithOutcome,
          }),
          this.slo({
            key: 'MODEL_PRIMARY_ROUTE',
            title: 'Chamadas atendidas pela rota preferida',
            objective: 'Ao menos 95 de cada 100 chamadas respondem na primeira rota do nível.',
            explanation:
              'Quando a rota preferida cai, o sistema usa a seguinte (failover). Muito failover é sinal de fornecedor instável ou sem crédito.',
            targetPercent: 95,
            good: ai?.primaryRoute ?? 0,
            total: callsWithOutcome,
          }),
        ],
        pendingCapabilities: [
          {
            title: 'Histórico de incidentes e disponibilidade real (uptime)',
            reason:
              'A plataforma mede a si mesma no instante da consulta; não existe registro do que ficou fora do ar antes.',
            dependency: 'Registro de incidentes e probe externo contínuo',
            plannedFor: 'Sprint 9',
          },
          {
            title: 'Rastro ponta-a-ponta de uma requisição (tracing distribuído)',
            reason:
              'Dá para ver quanto demorou cada etapa isolada, mas não seguir uma mesma mensagem por todos os serviços.',
            dependency: 'Instrumentação OpenTelemetry e coletor',
            plannedFor: 'Fase 6: Infraestrutura',
          },
        ],
      },
      [
        `Percentis e SLOs cobrem os últimos ${INSIGHT_WINDOW_DAYS} dias em ${TIMEZONE}.`,
        'Latência de IA é o tempo do modelo; latência de WhatsApp é o tempo que o aluno espera. São coisas diferentes e aparecem separadas.',
        'Percentis saem de `percentile_cont` sobre a latência já persistida em cada chamada de modelo e em cada mensagem, não dependem de OpenTelemetry.',
        'Orçamento de erro acima de 100% significa meta estourada no período: é sinal de parar de entregar novidade e consertar.',
      ],
    );
  }

  async integration(): Promise<ControlCenterIntegrationResponse> {
    if (!this.evolution.hasCredentials()) {
      return this.envelope({
        whatsapp: {
          configured: false,
          instanceName: null,
          status: 'NOT_CONFIGURED' as const,
          qrCodeBase64: null,
        },
      });
    }
    const instanceName = await this.evolution.currentInstanceName().catch(() => null);
    const status = instanceName
      ? await this.evolution.connectionState(instanceName).catch(() => 'DISCONNECTED' as const)
      : ('NOT_CONFIGURED' as const);
    const qrCodeBase64 =
      status === 'CONNECTING' && instanceName
        ? await this.evolution.fetchQrCode(instanceName).catch(() => null)
        : null;
    if (status === 'CONNECTED' && instanceName) {
      await this.evolution.ensureWebhookConfigured(instanceName);
    }
    const server = await this.evolutionServer();
    return this.envelope({
      whatsapp: { configured: true, instanceName, status, qrCodeBase64, server },
    });
  }

  private async evolutionServer() {
    const [info, latest] = await Promise.all([
      this.evolution.serverInfo().catch(() => ({ version: null, whatsappWebVersion: null })),
      latestEvolutionRelease().catch(() => null),
    ]);
    return {
      version: info.version,
      whatsappWebVersion: info.whatsappWebVersion,
      latestVersion: latest?.version ?? null,
      latestPublishedAt: latest?.publishedAt ?? null,
      updateAvailable:
        info.version !== null &&
        latest !== null &&
        compareVersions(latest.version, info.version) > 0,
    };
  }

  async logoutWhatsapp(actor: AuthenticatedUser): Promise<ControlCenterIntegrationResponse> {
    if (!this.evolution.hasCredentials()) {
      throw new BadRequestException('A Evolution não está configurada.');
    }
    const instanceName = await this.evolution.currentInstanceName();
    if (!instanceName) throw new BadRequestException('Nenhuma instância para desconectar.');
    await this.evolution.logout(instanceName);
    await this.db.runAsSystem((tx) =>
      this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action: 'whatsapp.instance.logout',
        entityType: 'whatsapp_instance',
        entityId: actor.userId,
        changes: { instanceName },
      }),
    );
    return this.integration();
  }

  async createWhatsappInstance(rawBody: unknown): Promise<ControlCenterIntegrationResponse> {
    const parsed = strictSafeParse(createWhatsappInstanceSchema, rawBody);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'INVALID_INPUT', issues: parsed.error.issues });
    }
    const result = await this.evolution.createInstance(parsed.data.instanceName);
    return this.envelope({
      whatsapp: {
        configured: true,
        instanceName: parsed.data.instanceName,
        status: result.status,
        qrCodeBase64: result.qrCodeBase64,
      },
    });
  }

  private percentile(fraction: number, column: SQLWrapper) {
    return sql<
      string | number | null
    >`percentile_cont(${fraction}) within group (order by ${column})`;
  }

  private percentiles(
    row: { samples: number; p50: unknown; p95: unknown; p99: unknown } | undefined,
    definition: string,
    emptyReason: string,
  ) {
    const samples = row?.samples ?? 0;
    if (!row || samples === 0) {
      return {
        samples: 0,
        p50: this.unavailable('MILLISECONDS', emptyReason),
        p95: this.unavailable('MILLISECONDS', emptyReason),
        p99: this.unavailable('MILLISECONDS', emptyReason),
      };
    }
    const at = (label: string, value: unknown) =>
      this.metric(
        this.number(value as string | number | null),
        'MILLISECONDS',
        'AVAILABLE',
        `${label} ${definition} Amostra: ${samples} registros na janela.`,
      );
    return {
      samples,
      p50: at('Metade das vezes é mais rápido que isso.', row.p50),
      p95: at('95 de cada 100 vezes é mais rápido que isso.', row.p95),
      p99: at('99 de cada 100 vezes é mais rápido que isso.', row.p99),
    };
  }

  private slo(input: {
    key: string;
    title: string;
    objective: string;
    explanation: string;
    targetPercent: number;
    good: number;
    total: number;
  }) {
    const { good, total, targetPercent } = input;
    if (total === 0) {
      return {
        ...this.sloBase(input),
        currentPercent: null,
        samples: 0,
        errorBudgetConsumedPercent: null,
        status: 'UNKNOWN' as const,
      };
    }
    const currentPercent = (Math.max(good, 0) / total) * 100;
    const budget = 100 - targetPercent;
    const consumed = budget <= 0 ? 0 : ((100 - currentPercent) / budget) * 100;
    const errorBudgetConsumedPercent = Math.max(0, Math.round(consumed * 10) / 10);
    return {
      ...this.sloBase(input),
      currentPercent: Math.round(currentPercent * 100) / 100,
      samples: total,
      errorBudgetConsumedPercent,
      status:
        errorBudgetConsumedPercent >= 100
          ? ('RED' as const)
          : errorBudgetConsumedPercent >= 75
            ? ('YELLOW' as const)
            : ('GREEN' as const),
    };
  }

  private sloBase(input: {
    key: string;
    title: string;
    objective: string;
    explanation: string;
    targetPercent: number;
  }) {
    return {
      key: input.key,
      title: input.title,
      objective: input.objective,
      explanation: input.explanation,
      targetPercent: input.targetPercent,
    };
  }

  private roundSeries(rows: Array<{ day: string; total: unknown }>) {
    return rows.map((row) => ({
      day: row.day,
      total: Math.max(0, Math.round(this.number(row.total as string | number | null))),
    }));
  }

  private nullableNumber(value: string | number | null | undefined): number | null {
    return value == null ? null : this.number(value);
  }

  async finance(): Promise<ControlCenterFinanceResponse> {
    const data = await this.db.runAsSystem(async (tx) => {
      const [row] = await tx
        .select({
          active: sql<number>`count(*) filter (where ${subscriptions.status} = 'ACTIVE')::int`,
          contractedMrr: sql<string>`coalesce(sum(case
            when ${subscriptions.status} <> 'ACTIVE' then 0
            when ${subscriptions.plan} = 'MONTHLY' then ${subscriptions.priceCents} / 100.0
            when ${subscriptions.plan} = 'QUARTERLY' then ${subscriptions.priceCents} / 300.0
            when ${subscriptions.plan} = 'SEMIANNUAL' then ${subscriptions.priceCents} / 600.0
            when ${subscriptions.plan} = 'ANNUAL' then ${subscriptions.priceCents} / 1200.0
            else 0 end), 0)`,
        })
        .from(subscriptions);

      const planRows = await tx
        .select({
          plan: subscriptions.plan,
          active: sql<number>`count(*)::int`,
          contractedBrl: sql<string>`coalesce(sum(${subscriptions.priceCents}), 0) / 100.0`,
        })
        .from(subscriptions)
        .where(eq(subscriptions.status, 'ACTIVE'))
        .groupBy(subscriptions.plan);

      const renewalRows = await tx
        .select({
          month: sql<string>`to_char(${subscriptions.currentPeriodEnd} at time zone ${TIMEZONE}, 'YYYY-MM')`,
          plan: subscriptions.plan,
          subscriptions: sql<number>`count(*)::int`,
          amountBrl: sql<string>`coalesce(sum(${subscriptions.priceCents}), 0) / 100.0`,
        })
        .from(subscriptions)
        .where(
          and(
            eq(subscriptions.status, 'ACTIVE'),
            sql`${subscriptions.currentPeriodEnd} >= now()`,
            sql`${subscriptions.currentPeriodEnd} < now() + ${this.days(RENEWAL_HORIZON_DAYS)}`,
          ),
        )
        .groupBy(sql`1`, subscriptions.plan)
        .orderBy(sql`1`, subscriptions.plan);

      const atRiskRows = await tx
        .select({
          subscriptionId: subscriptions.id,
          plan: subscriptions.plan,
          currentPeriodEnd: subscriptions.currentPeriodEnd,
          amountBrl: sql<string>`${subscriptions.priceCents} / 100.0`,
        })
        .from(subscriptions)
        .where(
          and(
            eq(subscriptions.status, 'ACTIVE'),
            sql`${subscriptions.currentPeriodEnd} >= now()`,
            sql`${subscriptions.currentPeriodEnd} < now() + ${this.days(AT_RISK_WINDOW_DAYS)}`,
            sql`not exists (
              select 1 from ${conversations} c
              where c.user_id = ${subscriptions.userId}
                and c.direction = 'INBOUND'
                and c.created_at >= now() - ${this.days(RISK_SILENCE_DAYS)}
            )`,
          ),
        )
        .orderBy(subscriptions.currentPeriodEnd)
        .limit(100);

      const churnRows = await tx
        .select({
          reason: sql<string>`coalesce(nullif(btrim(${subscriptions.cancelReason}), ''), 'NAO_INFORMADO')`,
          total: sql<number>`count(*)::int`,
          last90Days: sql<number>`count(*) filter (
            where ${subscriptions.canceledAt} >= now() - ${this.days(RENEWAL_HORIZON_DAYS)}
          )::int`,
        })
        .from(subscriptions)
        .where(isNotNull(subscriptions.canceledAt))
        .groupBy(sql`1`)
        .orderBy(sql`2 desc`);

      const aiRows = (await tx.execute(sql`
        select
          coalesce(model, 'DESCONHECIDO') as model,
          count(*)::int as jobs,
          coalesce(sum(tokens_input), 0)::int as tokens_input,
          coalesce(sum(tokens_output), 0)::int as tokens_output,
          count(*) filter (where cost_brl > 0)::int as priced_jobs,
          coalesce(sum(cost_brl), 0)::float8 as cost_brl
        from model_runs
        where created_at >= now() - ${this.days(AI_COST_WINDOW_DAYS)}
        group by 1
      `)) as unknown as Array<{
        model: string;
        jobs: number;
        tokens_input: number;
        tokens_output: number;
        priced_jobs: number;
        cost_brl: number;
      }>;

      const costIntelligenceRows = (await tx.execute(sql`
        with ai_usage as (
          select
            mr.user_id,
            count(*) filter (where mr.cost_brl = 0 and mr.status = 'COMPLETED')::int as unpriced_ai_jobs,
            coalesce(sum(mr.cost_brl), 0)::float8 as ai_cost_brl
          from model_runs mr
          where mr.user_id is not null
            and mr.created_at >= now() - ${this.days(AI_COST_WINDOW_DAYS)}
          group by mr.user_id
        ), whatsapp_usage as (
          select c.user_id, count(*)::int as whatsapp_units
          from conversations c
          where c.direction = 'OUTBOUND'
            and c.created_at >= now() - ${this.days(AI_COST_WINDOW_DAYS)}
          group by c.user_id
        ), active_days as (
          select activity.user_id, count(distinct activity.day)::int as active_user_days
          from (
            select mr.user_id, (mr.created_at at time zone ${TIMEZONE})::date as day
            from model_runs mr
            where mr.user_id is not null
              and mr.created_at >= now() - ${this.days(AI_COST_WINDOW_DAYS)}
            union
            select c.user_id, (c.created_at at time zone ${TIMEZONE})::date as day
            from conversations c
            where c.created_at >= now() - ${this.days(AI_COST_WINDOW_DAYS)}
          ) activity
          group by activity.user_id
        )
        select
          d.user_id,
          d.active_user_days,
          coalesce(a.ai_cost_brl, 0)::float8 as ai_cost_brl,
          coalesce(a.unpriced_ai_jobs, 0)::int as unpriced_ai_jobs,
          coalesce(w.whatsapp_units, 0)::int as whatsapp_units
        from active_days d
        left join ai_usage a on a.user_id = d.user_id
        left join whatsapp_usage w on w.user_id = d.user_id
      `)) as unknown as Array<{
        user_id: string;
        active_user_days: number;
        ai_cost_brl: number;
        unpriced_ai_jobs: number;
        whatsapp_units: number;
      }>;

      const expenseRows = await tx
        .select({
          month: sql<string>`to_char(${expenses.occurredOn}, 'YYYY-MM')`,
          category: expenses.category,
          amountCents: sql<string>`sum(${expenses.amountCents})`,
        })
        .from(expenses)
        .where(sql`${expenses.occurredOn} >= date_trunc('month', now() - interval '11 months')`)
        .groupBy(sql`1`, expenses.category)
        .orderBy(sql`1`);

      const paymentRows = await tx
        .select({
          month: sql<string>`to_char(${payments.occurredAt} at time zone ${TIMEZONE}, 'YYYY-MM')`,
          grossCents: sql<string>`coalesce(sum(${payments.amountCents}), 0)`,
          netCents: sql<string>`coalesce(sum(${payments.netAmountCents}), 0)`,
          settlements: sql<number>`count(*) filter (where ${payments.status} = 'SETTLED')::int`,
          failures: sql<number>`count(*) filter (where ${payments.status} = 'FAILED')::int`,
        })
        .from(payments)
        .where(sql`${payments.occurredAt} >= date_trunc('month', now() - interval '11 months')`)
        .groupBy(sql`1`)
        .orderBy(sql`1`);

      const [settlementLag] = await tx
        .select({
          days: sql<
            string | null
          >`avg(extract(epoch from (${payments.occurredAt} - ${subscriptions.currentPeriodStart})) / 86400.0)`,
        })
        .from(payments)
        .innerJoin(subscriptions, eq(payments.subscriptionId, subscriptions.id))
        .where(
          and(
            eq(payments.status, 'SETTLED'),
            isNotNull(subscriptions.currentPeriodStart),
            sql`${payments.occurredAt} >= now() - ${this.days(RENEWAL_HORIZON_DAYS)}`,
          ),
        );

      const paymentExceptionRows = await tx
        .select({
          paymentId: payments.id,
          gateway: payments.gateway,
          status: payments.status,
          amountCents: payments.amountCents,
          occurredAt: payments.occurredAt,
          receivedAt: payments.receivedAt,
        })
        .from(payments)
        .where(isNull(payments.subscriptionId))
        .orderBy(desc(payments.receivedAt))
        .limit(100);

      const currentMonth = new Intl.DateTimeFormat('en-CA', {
        timeZone: TIMEZONE,
        year: 'numeric',
        month: '2-digit',
      }).format(new Date());

      const active = row?.active ?? 0;
      const aiCostByModel = aiRows.map((model) => ({
        model: model.model,
        jobs: Number(model.jobs),
        tokensInput: Number(model.tokens_input),
        tokensOutput: Number(model.tokens_output),
        costBrl: Number(model.priced_jobs) > 0 ? Number(model.cost_brl) : null,
      }));
      const unpricedModels = aiCostByModel.filter((model) => model.costBrl === null);
      const pricedCost = aiCostByModel.reduce((sum, model) => sum + (model.costBrl ?? 0), 0);
      const aiCostUnavailable =
        aiCostByModel.length > 0 && unpricedModels.length === aiCostByModel.length;
      const aiCostDefinition = `Custo calculado dos últimos ${AI_COST_WINDOW_DAYS} dias: soma de \`model_runs.cost_brl\`, já calculado com o preço vigente (tabela \`model_pricing\`) no momento de cada chamada.`;
      const aiCost = aiCostUnavailable
        ? this.unavailable(
            'BRL',
            `Nenhum modelo com chamada no período tem preço vigente em \`model_pricing\` (${unpricedModels.map((model) => model.model).join(', ')}).`,
          )
        : this.metric(pricedCost, 'BRL', 'PROXY', aiCostDefinition);

      const unpricedAiJobs = costIntelligenceRows.reduce(
        (total, item) => total + Number(item.unpriced_ai_jobs),
        0,
      );
      const activeUserDays = costIntelligenceRows.reduce(
        (total, item) => total + Number(item.active_user_days),
        0,
      );
      const whatsappUnitsTotal = costIntelligenceRows.reduce(
        (total, item) => total + Number(item.whatsapp_units),
        0,
      );
      const costIntelligence = {
        windowDays: AI_COST_WINDOW_DAYS,
        activeUserDays,
        aiCostPerActiveUser:
          unpricedAiJobs > 0
            ? null
            : summarizeCostDistribution(
                costIntelligenceRows.map((item) => Number(item.ai_cost_brl)),
              ),
        aiCostPerUserDay:
          activeUserDays === 0 || unpricedAiJobs > 0
            ? this.unavailable(
                'BRL',
                unpricedAiJobs > 0
                  ? `${unpricedAiJobs} job(ns) de IA não têm preço vigente; não há custo completo por usuário-dia.`
                  : 'Não houve atividade mensurável no período para formar o denominador.',
              )
            : this.metric(
                costIntelligenceRows.reduce((total, item) => total + Number(item.ai_cost_brl), 0) /
                  activeUserDays,
                'BRL',
                'PROXY',
                `Custo calculado de IA ÷ ${activeUserDays} dias de titulares com conversa ou trabalho de IA nos últimos ${AI_COST_WINDOW_DAYS} dias.`,
              ),
        whatsappUnitsPerActiveUser: summarizeCostDistribution(
          costIntelligenceRows.map((item) => Number(item.whatsapp_units)),
        ),
        whatsappUnitsTotal,
        unpricedAiJobs,
      };

      const entryCohorts = await this.entryCohorts(tx);

      const atRiskTotal = atRiskRows.reduce((sum, item) => sum + this.number(item.amountBrl), 0);

      const brl = (cents: string | number | null) => this.number(cents) / 100;
      const costByCategory = Object.entries(
        expenseRows.reduce<Record<string, number>>((acc, item) => {
          acc[item.category] = (acc[item.category] ?? 0) + brl(item.amountCents);
          return acc;
        }, {}),
      )
        .map(([category, amountBrl]) => ({ category: category as ExpenseCategory, amountBrl }))
        .sort((a, b) => b.amountBrl - a.amountBrl);
      const costByMonth = Object.entries(
        expenseRows.reduce<Record<string, number>>((acc, item) => {
          acc[item.month] = (acc[item.month] ?? 0) + brl(item.amountCents);
          return acc;
        }, {}),
      )
        .map(([month, amountBrl]) => ({ month, amountBrl }))
        .sort((a, b) => a.month.localeCompare(b.month));
      const hasExpenses = expenseRows.length > 0;

      const receivedRevenueByMonth = paymentRows.map((item) => ({
        month: item.month,
        grossBrl: brl(item.grossCents),
        netBrl: brl(item.netCents),
        settlements: Number(item.settlements),
      }));
      const monthPayments = paymentRows.find((item) => item.month === currentMonth);
      const hasPayments = paymentRows.length > 0;
      const receivedGrossBrl = brl(monthPayments?.grossCents ?? 0);
      const receivedNetBrl = brl(monthPayments?.netCents ?? 0);
      const gatewayFeeBrl = receivedGrossBrl - receivedNetBrl;
      const attempts =
        Number(monthPayments?.settlements ?? 0) + Number(monthPayments?.failures ?? 0);

      const gatewayFeeByMonth = paymentRows
        .map((item) => ({
          month: item.month,
          amountBrl: brl(item.grossCents) - brl(item.netCents),
        }))
        .filter((item) => item.amountBrl !== 0);
      if (gatewayFeeByMonth.length > 0) {
        const totalFee = gatewayFeeByMonth.reduce((sum, item) => sum + item.amountBrl, 0);
        const existing = costByCategory.find((item) => item.category === 'GATEWAY_PAGAMENTO');
        if (existing) existing.amountBrl += totalFee;
        else costByCategory.push({ category: 'GATEWAY_PAGAMENTO', amountBrl: totalFee });
        costByCategory.sort((a, b) => b.amountBrl - a.amountBrl);
        for (const fee of gatewayFeeByMonth) {
          const month = costByMonth.find((item) => item.month === fee.month);
          if (month) month.amountBrl += fee.amountBrl;
          else costByMonth.push({ month: fee.month, amountBrl: fee.amountBrl });
        }
        costByMonth.sort((a, b) => a.month.localeCompare(b.month));
      }

      const monthExpense = costByMonth.find((item) => item.month === currentMonth)?.amountBrl ?? 0;

      return {
        activeSubscriptions: this.metric(
          active,
          'COUNT',
          'AVAILABLE',
          'Assinaturas ativas, sem PII do titular.',
        ),
        contractedMrr: this.metric(
          this.number(row?.contractedMrr),
          'BRL',
          'AVAILABLE',
          'Receita mensal contratada normalizada pelo período do plano (MRR = preço do plano ÷ meses do plano).',
        ),
        aiCost,
        aiCostPerActiveUser:
          active === 0 || aiCostUnavailable
            ? this.unavailable(
                'BRL',
                'Sem assinatura ativa (ou sem modelo precificado) não há denominador para o custo de IA por usuário.',
              )
            : this.metric(
                pricedCost / active,
                'BRL',
                'PROXY',
                `Custo de IA dos últimos ${AI_COST_WINDOW_DAYS} dias dividido pelas assinaturas ativas.`,
              ),
        whatsappCost: this.unavailable(
          'BRL',
          'O provedor de WhatsApp ainda não persiste custo por mensagem.',
        ),
        infrastructureCost: hasExpenses
          ? this.metric(
              costByCategory.find((item) => item.category === 'INFRA')?.amountBrl ?? 0,
              'BRL',
              'AVAILABLE',
              'Soma das despesas lançadas na categoria INFRA nos últimos 12 meses (líquido de estornos).',
            )
          : this.unavailable(
              'BRL',
              'Nenhuma despesa lançada ainda, `expenses` existe, mas está vazia.',
            ),
        totalExpense: hasExpenses
          ? this.metric(
              monthExpense,
              'BRL',
              'AVAILABLE',
              'Despesa do mês corrente por competência (`occurred_on`), líquida de estornos.',
            )
          : this.unavailable('BRL', 'Nenhuma despesa lançada ainda.'),
        expensePerActiveUser:
          !hasExpenses || active === 0
            ? this.unavailable(
                'BRL',
                'Sem despesa lançada (ou sem assinatura ativa como denominador) não há custo por usuário.',
              )
            : this.metric(
                monthExpense / active,
                'BRL',
                'AVAILABLE',
                'Despesa do mês corrente dividida pelas assinaturas ativas, o custo por usuário ativo/mês do unit economics.',
              ),
        receivedRevenue: hasPayments
          ? this.metric(
              receivedGrossBrl,
              'BRL',
              'AVAILABLE',
              'Bruto efetivamente liquidado no gateway no mês corrente, por data de liquidação (`occurred_at`), já líquido de estornos e chargebacks (que entram como linha negativa). Não é receita contratada.',
            )
          : this.unavailable(
              'BRL',
              'Nenhuma liquidação registrada ainda, `payments` existe, mas está vazia (nenhum webhook de pagamento chegou).',
            ),
        partnerDistribution: this.unavailable(
          'BRL',
          'Distribuição por sócio passou a existir na US-8.7 e é exibida em Sócios & Distribuição, sob `control_center.partners.read` (somente ADMIN), fora do alcance do papel financeiro por decisão de governança, não por falta de dado.',
        ),
        customerAcquisitionCost: this.unavailable(
          'BRL',
          'CAC passou a existir na US-8.6 e é publicado por canal em Marketing → Aquisição & Canais, com a janela de atribuição declarada. Não há CAC consolidado aqui porque o investimento é registrado por canal.',
        ),
        revenueAtRisk30d: this.metric(
          atRiskTotal,
          'BRL',
          'PROXY',
          `Preço contratado das assinaturas ativas que vencem em ${AT_RISK_WINDOW_DAYS} dias sem nenhuma mensagem recebida do titular há ${RISK_SILENCE_DAYS} dias.`,
        ),
        entryCohorts: entryCohorts.cohorts,
        suppressedCohorts: entryCohorts.suppressed,
        renewalCalendar: renewalRows.map((slice) => ({
          month: slice.month,
          plan: slice.plan,
          subscriptions: slice.subscriptions,
          amountBrl: this.number(slice.amountBrl),
        })),
        subscriptionsAtRisk: atRiskRows.map((item) => ({
          subscriptionId: item.subscriptionId,
          plan: item.plan,
          currentPeriodEnd: (item.currentPeriodEnd ?? new Date()).toISOString(),
          amountBrl: this.number(item.amountBrl),
          riskSignal: `Sem mensagem recebida há ${RISK_SILENCE_DAYS} dias`,
        })),
        churnByReason: churnRows,
        mrrByPlan: planRows.map((plan) => {
          const mrr = this.number(plan.contractedBrl) / (PLAN_MONTHS[plan.plan] ?? 1);
          return {
            plan: plan.plan,
            activeSubscriptions: plan.active,
            mrrBrl: mrr,
            arrBrl: mrr * 12,
          };
        }),
        aiCostByModel,
        costByCategory,
        costByMonth,
        costIntelligence,

        receivedRevenueByMonth,
        projection: buildFinancialProjection(costByMonth, receivedRevenueByMonth, currentMonth),
        delinquencyRate:
          attempts === 0
            ? this.unavailable(
                'PERCENT',
                'Nenhuma cobrança tentada no mês corrente, sem denominador não há taxa de inadimplência (zero seria lido como "ninguém deixou de pagar").',
              )
            : this.metric(
                (Number(monthPayments?.failures ?? 0) / attempts) * 100,
                'PERCENT',
                'AVAILABLE',
                'Cobranças que falharam sobre o total de tentativas (falhas + liquidações) do mês corrente, por data do evento no gateway.',
              ),
        averageSettlementDays:
          settlementLag?.days == null
            ? this.unavailable(
                'COUNT',
                'Nenhuma liquidação vinculada a uma assinatura com período iniciado no horizonte, não há de onde medir o prazo.',
              )
            : this.metric(
                this.number(settlementLag.days),
                'COUNT',
                'AVAILABLE',
                `Média, em dias, entre o início do período contratado e a liquidação no gateway, sobre as cobranças liquidadas dos últimos ${RENEWAL_HORIZON_DAYS} dias.`,
              ),
        gatewayFee: hasPayments
          ? this.metric(
              gatewayFeeBrl,
              'BRL',
              'AVAILABLE',
              'Taxa retida pelo gateway no mês corrente = bruto liquidado − líquido creditado. Aparece também em Custos, na categoria GATEWAY_PAGAMENTO.',
            )
          : this.unavailable('BRL', 'Nenhuma liquidação registrada ainda.'),
        gatewayFeePercent:
          !hasPayments || receivedGrossBrl === 0 || gatewayFeeBrl === 0
            ? this.unavailable(
                'PERCENT',
                'O gateway não informou taxa nas liquidações do mês (bruto igual ao líquido), exibir 0% seria afirmar que não há taxa.',
              )
            : this.metric(
                (gatewayFeeBrl / receivedGrossBrl) * 100,
                'PERCENT',
                'AVAILABLE',
                'Taxa efetiva do gateway no mês = taxa retida ÷ bruto liquidado.',
              ),
        paymentExceptions: paymentExceptionRows.map((item) => ({
          paymentId: item.paymentId,
          gateway: item.gateway,
          status: item.status,
          amountBrl: item.amountCents / 100,
          occurredAt: (item.occurredAt ?? new Date()).toISOString(),
          receivedAt: (item.receivedAt ?? new Date()).toISOString(),
        })),
      };
    });
    return this.envelope(data, [
      'Nenhum identificador de titular é retornado; a lista de risco usa o id da assinatura.',
      `Calendário de renovação cobre ${RENEWAL_HORIZON_DAYS} dias de receita contratada a vencer, não é projeção de vendas novas.`,
      'MRR = preço do plano ÷ meses do plano; ARR = MRR × 12. Receita contratada, não caixa recebido.',
      'Custo de IA usa o preço de `model_pricing` vigente na data de cada job (não o preço de hoje) e câmbio fixo.',
      `Inteligência de custos usa ${AI_COST_WINDOW_DAYS} dias: média estima o total esperado; P50/P90/P95 mostram o usuário típico e a cauda. O intervalo de confiança da média só aparece com 50+ titulares ativos.`,
      'Unidades WhatsApp contam mensagens outbound observadas em `conversations`; com Evolution são volume simulado, não custo faturado. Nenhum texto de conversa ou identificador de aluno é retornado.',
      'Receita CONTRATADA e receita RECEBIDA são grandezas distintas e nunca devem ser somadas: a diferença entre elas é inadimplência, falha de cartão e prazo de liquidação.',
      'Liquidação sem assinatura correspondente não é descartada: fica em `paymentExceptions` até ser conciliada à mão.',
      'Estorno e chargeback são linha nova de sinal contrário em `payments`, a linha da cobrança original nunca é alterada, e por isso as somas já saem líquidas.',
      'Custo por categoria/mês cobre 12 meses por competência (`occurred_on`), líquido de estornos, correção de lançamento é estorno + relançamento, nunca edição.',
      'Coorte mensal de entrada: mês da primeira entrada em trial; "retido" = assinatura hoje ACTIVE. Coortes com menos de 10 entradas são omitidas.',
      'Coorte marcada como reconstruída vem do backfill de `subscriptions` (actor BACKFILL), não de evento observado, comparar com coorte observada exige essa ressalva.',
    ]);
  }

  async compliance(): Promise<ControlCenterComplianceResponse> {
    const data = await this.db.runAsSystem(async (tx) => {
      const [consentCounts] = await tx
        .select({
          active: sql<number>`count(*) filter (where ${consents.accepted} = true and ${consents.revokedAt} is null)::int`,
          revoked: sql<number>`count(*) filter (where ${consents.revokedAt} is not null)::int`,
        })
        .from(consents);
      const [healthReads] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(auditLogs)
        .where(eq(auditLogs.action, 'HEALTH_DATA_VIEWED'));
      const recent = await tx
        .select({
          id: auditLogs.id,
          actorId: auditLogs.actorId,
          subjectId: auditLogs.userId,
          action: auditLogs.action,
          entityType: auditLogs.entityType,
          entityId: auditLogs.entityId,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .orderBy(desc(auditLogs.createdAt))
        .limit(100);
      return {
        activeConsents: this.metric(
          consentCounts?.active ?? 0,
          'COUNT',
          'AVAILABLE',
          'Provas de consentimento aceitas e não revogadas.',
        ),
        revokedConsents: this.metric(
          consentCounts?.revoked ?? 0,
          'COUNT',
          'AVAILABLE',
          'Provas de consentimento revogadas.',
        ),
        auditedHealthReads: this.metric(
          healthReads?.total ?? 0,
          'COUNT',
          'AVAILABLE',
          'Eventos imutáveis de leitura de dados de saúde.',
        ),
        privacyRequests: this.unavailable(
          'COUNT',
          'Solicitações LGPD ainda não possuem workflow persistido.',
        ),
        recentAuditEvents: recent.map((event) => ({
          ...event,
          createdAt: event.createdAt.toISOString(),
        })),
      };
    });
    return this.envelope(data, [
      'A projeção omite IP, user-agent, conteúdo e alterações detalhadas.',
      'Workflow de solicitações LGPD ainda não existe.',
    ]);
  }

  private async auditListAccess(
    tx: TenantTransaction,
    actor: AuthenticatedUser,
    action: string,
    entityType: string,
    recordCount: number,
  ): Promise<void> {
    await this.audit.append(tx, {
      actorId: actor.userId,
      userId: actor.userId,
      action,
      entityType,
      entityId: actor.userId,
      changes: { purpose: 'control_center_list', role: actor.role, recordCount },
    });
  }

  private latestSubscriptionStatus() {
    return sql<string | null>`(
      select s.status::text from ${subscriptions} s
      where s.user_id = users.id order by s.created_at desc limit 1
    )`;
  }

  private latestSubscriptionPlan() {
    return sql<string | null>`(
      select s.plan::text from ${subscriptions} s
      where s.user_id = users.id order by s.created_at desc limit 1
    )`;
  }

  private latestPlanStatus() {
    return sql<string | null>`(
      select p.status::text from ${trainingPlans} p
      where p.user_id = users.id order by p.created_at desc limit 1
    )`;
  }

  private localDay(column: SQLWrapper) {
    return sql<string>`to_char(${column} at time zone ${TIMEZONE}, 'YYYY-MM-DD')`;
  }

  private days(count: number) {
    if (!Number.isInteger(count) || count < 0) {
      throw new RangeError(`intervalo em dias inválido: ${count}`);
    }
    return sql`make_interval(days => ${count}::int)`;
  }

  private localPart(part: 'dow' | 'hour', column: SQLWrapper) {
    const field = part === 'dow' ? sql`dow` : sql`hour`;
    return sql<number>`extract(${field} from ${column} at time zone ${TIMEZONE})::int`;
  }

  private fillDays(rows: Array<{ day: string; total: number }>) {
    const counts = new Map(rows.map((row) => [row.day, Number(row.total)]));
    const points: Array<{ date: string; value: number }> = [];
    for (let offset = INSIGHT_WINDOW_DAYS - 1; offset >= 0; offset -= 1) {
      const date = DAY_FORMATTER.format(new Date(Date.now() - offset * 86_400_000));
      points.push({ date, value: counts.get(date) ?? 0 });
    }
    return points;
  }

  private fillHeatmap(rows: Array<{ dayOfWeek: number; hour: number; total: number }>) {
    const counts = new Map(rows.map((row) => [`${row.dayOfWeek}:${row.hour}`, Number(row.total)]));
    const cells: Array<{ dayOfWeek: number; hour: number; value: number }> = [];
    for (let dayOfWeek = 0; dayOfWeek < 7; dayOfWeek += 1) {
      for (let hour = 0; hour < 24; hour += 1) {
        const total = counts.get(`${dayOfWeek}:${hour}`) ?? 0;
        cells.push({ dayOfWeek, hour, value: total < MINIMUM_SEGMENT_SIZE ? 0 : total });
      }
    }
    return cells;
  }

  private readonly lifecycleCte = sql`
    with entry as (
      select user_id,
             min(occurred_at) as started,
             bool_or(actor = 'BACKFILL') as reconstructed
      from ${userStatusTransitions}
      where to_status = 'TRIAL_STARTED'
      group by user_id
    ),
    conv as (
      select user_id, min(occurred_at) as converted_at
      from ${userStatusTransitions}
      where to_status = 'CONVERTED'
      group by user_id
    )
  `;

  private async trialConversion(tx: TenantTransaction): Promise<ControlCenterTrialConversion> {
    const [row] = await tx.execute<{
      trials: number;
      converted: number;
      median_days: string | null;
      reconstructed: number;
    }>(sql`
      ${this.lifecycleCte}
      select
        count(*)::int as trials,
        count(conv.user_id)::int as converted,
        percentile_cont(0.5) within group (
          order by extract(epoch from (conv.converted_at - entry.started)) / 86400.0
        ) as median_days,
        count(*) filter (where entry.reconstructed)::int as reconstructed
      from entry
      -- Conversão anterior à entrada não é conversão desta coorte (dado reconstruído com
      -- datas fora de ordem existe): sem o predicado a mediana sairia negativa.
      left join conv on conv.user_id = entry.user_id and conv.converted_at >= entry.started
    `);

    const trials = row?.trials ?? 0;
    const converted = row?.converted ?? 0;
    if (trials < MINIMUM_SEGMENT_SIZE) {
      return {
        status: 'UNAVAILABLE',
        trialsStarted: null,
        converted: null,
        conversionRatePercent: null,
        medianDaysToConversion: null,
        reconstructedEntries: 0,
        reason: `Menos de ${MINIMUM_SEGMENT_SIZE} entradas em trial registradas: publicar a taxa permitiria reidentificação.`,
      };
    }
    return {
      status: 'AVAILABLE',
      trialsStarted: trials,
      converted,
      conversionRatePercent: Math.round((converted / trials) * 1000) / 10,
      medianDaysToConversion:
        row?.median_days === null || row?.median_days === undefined
          ? null
          : Math.round(this.number(row.median_days) * 10) / 10,
      reconstructedEntries: row?.reconstructed ?? 0,
      reason: null,
    };
  }

  private async entryCohorts(tx: TenantTransaction): Promise<{
    cohorts: ControlCenterEntryCohort[];
    suppressed: number;
  }> {
    const rows = await tx.execute<{
      month: string;
      cohort_size: number;
      converted: number;
      retained: number;
      reconstructed: boolean;
    }>(sql`
      ${this.lifecycleCte}
      select
        to_char(entry.started at time zone ${TIMEZONE}, 'YYYY-MM') as month,
        count(*)::int as cohort_size,
        count(conv.user_id)::int as converted,
        count(*) filter (where s.status = 'ACTIVE')::int as retained,
        bool_or(entry.reconstructed) as reconstructed
      from entry
      left join conv on conv.user_id = entry.user_id and conv.converted_at >= entry.started
      left join ${subscriptions} s on s.user_id = entry.user_id
      group by 1
      order by 1
    `);

    const all = [...rows];
    const publishable = all.filter((row) => row.cohort_size >= MINIMUM_SEGMENT_SIZE);
    return {
      suppressed: all.length - publishable.length,
      cohorts: publishable.map((row) => ({
        month: row.month,
        cohortSize: row.cohort_size,
        converted: row.converted,
        conversionRatePercent: Math.round((row.converted / row.cohort_size) * 1000) / 10,
        retained: row.retained,
        retentionPercent: Math.round((row.retained / row.cohort_size) * 1000) / 10,
        reconstructed: row.reconstructed,
      })),
    };
  }

  private async channelEconomics(
    tx: TenantTransaction,
    publishable: AcquisitionChannel[],
    matureCohorts: number,
  ): Promise<{ economics: ChannelEconomics[]; mediaInvestmentBrl: number }> {
    const originRows = await tx.execute<{
      source: string | null;
      medium: string | null;
      students: number;
      converted: number;
      received_cents: string;
    }>(sql`
      with origin as (
        select distinct on (a.user_id)
               a.user_id, a.utm_source as source, a.utm_medium as medium,
               a.created_at as signed_up_at
        from ${anamnesisSessions} a
        where a.user_id is not null and a.first_touch_at is not null
        order by a.user_id, a.created_at
      ),
      conv as (
        select user_id, min(occurred_at) as converted_at
        from ${userStatusTransitions}
        where to_status = 'CONVERTED'
        group by user_id
      )
      select o.source, o.medium,
             count(*)::int as students,
             count(*) filter (
               where c.converted_at is not null
                 and c.converted_at <= o.signed_up_at + ${ATTRIBUTION_WINDOW_DAYS} * interval '1 day'
             )::int as converted,
             coalesce(sum(pay.cents), 0)::text as received_cents
      from origin o
      left join conv c on c.user_id = o.user_id
      -- Estorno e chargeback já são linha negativa em \`payments\`: somar a coluna devolve o
      -- líquido recebido sem nenhum CASE. Só \`FAILED\` fica de fora (nunca entrou dinheiro).
      left join lateral (
        select coalesce(sum(p.amount_cents), 0) as cents
        from ${payments} p
        where p.user_id = o.user_id and p.status <> 'FAILED'
      ) pay on true
      group by 1, 2
    `);

    const spendRows = await tx
      .select({
        channel: adSpend.channel,
        cents: sql<string>`coalesce(sum(${adSpend.amountCents}), 0)::text`,
      })
      .from(adSpend)
      .groupBy(adSpend.channel);
    const spendByChannel = new Map(spendRows.map((row) => [row.channel, this.number(row.cents)]));
    const mediaInvestmentBrl =
      spendRows.reduce((sum, row) => sum + this.number(row.cents), 0) / 100;

    const [observed] = await tx
      .select({
        months: sql<number>`count(distinct to_char(${payments.occurredAt} at time zone ${TIMEZONE}, 'YYYY-MM'))::int`,
      })
      .from(payments)
      .where(sql`${payments.status} <> 'FAILED'`);
    const observedMonths = Math.max(1, observed?.months ?? 0);
    const hasPayments = (observed?.months ?? 0) > 0;

    const byKey = new Map<string, { students: number; converted: number; receivedCents: number }>();
    for (const row of originRows) {
      const canonical = canonicalChannel(row.source, row.medium);
      const key = canonical.mapped ? canonical.channel : `${UNMAPPED_CHANNEL}:${canonical.raw}`;
      const current = byKey.get(key) ?? { students: 0, converted: 0, receivedCents: 0 };
      byKey.set(key, {
        students: current.students + row.students,
        converted: current.converted + row.converted,
        receivedCents: current.receivedCents + this.number(row.received_cents),
      });
    }

    const economics = publishable.map((channel): ChannelEconomics => {
      const key = channel.mapped ? channel.channel : `${UNMAPPED_CHANNEL}:${channel.raw}`;
      const totals = byKey.get(key) ?? { students: 0, converted: 0, receivedCents: 0 };
      const investmentCents = channel.mapped ? (spendByChannel.get(channel.channel) ?? 0) : 0;
      return {
        channel: channel.channel,
        mapped: channel.mapped,
        students: channel.count,
        ...this.economicMetrics({
          label: 'canal',
          converted: totals.converted,
          receivedCents: totals.receivedCents,
          investmentCents,
          hasPayments,
          matureCohorts,
          observedMonths,
        }),
      };
    });

    return { economics, mediaInvestmentBrl };
  }

  private economicMetrics(input: {
    label: string;
    converted: number;
    receivedCents: number;
    investmentCents: number;
    hasPayments: boolean;
    matureCohorts: number;
    observedMonths: number;
  }): Omit<ChannelEconomics, 'channel' | 'mapped' | 'students'> {
    const invested = input.investmentCents > 0;
    const investmentBrl = invested ? input.investmentCents / 100 : null;
    const receivedBrl = input.receivedCents / 100;
    const noInvestment = `Nenhum investimento lançado para ${input.label}, então não há como calcular o custo.`;
    const cac =
      !invested || investmentBrl === null
        ? this.unavailable('BRL', noInvestment)
        : input.converted === 0
          ? this.unavailable(
              'BRL',
              `Investimento registrado, mas nenhum convertido em ${input.label} dentro da janela de ${ATTRIBUTION_WINDOW_DAYS} dias.`,
            )
          : this.metric(
              investmentBrl / input.converted,
              'BRL',
              'AVAILABLE',
              `Investimento em mídia ÷ convertidos de ${input.label}.`,
            );
    const receivedRevenue = input.hasPayments
      ? this.metric(
          receivedBrl,
          'BRL',
          'AVAILABLE',
          `Receita efetivamente liquidada atribuída a ${input.label}, líquida de estornos e chargebacks.`,
        )
      : this.unavailable('BRL', 'Nenhuma liquidação registrada em `payments` ainda.');
    const roas =
      !invested || investmentBrl === null
        ? this.unavailable('RATIO', noInvestment)
        : !input.hasPayments
          ? this.unavailable('RATIO', 'Sem liquidação registrada não existe retorno a dividir.')
          : this.metric(
              receivedBrl / investmentBrl,
              'RATIO',
              'AVAILABLE',
              `Receita recebida atribuída a ${input.label} ÷ investimento em mídia.`,
            );
    const ltvStatus = input.matureCohorts >= 3 ? 'AVAILABLE' : 'PROXY';
    const ltvBase = `LTV de ${input.label} sustentado por ${input.matureCohorts} coorte(s) com ao menos ${MATURE_COHORT_MONTHS} meses.`;
    const ltv =
      !input.hasPayments || input.converted === 0
        ? this.unavailable(
            'BRL',
            `Sem convertidos com liquidação em ${input.label} não há base para LTV.`,
          )
        : this.metric(receivedBrl / input.converted, 'BRL', ltvStatus, ltvBase);
    const ltvToCac =
      ltv.value === null || cac.value === null || cac.value === 0
        ? this.unavailable('RATIO', invested ? 'Falta LTV ou CAC para a razão.' : noInvestment)
        : this.metric(
            ltv.value / cac.value,
            'RATIO',
            ltvStatus,
            `LTV ÷ CAC de ${input.label}, meta ≥ ${LTV_TO_CAC_TARGET}.`,
          );
    const monthlyArpu = ltv.value === null ? null : ltv.value / input.observedMonths;
    const paybackMonths =
      cac.value === null || monthlyArpu === null || monthlyArpu <= 0
        ? this.unavailable(
            'MONTHS',
            invested
              ? 'Sem CAC ou receita mensal por convertido não há prazo de retorno.'
              : noInvestment,
          )
        : this.metric(
            cac.value / monthlyArpu,
            'MONTHS',
            ltvStatus,
            `CAC ÷ receita média mensal por convertido, meta ≤ ${PAYBACK_TARGET_MONTHS} meses.`,
          );
    let signal: ChannelSignal = 'UNKNOWN';
    if (ltvToCac.value !== null && paybackMonths.value !== null) {
      signal =
        ltvToCac.value >= LTV_TO_CAC_TARGET && paybackMonths.value <= PAYBACK_TARGET_MONTHS
          ? 'GREEN'
          : ltvToCac.value >= 1
            ? 'ATTENTION'
            : 'CRITICAL';
    }
    return {
      converted: input.converted,
      investmentBrl,
      investmentStatus: invested ? 'INVESTED' : 'NO_DIRECT_INVESTMENT',
      cac,
      receivedRevenue,
      roas,
      ltv,
      ltvToCac,
      paybackMonths,
      signal,
    };
  }

  private metric(
    value: number,
    unit: MetricUnit,
    status: ControlCenterMetric['status'],
    definition: string,
  ): ControlCenterMetric {
    return { value, unit, status, definition };
  }

  private marketingMetric(value: number, definition: string): ControlCenterMetric {
    if (value > 0 && value < MINIMUM_SEGMENT_SIZE) {
      return this.unavailable(
        'COUNT',
        `${definition} Suprimida por privacidade (n<${MINIMUM_SEGMENT_SIZE}).`,
      );
    }
    return this.metric(value, 'COUNT', 'AVAILABLE', definition);
  }

  private unavailable(unit: MetricUnit, definition: string): ControlCenterMetric {
    return { value: null, unit, status: 'UNAVAILABLE', definition };
  }

  private number(value: string | number | null | undefined): number {
    const parsed = Number(value ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private envelope<T>(data: T, dataQuality: string[] = []) {
    return {
      data,
      meta: { generatedAt: new Date().toISOString(), timezone: TIMEZONE, dataQuality },
    };
  }
}

export function compareVersions(a: string, b: string): number {
  const parse = (value: string) => {
    const [core = '', pre] = value.replace(/^v/, '').split('-', 2);
    return { parts: core.split('.').map((part) => Number(part) || 0), pre: pre ?? null };
  };
  const left = parse(a);
  const right = parse(b);
  for (let i = 0; i < Math.max(left.parts.length, right.parts.length); i += 1) {
    const diff = (left.parts[i] ?? 0) - (right.parts[i] ?? 0);
    if (diff !== 0) return diff;
  }
  if (left.pre === right.pre) return 0;
  if (left.pre === null) return 1;
  if (right.pre === null) return -1;
  return left.pre.localeCompare(right.pre);
}
