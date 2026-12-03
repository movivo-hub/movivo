import { overviewDigestResponseSchema, type ControlCenterPillarSummary } from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import { OverviewDigestService, type DigestCounts } from './overview-digest.service';

const metric = (value: number | null, unit: 'COUNT' | 'PERCENT' | 'BRL' = 'COUNT') => ({
  value,
  unit,
  status: value === null ? ('UNAVAILABLE' as const) : ('AVAILABLE' as const),
  definition: 'x',
});

function pillar(
  key: ControlCenterPillarSummary['pillar'],
  over: Partial<ControlCenterPillarSummary> = {},
): ControlCenterPillarSummary {
  return {
    pillar: key,
    label: key,
    state: 'OK',
    href: '/dashboard',
    headline: { label: 'Âncora', metric: metric(1) },
    details: [],
    signals: [],
    reason: null,
    ...over,
  };
}

const PILLARS = [
  pillar('STUDENTS', { details: [{ label: 'Em risco de cancelamento', metric: metric(3) }] }),
  pillar('FINANCE'),
  pillar('MARKETING', {
    details: [
      { label: 'Taxa de conclusão da anamnese', metric: metric(52, 'PERCENT') },
      { label: 'Conversão do trial', metric: metric(null, 'PERCENT') },
      { label: 'CAC do canal principal (Instagram)', metric: metric(80, 'BRL') },
    ],
  }),
  pillar('AI', { details: [{ label: 'Resposta no WhatsApp (p95)', metric: metric(900) }] }),
  pillar('SYSTEM', {
    state: 'CRITICAL',
    signals: [{ label: 'WhatsApp', state: 'CRITICAL', text: 'Desconectado' }],
    details: [{ label: 'Orçamento de erro consumido', metric: metric(40, 'PERCENT') }],
  }),
];

const COUNTS: DigestCounts = {
  studentsTotal: 27,
  studentsNew30: 5,
  subActive: 10,
  subTrial: 4,
  subPending: 1,
  subNone: 12,
  workouts7: 21,
  workoutsPrev7: 14,
  trained7: 9,
  completed7: 19,
  partial7: 2,
  checkins7: 26,
  signups30: 53,
  signupsPrev30: 40,
  signupsDone30: 27,
  signupsOpen30: 20,
  queueMandatory: 3,
  queueOptional: 1,
  queueInReview: 1,
  queueResolved7: 7,
  alertsResolved7: 2,
  parqBlocked: 1,
  messagesIn7: 885,
  messagesOut7: 867,
  talked7: 26,
  aiPaused: 0,
  runs30: 4000,
  runsFailed30: 400,
  postsIdea: 2,
  postsDraft: 1,
  postsReady: 1,
  postsPublished30: 3,
  postsNext7: 1,
  networks: 5,
  couponsBrand: 1,
  couponsInfluencer: 2,
  redemptions30: 4,
  influencersActive: 1,
  payoutsPendingCents: 15000,
  exercises: 389,
  faqs: 9,
  secretsFailing: 0,
  secretsTotal: 1,
  audit24h: 98,
  alertsByKind: [
    { kind: 'NO_APPLICABLE_POLICY', total: 10 },
    { kind: 'SAFETY', total: 2 },
  ],
  runsByVendor: [
    { vendor: 'DEEPSEEK', total: 3000 },
    { vendor: null, total: 400 },
  ],
  knowledgeByStatus: [{ status: 'PUBLISHED', total: 48 }],
};

const month = (m: string, mrrCents: number, paying: number) => ({
  month: m,
  mrrCents,
  payingSubscribers: paying,
  newSubscribers: 0,
  canceled: 0,
  receivedCents: mrrCents,
  receivedNetCents: mrrCents,
});

const REVENUE = {
  data: {
    currentMonth: '2026-11',
    totals: {
      mrrCents: 120000,
      payingSubscribers: 12,
      pastDueSubscribers: 1,
      pastDueMrrCents: 9900,
      trialing: 4,
      receivedThisMonthCents: 100000,
      receivedNetThisMonthCents: 95000,
      receivedLastMonthCents: 80000,
      refundsThisMonthCents: 0,
      canceledThisMonth: 1,
      churnRatePercent: 8.3,
      averageChurnPercent: null,
      trialsEndedLast90d: 10,
      trialsConvertedLast90d: 4,
    },
    monthly: [month('2026-10', 100000, 10), month('2026-11', 120000, 12)],
    byPlan: [{ plan: 'MONTHLY', subscribers: 12, mrrCents: 120000 }],
    byPaymentMethod: [{ method: 'PIX', subscribers: 12 }],
    renewals: [{ month: '2026-12', subscriptions: 3, amountCents: 30000 }],
  },
};

const RESULT = {
  data: {
    currentMonth: '2026-11',
    monthly: [
      { month: '2026-10', revenueCents: 80000, costCents: 50000, resultCents: 30000 },
      { month: '2026-11', revenueCents: 100000, costCents: 130000, resultCents: -30000 },
    ],
    costByCategoryMonth: [{ category: 'INFRA', amountCents: 130000 }],
    ai: { windowDays: 30, costCents: 16955, unpricedJobs: 0, byModel: [] },
  },
};

function setup(
  role = 'ADMIN',
  queues: unknown = [{ waiting: 2, active: 1, delayed: 3, failed: 1 }],
) {
  const controlCenter = {
    system: vi.fn(async () => ({
      data: { slos: [{ status: 'GREEN' }, { status: 'RED' }, { status: 'UNKNOWN' }] },
    })),
    overview: vi.fn(async () => ({
      data: { pillars: PILLARS },
      meta: {
        generatedAt: new Date().toISOString(),
        timezone: 'America/Sao_Paulo',
        dataQuality: [],
      },
    })),
  };
  const finance = { revenue: vi.fn(async () => REVENUE), result: vi.fn(async () => RESULT) };
  const ops = { queueCounts: vi.fn(async () => queues) };
  const privacy = {
    overview: vi.fn(async () => ({
      data: {
        controls: [
          { key: 'a', ok: true },
          { key: 'b', ok: false },
        ],
        healthReads: { last7d: 6 },
      },
    })),
  };
  const service = new OverviewDigestService(
    {} as never,
    controlCenter as never,
    finance as never,
    ops as never,
    privacy as never,
  );
  vi.spyOn(service, 'counts').mockResolvedValue(COUNTS);
  return { service, controlCenter, finance, ops, privacy, actor: { userId: 'u', role, jti: 'j' } };
}

describe('resumo da Visão Geral', () => {
  it('monta as cinco categorias com abas de forma fixa e cumpre o contrato', async () => {
    const { service, actor, controlCenter } = setup();
    const response = await service.digest(actor as never);

    expect(() => overviewDigestResponseSchema.parse(response)).not.toThrow();
    expect(response.data.categories.map((category) => category.pillar)).toEqual([
      'STUDENTS',
      'FINANCE',
      'MARKETING',
      'AI',
      'SYSTEM',
    ]);
    expect(controlCenter.system).toHaveBeenCalledTimes(1);
    expect(controlCenter.overview).toHaveBeenCalledWith(actor, expect.any(Promise));
  });

  it('indicadores do topo trazem o período anterior para a variação', async () => {
    const { service, actor } = setup();
    const { kpis } = (await service.digest(actor as never)).data;
    expect(kpis.map((kpi) => [kpi.key, kpi.metric.value, kpi.previous])).toEqual([
      ['mrr', 1200, 1000],
      ['paying', 12, 10],
      ['signups', 53, 40],
      ['workouts', 21, 14],
    ]);
  });

  it('série de receita junta MRR e resultado do mesmo mês', async () => {
    const { service, actor } = setup();
    const { revenue } = (await service.digest(actor as never)).data;
    expect(revenue.at(-1)).toEqual({
      month: '2026-11',
      mrrCents: 120000,
      receivedCents: 120000,
      resultCents: -30000,
      payingSubscribers: 12,
    });
  });

  it('reaproveita os números dos pilares e marca o que pede atenção', async () => {
    const { service, actor } = setup();
    const { categories } = (await service.digest(actor as never)).data;
    const tab = (pillar: string, key: string) =>
      categories.find((category) => category.pillar === pillar)?.tabs.find((t) => t.key === key);

    expect(tab('STUDENTS', 'base')?.tiles[3]).toMatchObject({
      label: 'Em risco',
      tone: 'ATTENTION',
    });
    expect(tab('MARKETING', 'aquisicao')?.tiles[3]?.metric.value).toBe(80);
    expect(tab('STUDENTS', 'alertas')?.tiles[1]).toMatchObject({
      label: 'Segurança',
      tone: 'CRITICAL',
    });
    expect(tab('FINANCE', 'resultado')?.tiles[2]).toMatchObject({ tone: 'ATTENTION' });
    expect(tab('SYSTEM', 'saude')?.tiles[2]).toMatchObject({
      text: 'Desconectado',
      tone: 'CRITICAL',
    });
    expect(tab('SYSTEM', 'seguranca')?.tiles[0]).toMatchObject({
      text: '1 de 2',
      tone: 'CRITICAL',
    });
    expect(tab('AI', 'modelos')?.segments).toContainEqual({
      label: 'Sem fornecedor',
      value: 400,
      tone: 'CRITICAL',
    });
  });

  it('filas ilegíveis viram número indisponível, não zero', async () => {
    const { service, actor } = setup('ADMIN', null);
    const { categories } = (await service.digest(actor as never)).data;
    const queues = categories
      .find((c) => c.pillar === 'SYSTEM')
      ?.tabs.find((t) => t.key === 'filas');
    expect(queues?.tiles.every((tile) => tile.metric.status === 'UNAVAILABLE')).toBe(true);
  });

  it('categoria sem capability não é calculada', async () => {
    const { service, finance, ops, privacy, controlCenter } = setup();
    controlCenter.overview.mockResolvedValueOnce({
      data: { pillars: [pillar('MARKETING')] },
      meta: {
        generatedAt: new Date().toISOString(),
        timezone: 'America/Sao_Paulo',
        dataQuality: [],
      },
    });
    const response = await service.digest({ userId: 'u', role: 'MARKETING', jti: 'j' } as never);
    expect(finance.revenue).not.toHaveBeenCalled();
    expect(ops.queueCounts).not.toHaveBeenCalled();
    expect(privacy.overview).not.toHaveBeenCalled();
    expect(controlCenter.system).not.toHaveBeenCalled();
    expect(response.data.categories.map((c) => c.pillar)).toEqual(['MARKETING']);
    expect(response.data.kpis.map((k) => k.key)).toEqual(['signups']);
    expect(response.data.revenue).toEqual([]);
  });
});
