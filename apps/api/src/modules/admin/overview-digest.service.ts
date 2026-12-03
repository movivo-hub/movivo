import { Injectable } from '@nestjs/common';
import {
  ControlCenterCapability as Capability,
  EXPENSE_CATEGORY_LABELS,
  paymentMethodLabel,
  planLabel,
  type ControlCenterMetric,
  type ControlCenterPillarSummary,
  type ControlCenterSystemResponse,
  type ExpenseCategory,
  type OverviewCategory,
  type OverviewDigestResponse,
  type OverviewKpi,
  type OverviewRevenueMonth,
  type OverviewSegment,
  type OverviewTab,
  type OverviewTile,
  type OverviewTone,
  type PrivacyOverviewResponse,
  type ResultDashboardResponse,
  type RevenueDashboardResponse,
  type SystemOpsResponse,
} from '@movivo/shared';
import { sql } from 'drizzle-orm';

import { TenantDatabase } from '../../core/database/tenant-database.service';
import { roleHasCapabilities } from '../auth/capabilities';
import type { AuthenticatedUser } from '../auth/jwt.strategy';
import { ControlCenterService } from './control-center.service';
import { FinanceDashboardService } from './finance-dashboard/finance-dashboard.service';
import { PrivacyOverviewService } from './system/privacy-overview.service';
import { SystemOpsService } from './system/system-ops.service';

const TIMEZONE = 'America/Sao_Paulo' as const;

const QUEUE_KINDS = ['PROTOCOL_REVIEW', 'DECISION_FAILURE'] as const;

const ALERT_KIND_LABEL: Readonly<Record<string, string>> = {
  SAFETY: 'Segurança',
  NO_APPLICABLE_POLICY: 'Decisão humana',
  STUDENT_REVIEW_REQUEST: 'Pedido do aluno',
  CONVERSATION_TAKEOVER: 'Conversa assumida',
  MEDICAL_EXAM: 'Exame',
};

const VENDOR_LABEL: Readonly<Record<string, string>> = {
  DEEPSEEK: 'DeepSeek',
  ANTHROPIC: 'Anthropic',
  OPENAI: 'OpenAI',
  GEMINI: 'Gemini',
  GROQ: 'Groq',
};

const KNOWLEDGE_STATUS_LABEL: Readonly<Record<string, string>> = {
  PUBLISHED: 'Publicados',
  READY_FOR_REVIEW: 'Para revisar',
  APPROVED: 'Aprovados',
  PROCESSING: 'Processando',
  INDEXING: 'Indexando',
  QUARANTINED: 'Em quarentena',
  FAILED: 'Com falha',
  REJECTED: 'Recusados',
  ARCHIVED: 'Arquivados',
};

const SLO_LABEL = {
  GREEN: 'Na meta',
  YELLOW: 'Perto do limite',
  RED: 'Fora da meta',
  UNKNOWN: 'Sem amostra',
};
const SLO_TONE: Record<keyof typeof SLO_LABEL, OverviewTone> = {
  GREEN: 'OK',
  YELLOW: 'ATTENTION',
  RED: 'CRITICAL',
  UNKNOWN: 'NEUTRAL',
};

type Row = Record<string, unknown>;

const int = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : 0;
};

export interface DigestCounts {
  studentsTotal: number;
  studentsNew30: number;
  subActive: number;
  subTrial: number;
  subPending: number;
  subNone: number;
  workouts7: number;
  workoutsPrev7: number;
  trained7: number;
  completed7: number;
  partial7: number;
  checkins7: number;
  signups30: number;
  signupsPrev30: number;
  signupsDone30: number;
  signupsOpen30: number;
  queueMandatory: number;
  queueOptional: number;
  queueInReview: number;
  queueResolved7: number;
  alertsResolved7: number;
  parqBlocked: number;
  messagesIn7: number;
  messagesOut7: number;
  talked7: number;
  aiPaused: number;
  runs30: number;
  runsFailed30: number;
  postsIdea: number;
  postsDraft: number;
  postsReady: number;
  postsPublished30: number;
  postsNext7: number;
  networks: number;
  couponsBrand: number;
  couponsInfluencer: number;
  redemptions30: number;
  influencersActive: number;
  payoutsPendingCents: number;
  exercises: number;
  faqs: number;
  secretsFailing: number;
  secretsTotal: number;
  audit24h: number;
  alertsByKind: Array<{ kind: string; total: number }>;
  runsByVendor: Array<{ vendor: string | null; total: number }>;
  knowledgeByStatus: Array<{ status: string; total: number }>;
}

@Injectable()
export class OverviewDigestService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly controlCenter: ControlCenterService,
    private readonly finance: FinanceDashboardService,
    private readonly ops: SystemOpsService,
    private readonly privacy: PrivacyOverviewService,
  ) {}

  async digest(actor: AuthenticatedUser): Promise<OverviewDigestResponse> {
    const can = (...capabilities: Capability[]) => roleHasCapabilities(actor.role, capabilities);
    const readsFinance = can(Capability.FINANCE_READ);
    const system =
      can(Capability.SYSTEM_READ) || can(Capability.AI_CONFIG_READ)
        ? this.controlCenter.system()
        : undefined;

    const [overview, counts, revenue, result, queues, privacy, systemData] = await Promise.all([
      this.controlCenter.overview(actor, system),
      this.counts(),
      readsFinance ? this.finance.revenue() : Promise.resolve(null),
      readsFinance ? this.finance.result() : Promise.resolve(null),
      can(Capability.SYSTEM_READ) ? this.ops.queueCounts() : Promise.resolve(null),
      can(Capability.COMPLIANCE_READ, Capability.AUDIT_READ)
        ? this.privacy.overview()
        : Promise.resolve(null),
      system ?? Promise.resolve(null),
    ]);

    const pillars = overview.data.pillars;
    const pillar = (key: ControlCenterPillarSummary['pillar']) =>
      pillars.find((item) => item.pillar === key);

    const categories: OverviewCategory[] = [];
    const students = pillar('STUDENTS');
    if (students) {
      categories.push({
        pillar: 'STUDENTS',
        tabs: [
          this.studentsBase(counts, students),
          this.studentsEngagement(counts, students),
          ...(can(Capability.EXCEPTIONS_READ)
            ? [this.studentsQueue(counts), this.studentsAlerts(counts)]
            : []),
        ],
      });
    }
    if (pillar('FINANCE') && revenue && result) {
      categories.push({
        pillar: 'FINANCE',
        tabs: [
          this.financeRevenue(revenue),
          this.financeSubscriptions(revenue),
          this.financeResult(result),
        ],
      });
    }
    const marketing = pillar('MARKETING');
    if (marketing) {
      categories.push({
        pillar: 'MARKETING',
        tabs: [
          this.marketingAcquisition(counts, marketing),
          this.marketingContent(counts),
          this.marketingPartners(counts),
        ],
      });
    }
    const ai = pillar('AI');
    if (ai) {
      categories.push({
        pillar: 'AI',
        tabs: [this.aiService(counts, ai), this.aiModels(counts, result), this.aiKnowledge(counts)],
      });
    }
    const systemPillar = pillar('SYSTEM');
    if (systemPillar) {
      categories.push({
        pillar: 'SYSTEM',
        tabs: [
          this.systemHealth(systemPillar, systemData, queues),
          this.systemQueues(queues),
          this.systemSecurity(counts, privacy),
        ],
      });
    }

    return {
      data: {
        pillars,
        kpis: this.kpis(counts, revenue, can(Capability.STUDENTS_READ)),
        revenue: revenue && result ? this.revenueSeries(revenue, result) : [],
        categories,
      },
      meta: {
        generatedAt: new Date().toISOString(),
        timezone: TIMEZONE,
        dataQuality: [
          ...overview.meta.dataQuality,
          'Cada número do resumo é o mesmo da tela de destino; as contagens novas (cadastros, treinos, mensagens, casos, conteúdo) são somas diretas do banco.',
        ],
      },
    };
  }

  private kpis(
    counts: DigestCounts,
    revenue: RevenueDashboardResponse | null,
    readsStudents: boolean,
  ): OverviewKpi[] {
    const kpis: OverviewKpi[] = [];
    if (revenue) {
      const previous = revenue.data.monthly.at(-2) ?? null;
      kpis.push(
        {
          key: 'mrr',
          label: 'Receita recorrente (MRR)',
          metric: brl(
            revenue.data.totals.mrrCents,
            'Soma das mensalidades das assinaturas pagantes hoje.',
          ),
          previous: previous ? previous.mrrCents / 100 : null,
          comparedTo: 'mês passado',
          better: 'UP',
          href: '/dashboard/financeiro',
        },
        {
          key: 'paying',
          label: 'Alunos pagantes',
          metric: count(
            revenue.data.totals.payingSubscribers,
            'Assinaturas ativas que já tiveram o primeiro pagamento confirmado.',
          ),
          previous: previous ? previous.payingSubscribers : null,
          comparedTo: 'mês passado',
          better: 'UP',
          href: '/dashboard/financeiro',
        },
      );
    }
    kpis.push({
      key: 'signups',
      label: 'Novos cadastros (30 dias)',
      metric: count(counts.signups30, 'Anamneses iniciadas nos últimos 30 dias.'),
      previous: counts.signupsPrev30,
      comparedTo: '30 dias anteriores',
      better: 'UP',
      href: '/dashboard/analytics',
    });
    if (readsStudents) {
      kpis.push({
        key: 'workouts',
        label: 'Treinos registrados (7 dias)',
        metric: count(
          counts.workouts7,
          'Treinos concluídos ou parciais registrados pelos alunos nos últimos 7 dias.',
        ),
        previous: counts.workoutsPrev7,
        comparedTo: '7 dias anteriores',
        better: 'UP',
        href: '/dashboard/alunos',
      });
    }
    return kpis;
  }

  private revenueSeries(
    revenue: RevenueDashboardResponse,
    result: ResultDashboardResponse,
  ): OverviewRevenueMonth[] {
    const resultByMonth = new Map(result.data.monthly.map((row) => [row.month, row.resultCents]));
    return revenue.data.monthly.map((row) => ({
      month: row.month,
      mrrCents: row.mrrCents,
      receivedCents: row.receivedCents,
      resultCents: resultByMonth.get(row.month) ?? 0,
      payingSubscribers: row.payingSubscribers,
    }));
  }

  private studentsBase(counts: DigestCounts, pillar: ControlCenterPillarSummary): OverviewTab {
    const href = '/dashboard/alunos';
    return {
      key: 'base',
      label: 'Base',
      href,
      caption: 'Situação da assinatura de cada aluno',
      segmentUnit: 'COUNT',
      segments: [
        segment('Assinantes', counts.subActive, 'OK'),
        segment('Em trial', counts.subTrial),
        segment('Pagamento pendente', counts.subPending, 'ATTENTION'),
        segment('Sem assinatura', counts.subNone),
      ],
      tiles: [
        tile(
          'Alunos cadastrados',
          count(counts.studentsTotal, 'Alunos com conta, sem os anonimizados.'),
          href,
        ),
        tile(
          'Novos (30 dias)',
          count(counts.studentsNew30, 'Contas de aluno criadas nos últimos 30 dias.'),
          href,
        ),
        tile(
          'Em trial',
          count(counts.subTrial, 'Alunos cuja assinatura mais recente está em trial.'),
          href,
        ),
        fromDetail(pillar, 'Em risco de cancelamento', 'Em risco', href, 'ATTENTION'),
      ],
    };
  }

  private studentsEngagement(
    counts: DigestCounts,
    pillar: ControlCenterPillarSummary,
  ): OverviewTab {
    const href = '/dashboard/alunos';
    return {
      key: 'engajamento',
      label: 'Engajamento',
      href,
      caption: 'Treinos registrados nos últimos 7 dias',
      segmentUnit: 'COUNT',
      segments: [
        segment('Concluídos', counts.completed7, 'OK'),
        segment('Parciais', counts.partial7),
      ],
      tiles: [
        tile(
          'Treinos (7 dias)',
          count(counts.workouts7, 'Treinos concluídos ou parciais nos últimos 7 dias.'),
          href,
        ),
        tile(
          'Alunos que treinaram',
          count(counts.trained7, 'Alunos distintos com treino registrado nos últimos 7 dias.'),
          href,
        ),
        tile(
          'Check-ins (7 dias)',
          count(counts.checkins7, 'Check-ins diários respondidos nos últimos 7 dias.'),
          href,
        ),
        {
          label: 'Treinos nos 30 primeiros dias',
          metric: pillar.headline.metric,
          text: null,
          tone: 'NEUTRAL',
          href,
        },
      ],
    };
  }

  private studentsQueue(counts: DigestCounts): OverviewTab {
    const href = '/dashboard/fila';
    const open = counts.queueMandatory + counts.queueOptional;
    return {
      key: 'fila',
      label: 'Fila',
      href,
      caption: 'Casos abertos na Fila do Profissional',
      segmentUnit: 'COUNT',
      segments: [
        segment('Revisão obrigatória', counts.queueMandatory, 'ATTENTION'),
        segment('Revisão opcional', counts.queueOptional),
      ],
      tiles: [
        tile(
          'Casos abertos',
          count(open, 'Protocolos e trocas aguardando o profissional.'),
          href,
          open > 0 ? 'ATTENTION' : 'NEUTRAL',
        ),
        tile(
          'Obrigatórios',
          count(counts.queueMandatory, 'Casos que só chegam ao aluno depois da revisão.'),
          href,
        ),
        tile(
          'Em análise',
          count(counts.queueInReview, 'Casos que um profissional já abriu.'),
          href,
        ),
        tile(
          'Resolvidos (7 dias)',
          count(counts.queueResolved7, 'Casos da Fila resolvidos nos últimos 7 dias.'),
          href,
        ),
      ],
    };
  }

  private studentsAlerts(counts: DigestCounts): OverviewTab {
    const href = '/dashboard/alertas';
    const open = counts.alertsByKind.reduce((sum, row) => sum + row.total, 0);
    const safety = counts.alertsByKind.find((row) => row.kind === 'SAFETY')?.total ?? 0;
    return {
      key: 'alertas',
      label: 'Alertas',
      href,
      caption: 'Alertas abertos por tipo',
      segmentUnit: 'COUNT',
      segments: counts.alertsByKind.map((row) =>
        segment(
          ALERT_KIND_LABEL[row.kind] ?? 'Outros',
          row.total,
          row.kind === 'SAFETY' ? 'CRITICAL' : 'NEUTRAL',
        ),
      ),
      tiles: [
        tile(
          'Alertas abertos',
          count(open, 'Casos que pedem um profissional, fora da Fila.'),
          href,
          open > 0 ? 'ATTENTION' : 'NEUTRAL',
        ),
        tile(
          'Segurança',
          count(safety, 'Sinais de segurança ainda não resolvidos.'),
          href,
          safety > 0 ? 'CRITICAL' : 'NEUTRAL',
        ),
        tile(
          'PAR-Q bloqueado',
          count(counts.parqBlocked, 'Anamneses paradas aguardando liberação humana.'),
          href,
          counts.parqBlocked > 0 ? 'CRITICAL' : 'NEUTRAL',
        ),
        tile(
          'Resolvidos (7 dias)',
          count(counts.alertsResolved7, 'Alertas resolvidos nos últimos 7 dias.'),
          href,
        ),
      ],
    };
  }

  private financeRevenue(revenue: RevenueDashboardResponse): OverviewTab {
    const href = '/dashboard/financeiro';
    const totals = revenue.data.totals;
    return {
      key: 'receita',
      label: 'Receita',
      href,
      caption: 'MRR por plano',
      segmentUnit: 'BRL',
      segments: revenue.data.byPlan.map((row) =>
        segment(planLabel(row.plan), Math.max(row.mrrCents, 0) / 100),
      ),
      tiles: [
        tile(
          'MRR',
          brl(totals.mrrCents, 'Receita recorrente mensal das assinaturas pagantes.'),
          href,
        ),
        tile(
          'Recebido no mês',
          brl(totals.receivedThisMonthCents, 'Bruto que entrou no mês, sem estornos.'),
          href,
        ),
        tile(
          'Em atraso',
          brl(totals.pastDueMrrCents, 'Mensalidades de assinaturas com pagamento atrasado.'),
          href,
          totals.pastDueMrrCents > 0 ? 'ATTENTION' : 'NEUTRAL',
        ),
        tile(
          'Cancelados no mês',
          count(totals.canceledThisMonth, 'Assinaturas canceladas no mês corrente.'),
          href,
        ),
      ],
    };
  }

  private financeSubscriptions(revenue: RevenueDashboardResponse): OverviewTab {
    const href = '/dashboard/financeiro';
    const totals = revenue.data.totals;
    const conversion =
      totals.trialsEndedLast90d > 0
        ? (totals.trialsConvertedLast90d / totals.trialsEndedLast90d) * 100
        : null;
    const renewals = revenue.data.renewals.reduce((sum, row) => sum + row.subscriptions, 0);
    return {
      key: 'assinaturas',
      label: 'Assinaturas',
      href,
      caption: 'Assinantes por forma de pagamento',
      segmentUnit: 'COUNT',
      segments: revenue.data.byPaymentMethod.map((row) =>
        segment(paymentMethodLabel(row.method), row.subscribers),
      ),
      tiles: [
        tile('Em trial', count(totals.trialing, 'Assinaturas em período de teste.'), href),
        tile(
          'Conversão do trial',
          conversion === null
            ? unavailable('PERCENT', 'Nenhum trial terminou nos últimos 90 dias.')
            : percent(conversion, 'Trials encerrados em 90 dias que viraram assinatura paga.'),
          href,
        ),
        tile(
          'Churn do mês',
          totals.churnRatePercent === null
            ? unavailable('PERCENT', 'Sem pagantes no início do mês para calcular.')
            : percent(
                totals.churnRatePercent,
                'Cancelados no mês sobre os pagantes do início do mês.',
              ),
          href,
        ),
        tile(
          'Renovações (90 dias)',
          count(renewals, 'Assinaturas que renovam nos próximos 90 dias.'),
          href,
        ),
      ],
    };
  }

  private financeResult(result: ResultDashboardResponse): OverviewTab {
    const href = '/dashboard/projecao';
    const month = result.data.monthly.find((row) => row.month === result.data.currentMonth);
    const net = month?.resultCents ?? 0;
    return {
      key: 'resultado',
      label: 'Resultado',
      href,
      caption: 'Custos do mês por categoria',
      segmentUnit: 'BRL',
      segments: result.data.costByCategoryMonth.map((row) =>
        segment(
          EXPENSE_CATEGORY_LABELS[row.category as ExpenseCategory] ?? row.category,
          Math.max(row.amountCents, 0) / 100,
        ),
      ),
      tiles: [
        tile(
          'Receita do mês',
          brl(month?.revenueCents ?? 0, 'Bruto recebido no mês corrente.'),
          href,
        ),
        tile(
          'Custos do mês',
          brl(month?.costCents ?? 0, 'Despesas, anúncios e taxas do mês corrente.'),
          href,
        ),
        tile(
          'Resultado do mês',
          brl(net, 'Receita do mês menos os custos do mês.'),
          href,
          net < 0 ? 'ATTENTION' : 'OK',
        ),
        tile(
          `Custo de IA (${result.data.ai.windowDays} dias)`,
          result.data.ai.costCents === null
            ? unavailable('BRL', 'Sem preço cadastrado para os modelos usados.')
            : brl(result.data.ai.costCents, 'Custo calculado das chamadas de IA no período.'),
          '/dashboard/projecao',
        ),
      ],
    };
  }

  private marketingAcquisition(
    counts: DigestCounts,
    pillar: ControlCenterPillarSummary,
  ): OverviewTab {
    const href = '/dashboard/analytics';
    return {
      key: 'aquisicao',
      label: 'Aquisição',
      href,
      caption: 'Anamneses iniciadas nos últimos 30 dias',
      segmentUnit: 'COUNT',
      segments: [
        segment('Concluídas', counts.signupsDone30, 'OK'),
        segment('Em andamento', counts.signupsOpen30),
        segment(
          'Abandonadas',
          Math.max(counts.signups30 - counts.signupsDone30 - counts.signupsOpen30, 0),
        ),
      ],
      tiles: [
        tile(
          'Cadastros (30 dias)',
          count(counts.signups30, 'Anamneses iniciadas nos últimos 30 dias.'),
          href,
        ),
        fromDetail(pillar, 'Taxa de conclusão da anamnese', 'Conclusão da anamnese', href),
        fromDetail(pillar, 'Conversão do trial', 'Conversão do trial', href),
        fromDetail(pillar, 'CAC do canal principal', 'CAC do canal principal', href),
      ],
    };
  }

  private marketingContent(counts: DigestCounts): OverviewTab {
    const href = '/dashboard/calendario';
    return {
      key: 'conteudo',
      label: 'Conteúdo',
      href,
      caption: 'Publicações no calendário por etapa',
      segmentUnit: 'COUNT',
      segments: [
        segment('Ideias', counts.postsIdea),
        segment('Rascunhos', counts.postsDraft),
        segment('Prontas', counts.postsReady, 'OK'),
      ],
      tiles: [
        tile(
          'Próximos 7 dias',
          count(counts.postsNext7, 'Publicações agendadas para os próximos 7 dias.'),
          href,
        ),
        tile(
          'Publicadas (30 dias)',
          count(counts.postsPublished30, 'Publicações feitas nos últimos 30 dias.'),
          href,
        ),
        tile('Banco de ideias', count(counts.postsIdea, 'Ideias guardadas no calendário.'), href),
        tile(
          'Redes ativas',
          count(counts.networks, 'Redes sociais cadastradas no calendário.'),
          href,
        ),
      ],
    };
  }

  private marketingPartners(counts: DigestCounts): OverviewTab {
    return {
      key: 'parcerias',
      label: 'Parcerias',
      href: '/dashboard/cupons',
      caption: 'Cupons ativos por origem',
      segmentUnit: 'COUNT',
      segments: [
        segment('Da marca', counts.couponsBrand),
        segment('De influenciadores', counts.couponsInfluencer),
      ],
      tiles: [
        tile(
          'Cupons ativos',
          count(
            counts.couponsBrand + counts.couponsInfluencer,
            'Cupons ativos e dentro da validade.',
          ),
          '/dashboard/cupons',
        ),
        tile(
          'Usos (30 dias)',
          count(counts.redemptions30, 'Cupons aplicados em assinaturas nos últimos 30 dias.'),
          '/dashboard/cupons',
        ),
        tile(
          'Influenciadores ativos',
          count(counts.influencersActive, 'Parceiros com contrato ativo.'),
          '/dashboard/influenciadores',
        ),
        tile(
          'Comissões a pagar',
          brl(counts.payoutsPendingCents, 'Comissões lançadas e ainda não pagas.'),
          '/dashboard/influenciadores',
          counts.payoutsPendingCents > 0 ? 'ATTENTION' : 'NEUTRAL',
        ),
      ],
    };
  }

  private aiService(counts: DigestCounts, pillar: ControlCenterPillarSummary): OverviewTab {
    const href = '/dashboard/conversas';
    return {
      key: 'atendimento',
      label: 'Atendimento',
      href,
      caption: 'Mensagens no WhatsApp nos últimos 7 dias',
      segmentUnit: 'COUNT',
      segments: [
        segment('Recebidas', counts.messagesIn7),
        segment('Enviadas', counts.messagesOut7, 'OK'),
      ],
      tiles: [
        tile(
          'Alunos que conversaram',
          count(counts.talked7, 'Alunos que mandaram mensagem nos últimos 7 dias.'),
          href,
        ),
        {
          label: 'Resposta retida',
          metric: pillar.headline.metric,
          text: null,
          tone: pillar.state === 'OK' ? 'NEUTRAL' : 'ATTENTION',
          href: '/dashboard/ia/agentes',
        },
        fromDetail(pillar, 'Resposta no WhatsApp (p95)', 'Tempo de resposta (p95)', href),
        tile(
          'Atendimento pausado',
          count(counts.aiPaused, 'Alunos com o atendimento automático pausado.'),
          href,
          counts.aiPaused > 0 ? 'ATTENTION' : 'NEUTRAL',
        ),
      ],
    };
  }

  private aiModels(counts: DigestCounts, result: ResultDashboardResponse | null): OverviewTab {
    const href = '/dashboard/ia/agentes';
    const failedRate = counts.runs30 > 0 ? (counts.runsFailed30 / counts.runs30) * 100 : null;
    return {
      key: 'modelos',
      label: 'Modelos',
      href,
      caption: 'Chamadas de IA por fornecedor (30 dias)',
      segmentUnit: 'COUNT',
      segments: counts.runsByVendor.map((row) =>
        row.vendor
          ? segment(VENDOR_LABEL[row.vendor] ?? row.vendor, row.total)
          : segment('Sem fornecedor', row.total, 'CRITICAL'),
      ),
      tiles: [
        tile(
          'Chamadas (30 dias)',
          count(counts.runs30, 'Chamadas de modelo nos últimos 30 dias.'),
          href,
        ),
        tile(
          'Com falha',
          failedRate === null
            ? unavailable('PERCENT', 'Sem chamadas no período.')
            : percent(failedRate, 'Chamadas que falharam em todas as tentativas, sobre o total.'),
          href,
          failedRate !== null && failedRate > 5 ? 'ATTENTION' : 'NEUTRAL',
        ),
        tile(
          'Custo (30 dias)',
          result?.data.ai.costCents == null
            ? unavailable(
                'BRL',
                'Custo de IA visível só para quem lê o Financeiro, com preço cadastrado.',
              )
            : brl(
                result.data.ai.costCents,
                'Custo calculado das chamadas de IA nos últimos 30 dias.',
              ),
          href,
        ),
        tile(
          'Custo por chamada',
          result?.data.ai.costCents == null || counts.runs30 === 0
            ? unavailable('BRL', 'Sem custo calculado ou sem chamadas no período.')
            : brl(
                Math.round(result.data.ai.costCents / counts.runs30),
                'Custo de IA dividido pelas chamadas do período.',
              ),
          href,
        ),
      ],
    };
  }

  private aiKnowledge(counts: DigestCounts): OverviewTab {
    const href = '/dashboard/ia/base-conhecimento';
    const published =
      counts.knowledgeByStatus.find((row) => row.status === 'PUBLISHED')?.total ?? 0;
    const review =
      counts.knowledgeByStatus.find((row) => row.status === 'READY_FOR_REVIEW')?.total ?? 0;
    return {
      key: 'conhecimento',
      label: 'Conhecimento',
      href,
      caption: 'Documentos da base por situação',
      segmentUnit: 'COUNT',
      segments: counts.knowledgeByStatus.map((row) =>
        segment(
          KNOWLEDGE_STATUS_LABEL[row.status] ?? row.status,
          row.total,
          row.status === 'PUBLISHED'
            ? 'OK'
            : row.status === 'FAILED' || row.status === 'QUARANTINED'
              ? 'CRITICAL'
              : 'NEUTRAL',
        ),
      ),
      tiles: [
        tile(
          'Documentos publicados',
          count(published, 'Documentos que os agentes podem consultar.'),
          href,
        ),
        tile(
          'Para revisar',
          count(review, 'Documentos aguardando a revisão de um profissional.'),
          href,
          review > 0 ? 'ATTENTION' : 'NEUTRAL',
        ),
        tile(
          'Exercícios',
          count(counts.exercises, 'Exercícios publicados que a IA pode prescrever.'),
          '/dashboard/ia/exercicios',
        ),
        tile(
          'Perguntas frequentes',
          count(counts.faqs, 'Respostas prontas publicadas para os agentes.'),
          href,
        ),
      ],
    };
  }

  private systemHealth(
    pillar: ControlCenterPillarSummary,
    system: ControlCenterSystemResponse | null,
    queues: SystemOpsResponse['data']['queues'] | null,
  ): OverviewTab {
    const href = '/dashboard/sistema';
    const slos = system?.data.slos ?? [];
    const byStatus = (status: keyof typeof SLO_LABEL) =>
      slos.filter((slo) => slo.status === status).length;
    const whatsapp = pillar.signals.find((signal) => signal.label === 'WhatsApp');
    const failed = queues ? queues.reduce((sum, queue) => sum + queue.failed, 0) : null;
    return {
      key: 'saude',
      label: 'Saúde',
      href,
      caption: 'Objetivos de serviço (SLOs) por situação',
      segmentUnit: 'COUNT',
      segments: (['GREEN', 'YELLOW', 'RED', 'UNKNOWN'] as const).map((status) =>
        segment(SLO_LABEL[status], byStatus(status), SLO_TONE[status]),
      ),
      tiles: [
        {
          label: pillar.headline.label,
          metric: pillar.headline.metric,
          text: null,
          tone: pillar.state,
          href,
        },
        fromDetail(pillar, 'Orçamento de erro consumido', 'Margem de erro usada', href),
        {
          label: 'WhatsApp',
          metric: unavailable('COUNT', 'Estado da conexão com o WhatsApp.'),
          text: whatsapp?.text ?? 'Sem leitura',
          tone: whatsapp?.state ?? 'NEUTRAL',
          href: '/dashboard/sistema/integracao',
        },
        tile(
          'Jobs com falha',
          failed === null
            ? unavailable('COUNT', 'Não foi possível ler as filas agora.')
            : count(failed, 'Jobs com falha guardados para reprocessar.'),
          '/dashboard/sistema/filas',
          failed ? 'ATTENTION' : 'NEUTRAL',
        ),
      ],
    };
  }

  private systemQueues(queues: SystemOpsResponse['data']['queues'] | null): OverviewTab {
    const href = '/dashboard/sistema/filas';
    const sum = (key: 'waiting' | 'active' | 'delayed' | 'failed') =>
      queues ? queues.reduce((total, queue) => total + queue[key], 0) : null;
    const value = (key: 'waiting' | 'active' | 'delayed' | 'failed', definition: string) => {
      const total = sum(key);
      return total === null
        ? unavailable('COUNT', 'Não foi possível ler as filas agora.')
        : count(total, definition);
    };
    const failed = sum('failed') ?? 0;
    return {
      key: 'filas',
      label: 'Filas',
      href,
      caption: 'Jobs em todas as filas agora',
      segmentUnit: 'COUNT',
      segments: [
        segment('Aguardando', sum('waiting') ?? 0),
        segment('Em execução', sum('active') ?? 0, 'OK'),
        segment('Agendados', sum('delayed') ?? 0),
        segment('Com falha', failed, 'CRITICAL'),
      ],
      tiles: [
        tile('Aguardando', value('waiting', 'Jobs na fila esperando um trabalhador.'), href),
        tile('Em execução', value('active', 'Jobs sendo processados agora.'), href),
        tile('Agendados', value('delayed', 'Jobs marcados para rodar mais tarde.'), href),
        tile(
          'Com falha',
          value('failed', 'Jobs que falharam e estão guardados.'),
          href,
          failed > 0 ? 'ATTENTION' : 'NEUTRAL',
        ),
      ],
    };
  }

  private systemSecurity(
    counts: DigestCounts,
    privacy: PrivacyOverviewResponse | null,
  ): OverviewTab {
    const controls = privacy?.data.controls ?? [];
    const ok = controls.filter((control) => control.ok).length;
    return {
      key: 'seguranca',
      label: 'Segurança',
      href: '/dashboard/compliance',
      caption: 'Controles de proteção de dados verificados agora',
      segmentUnit: 'COUNT',
      segments: [
        segment('Funcionando', ok, 'OK'),
        segment('Com problema', controls.length - ok, 'CRITICAL'),
      ],
      tiles: [
        {
          label: 'Controles ativos',
          metric: unavailable(
            'COUNT',
            'Gatilhos de auditoria, RLS, cifra, segredos e MFA da equipe.',
          ),
          text: privacy ? `${ok} de ${controls.length}` : 'Sem acesso',
          tone: !privacy ? 'NEUTRAL' : ok === controls.length ? 'OK' : 'CRITICAL',
          href: '/dashboard/compliance',
        },
        tile(
          'Chaves com falha',
          count(counts.secretsFailing, 'Chaves do painel cujo último teste falhou.'),
          '/dashboard/sistema/integracao',
          counts.secretsFailing > 0 ? 'CRITICAL' : 'NEUTRAL',
        ),
        tile(
          'Auditoria (24 h)',
          count(counts.audit24h, 'Eventos gravados na trilha de auditoria nas últimas 24 horas.'),
          '/dashboard/sistema/auditoria',
        ),
        tile(
          'Acesso a saúde (7 dias)',
          privacy
            ? count(
                privacy.data.healthReads.last7d,
                'Leituras de dado de saúde pela equipe nos últimos 7 dias.',
              )
            : unavailable('COUNT', 'Visível para quem lê Compliance e Auditoria.'),
          '/dashboard/compliance',
        ),
      ],
    };
  }

  async counts(): Promise<DigestCounts> {
    return this.db.runAsSystem(async (tx) => {
      const today = sql`(now() at time zone ${TIMEZONE})::date`;
      const queueKinds = sql.join(
        QUEUE_KINDS.map((kind) => sql`${kind}`),
        sql`, `,
      );
      const [row] = (await tx.execute(sql`
        with students as (
          select u.id, u.created_at,
            (select s.status from subscriptions s where s.user_id = u.id
              order by s.created_at desc limit 1) as sub
          from users u where u.role = 'USER' and u.anonymized_at is null
        )
        select
          (select count(*) from students)::int as students_total,
          (select count(*) from students where created_at >= now() - interval '30 days')::int as students_new30,
          (select count(*) from students where sub = 'ACTIVE')::int as sub_active,
          (select count(*) from students where sub = 'TRIALING')::int as sub_trial,
          (select count(*) from students where sub in ('PAST_DUE', 'PENDING_PAYMENT'))::int as sub_pending,
          (select count(*) from students where sub is null or sub in ('CANCELED', 'EXPIRED', 'PAUSED'))::int as sub_none,
          (select count(*) from session_executions where status in ('COMPLETED', 'PARTIAL') and performed_on > ${today} - 7)::int as workouts7,
          (select count(*) from session_executions where status in ('COMPLETED', 'PARTIAL') and performed_on > ${today} - 14 and performed_on <= ${today} - 7)::int as workouts_prev7,
          (select count(distinct user_id) from session_executions where status in ('COMPLETED', 'PARTIAL') and performed_on > ${today} - 7)::int as trained7,
          (select count(*) from session_executions where status = 'COMPLETED' and performed_on > ${today} - 7)::int as completed7,
          (select count(*) from session_executions where status = 'PARTIAL' and performed_on > ${today} - 7)::int as partial7,
          (select count(*) from daily_check_ins where created_at >= now() - interval '7 days')::int as checkins7,
          (select count(*) from anamnesis_sessions where created_at >= now() - interval '30 days')::int as signups30,
          (select count(*) from anamnesis_sessions where created_at >= now() - interval '60 days' and created_at < now() - interval '30 days')::int as signups_prev30,
          (select count(*) from anamnesis_sessions where created_at >= now() - interval '30 days' and submitted_at is not null)::int as signups_done30,
          (select count(*) from anamnesis_sessions where created_at >= now() - interval '30 days' and submitted_at is null and status = 'IN_PROGRESS')::int as signups_open30,
          (select count(*) from exception_cases where status <> 'RESOLVED' and kind in (${queueKinds}) and review_urgency = 'MANDATORY')::int as queue_mandatory,
          (select count(*) from exception_cases where status <> 'RESOLVED' and kind in (${queueKinds}) and review_urgency is distinct from 'MANDATORY')::int as queue_optional,
          (select count(*) from exception_cases where status = 'IN_REVIEW' and kind in (${queueKinds}))::int as queue_in_review,
          (select count(*) from exception_cases where status = 'RESOLVED' and resolved_at >= now() - interval '7 days' and kind in (${queueKinds}))::int as queue_resolved7,
          (select count(*) from exception_cases where status = 'RESOLVED' and resolved_at >= now() - interval '7 days' and kind not in (${queueKinds}))::int as alerts_resolved7,
          (select count(*) from anamnesis_sessions where parq_state = 'BLOQUEADO_AGUARDANDO_CLEARANCE')::int as parq_blocked,
          (select count(*) from conversations where created_at >= now() - interval '7 days' and direction = 'INBOUND' and mirror is not true)::int as messages_in7,
          (select count(*) from conversations where created_at >= now() - interval '7 days' and direction = 'OUTBOUND' and mirror is not true)::int as messages_out7,
          (select count(distinct user_id) from conversations where created_at >= now() - interval '7 days' and direction = 'INBOUND')::int as talked7,
          (select count(*) from users where role = 'USER' and anonymized_at is null and attendance_paused_at is not null)::int as ai_paused,
          (select count(*) from model_runs where created_at >= now() - interval '30 days')::int as runs30,
          (select count(*) from model_runs where created_at >= now() - interval '30 days' and status = 'FAILED')::int as runs_failed30,
          (select count(*) from social_posts where deleted_at is null and status = 'IDEA')::int as posts_idea,
          (select count(*) from social_posts where deleted_at is null and status = 'DRAFT')::int as posts_draft,
          (select count(*) from social_posts where deleted_at is null and status = 'READY')::int as posts_ready,
          (select count(*) from social_posts where deleted_at is null and status = 'PUBLISHED' and coalesce(published_at, scheduled_at, updated_at) >= now() - interval '30 days')::int as posts_published30,
          (select count(*) from social_posts where deleted_at is null and status in ('DRAFT', 'READY') and scheduled_at between now() and now() + interval '7 days')::int as posts_next7,
          (select count(*) from social_profiles where archived_at is null)::int as networks,
          (select count(*) from influencer_coupons where deleted_at is null and active and (ends_on is null or ends_on >= ${today}) and influencer_id is null)::int as coupons_brand,
          (select count(*) from influencer_coupons where deleted_at is null and active and (ends_on is null or ends_on >= ${today}) and influencer_id is not null)::int as coupons_influencer,
          (select count(*) from coupon_redemptions where redeemed_at >= now() - interval '30 days' and removed_at is null)::int as redemptions30,
          (select count(*) from influencers where archived_at is null and status = 'ACTIVE')::int as influencers_active,
          (select coalesce(sum(amount_cents), 0) from influencer_payouts where status = 'PENDING')::bigint as payouts_pending_cents,
          (select count(*) from (select distinct on (exercise_key) status from exercise_catalog_entries order by exercise_key, version desc) t where status = 'PUBLISHED')::int as exercises,
          (select count(*) from (select distinct on (faq_key) status from faq_entries order by faq_key, version desc) t where status = 'PUBLISHED')::int as faqs,
          (select count(*) from system_secrets where last_test_ok = false)::int as secrets_failing,
          (select count(*) from system_secrets)::int as secrets_total,
          (select count(*) from audit_logs where created_at >= now() - interval '24 hours')::int as audit24h
      `)) as unknown as Row[];

      const alertsByKind = (await tx.execute(sql`
        select kind, count(*)::int as total from exception_cases
        where status <> 'RESOLVED' and kind not in (${queueKinds})
        group by kind order by total desc
      `)) as unknown as Row[];
      const runsByVendor = (await tx.execute(sql`
        select vendor, count(*)::int as total from model_runs
        where created_at >= now() - interval '30 days'
        group by vendor order by total desc
      `)) as unknown as Row[];
      const knowledgeByStatus = (await tx.execute(sql`
        select status::text as status, count(*)::int as total from (
          select distinct on (document_id) status from knowledge_document_events
          order by document_id, sequence desc, created_at desc, id desc
        ) latest group by status order by total desc
      `)) as unknown as Row[];

      const r = row ?? {};
      return {
        studentsTotal: int(r.students_total),
        studentsNew30: int(r.students_new30),
        subActive: int(r.sub_active),
        subTrial: int(r.sub_trial),
        subPending: int(r.sub_pending),
        subNone: int(r.sub_none),
        workouts7: int(r.workouts7),
        workoutsPrev7: int(r.workouts_prev7),
        trained7: int(r.trained7),
        completed7: int(r.completed7),
        partial7: int(r.partial7),
        checkins7: int(r.checkins7),
        signups30: int(r.signups30),
        signupsPrev30: int(r.signups_prev30),
        signupsDone30: int(r.signups_done30),
        signupsOpen30: int(r.signups_open30),
        queueMandatory: int(r.queue_mandatory),
        queueOptional: int(r.queue_optional),
        queueInReview: int(r.queue_in_review),
        queueResolved7: int(r.queue_resolved7),
        alertsResolved7: int(r.alerts_resolved7),
        parqBlocked: int(r.parq_blocked),
        messagesIn7: int(r.messages_in7),
        messagesOut7: int(r.messages_out7),
        talked7: int(r.talked7),
        aiPaused: int(r.ai_paused),
        runs30: int(r.runs30),
        runsFailed30: int(r.runs_failed30),
        postsIdea: int(r.posts_idea),
        postsDraft: int(r.posts_draft),
        postsReady: int(r.posts_ready),
        postsPublished30: int(r.posts_published30),
        postsNext7: int(r.posts_next7),
        networks: int(r.networks),
        couponsBrand: int(r.coupons_brand),
        couponsInfluencer: int(r.coupons_influencer),
        redemptions30: int(r.redemptions30),
        influencersActive: int(r.influencers_active),
        payoutsPendingCents: int(r.payouts_pending_cents),
        exercises: int(r.exercises),
        faqs: int(r.faqs),
        secretsFailing: int(r.secrets_failing),
        secretsTotal: int(r.secrets_total),
        audit24h: int(r.audit24h),
        alertsByKind: alertsByKind.map((item) => ({
          kind: String(item.kind),
          total: int(item.total),
        })),
        runsByVendor: runsByVendor.map((item) => ({
          vendor: item.vendor == null ? null : String(item.vendor),
          total: int(item.total),
        })),
        knowledgeByStatus: knowledgeByStatus.map((item) => ({
          status: String(item.status),
          total: int(item.total),
        })),
      };
    });
  }
}

function count(value: number, definition: string): ControlCenterMetric {
  return { value, unit: 'COUNT', status: 'AVAILABLE', definition };
}

function percent(value: number, definition: string): ControlCenterMetric {
  return { value: Math.round(value * 10) / 10, unit: 'PERCENT', status: 'AVAILABLE', definition };
}

function brl(cents: number, definition: string): ControlCenterMetric {
  return { value: cents / 100, unit: 'BRL', status: 'AVAILABLE', definition };
}

function unavailable(unit: ControlCenterMetric['unit'], definition: string): ControlCenterMetric {
  return { value: null, unit, status: 'UNAVAILABLE', definition };
}

function segment(label: string, value: number, tone: OverviewTone = 'NEUTRAL'): OverviewSegment {
  return { label, value: Math.max(value, 0), tone };
}

function tile(
  label: string,
  metric: ControlCenterMetric,
  href: string,
  tone: OverviewTone = 'NEUTRAL',
): OverviewTile {
  return { label, metric, text: null, tone, href };
}

function fromDetail(
  pillar: ControlCenterPillarSummary,
  labelPrefix: string,
  label: string,
  href: string,
  toneWhenPositive: OverviewTone = 'NEUTRAL',
): OverviewTile {
  const detail = pillar.details.find((item) => item.label.startsWith(labelPrefix));
  const metric = detail?.metric ?? unavailable('COUNT', 'Número não publicado pelo pilar.');
  return {
    label,
    metric,
    text: null,
    tone: metric.value !== null && metric.value > 0 ? toneWhenPositive : 'NEUTRAL',
    href,
  };
}
