import type {
  ControlCenterFinanceResponse,
  ControlCenterMarketingResponse,
  ControlCenterMetric,
  ControlCenterStudentsResponse,
  ControlCenterSystemResponse,
} from '@movivo/shared';
import {
  controlCenterCampaignsResponseSchema,
  controlCenterMarketingResponseSchema,
} from '@movivo/shared';
import { getTableName, isTable } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import type { TenantDatabase } from '../../core/database/tenant-database.service';
import type { DatabaseHealthService } from '../../core/database';
import type { RedisHealthService } from '../../core/redis';
import type { AuditService } from './audit.service';
import { ControlCenterService } from './control-center.service';
import type { EvolutionTransport } from '../whatsapp/evolution-transport';

const touchedTables: string[] = [];

function query(rows: unknown[]) {
  const chain = {
    from: (table?: unknown) => {
      if (isTable(table)) touchedTables.push(getTableName(table));
      return chain;
    },
    leftJoin: () => chain,
    innerJoin: () => chain,
    where: () => chain,
    groupBy: () => chain,
    orderBy: () => chain,
    limit: () => Promise.resolve(rows),
    then: <TResult1 = unknown[], TResult2 = never>(
      onfulfilled?: ((value: unknown[]) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) => Promise.resolve(rows).then(onfulfilled, onrejected),
  };
  return chain;
}

const ACTOR = {
  userId: '22222222-2222-4222-8222-222222222222',
  role: 'SUPPORT',
  jti: 'j1',
} as const;

let nextExecuteRows: unknown[][] = [];
function withExecute(...rows: unknown[][]) {
  nextExecuteRows = rows;
}

let nextEvolution: Partial<EvolutionTransport> = { hasCredentials: () => false };
function withEvolution(evolution: Partial<EvolutionTransport>) {
  nextEvolution = evolution;
}

function serviceWithSystemResults(...results: unknown[][]) {
  const select = vi.fn();
  for (const rows of results) select.mockImplementationOnce(() => query(rows));
  select.mockImplementation(() => query([]));
  const executeQueue = [...nextExecuteRows];
  nextExecuteRows = [];
  touchedTables.length = 0;
  const tx = { select, execute: vi.fn(async () => executeQueue.shift() ?? []) };
  const db = {
    runAsSystem: vi.fn((callback: (value: unknown) => Promise<unknown>) => callback(tx)),
    runAsUser: vi.fn((_id: string, _role: string, callback: (value: unknown) => Promise<unknown>) =>
      callback(tx),
    ),
  } as unknown as TenantDatabase;
  const audit = { append: vi.fn().mockResolvedValue(undefined) };
  const service = new ControlCenterService(
    db,
    { ping: vi.fn().mockResolvedValue({ latencyMs: 2 }) } as unknown as DatabaseHealthService,
    { ping: vi.fn().mockResolvedValue({ latencyMs: 3 }) } as unknown as RedisHealthService,
    audit as unknown as AuditService,
    nextEvolution as unknown as EvolutionTransport,
  );
  nextEvolution = { hasCredentials: () => false };
  return { service, db, audit };
}

const META = {
  generatedAt: new Date().toISOString(),
  timezone: 'America/Sao_Paulo' as const,
  dataQuality: [] as string[],
};

function metric(
  value: number | null,
  overrides: Partial<ControlCenterMetric> = {},
): ControlCenterMetric {
  return {
    value,
    unit: 'COUNT',
    status: value === null ? 'UNAVAILABLE' : 'AVAILABLE',
    definition: '',
    ...overrides,
  };
}

function stubPillar<K extends 'students' | 'finance' | 'marketing' | 'system'>(
  service: ControlCenterService,
  method: K,
  value: unknown,
) {
  return vi.spyOn(service, method).mockResolvedValue(value as never);
}

function studentsFixture(churnScores: number[]): ControlCenterStudentsResponse {
  return {
    data: {
      students: churnScores.map((score, i) => ({
        id: `${i}`,
        name: `Aluno ${i}`,
        email: null,
        phoneNumber: '+5511999990000',
        status: 'ACTIVE',
        subscriptionStatus: null,
        protocolStatus: null,
        churnRisk: { score, signals: [] },
      })) as unknown as ControlCenterStudentsResponse['data']['students'],
      aiBlockedRate: metric(0, { unit: 'PERCENT' }),
      northStar: {
        averageCompletions: metric(6, { unit: 'COUNT' }),
        target: 8,
        reportingRate: metric(0, { unit: 'PERCENT' }),
        cohortSize: 0,
        bySource: [],
      },
      declaredAdherenceRate: metric(0, { unit: 'PERCENT' }),
    },
    meta: META,
  };
}

function financeFixture(
  revenueAtRisk30d: number,
  last90Days = [0],
  profitBrl: number | null = 120,
): ControlCenterFinanceResponse {
  return {
    data: {
      contractedMrr: metric(500, { unit: 'BRL' }),
      profit: metric(profitBrl, { unit: 'BRL' }),
      revenueAtRisk30d: metric(revenueAtRisk30d, { unit: 'BRL' }),
      delinquencyRate: metric(4, { unit: 'PERCENT' }),
      churnByReason: last90Days.map((n, i) => ({ reason: `motivo_${i}`, total: n, last90Days: n })),
    } as unknown as ControlCenterFinanceResponse['data'],
    meta: META,
  };
}

function marketingFixture(
  formStarted: number,
  formSubmitted: number,
  channelCacBrl: number | null = 40,
): ControlCenterMarketingResponse {
  return {
    data: {
      funnel: {
        formStarted: metric(formStarted),
        formSubmitted: metric(formSubmitted),
      },
      trialConversion: {
        status: 'AVAILABLE',
        trialsStarted: 40,
        converted: 14,
        conversionRatePercent: 35,
        medianDaysToConversion: 6,
        reconstructedEntries: 0,
        reason: null,
      },
      channelEconomics: [
        { channel: 'organico', students: 12, cac: metric(null, { unit: 'BRL' }) },
        { channel: 'meta_ads', students: 30, cac: metric(channelCacBrl, { unit: 'BRL' }) },
      ],
    } as unknown as ControlCenterMarketingResponse['data'],
    meta: META,
  };
}

function systemFixture(
  slos: Array<{
    status: 'GREEN' | 'YELLOW' | 'RED' | 'UNKNOWN';
    title: string;
    currentPercent: number | null;
    errorBudgetConsumedPercent: number | null;
    objective: string;
  }>,
  failures = 2,
): ControlCenterSystemResponse {
  return {
    data: {
      slos,
      aiFailures: metric(failures),
      whatsappLatency: { samples: 50, p50: metric(4000), p95: metric(9000), p99: metric(20000) },
    } as unknown as ControlCenterSystemResponse['data'],
    meta: META,
  };
}

const SLO_OK = {
  status: 'GREEN' as const,
  title: 'Resposta da IA em até 30 segundos',
  currentPercent: 99,
  errorBudgetConsumedPercent: 10,
  objective: 'Ao menos 95% em até 30s.',
};

describe('ControlCenterService overview (US-7.8)', () => {
  it('inclui só os pilares cuja capability o papel tem — os demais não são sequer calculados', async () => {
    const { service } = serviceWithSystemResults();
    stubPillar(service, 'students', studentsFixture([0, 0]));
    const financeSpy = stubPillar(service, 'finance', financeFixture(0));
    const marketingSpy = stubPillar(service, 'marketing', marketingFixture(0, 0));
    const systemSpy = stubPillar(service, 'system', systemFixture([SLO_OK]));

    const response = await service.overview({ ...ACTOR, role: 'SUPPORT' });

    expect(response.data.pillars).toHaveLength(1);
    expect(response.data.pillars[0]?.pillar).toBe('STUDENTS');
    expect(financeSpy).not.toHaveBeenCalled();
    expect(marketingSpy).not.toHaveBeenCalled();
    expect(systemSpy).not.toHaveBeenCalled();
  });

  it('ADMIN vê os 5 pilares, cada linha reaproveitando o número do próprio pilar', async () => {
    const { service } = serviceWithSystemResults(
      [{ total: 2 }],
      [{ total: 40, blocked: 1, validated: 20 }],
    );
    stubPillar(service, 'students', studentsFixture([0, 1]));
    stubPillar(service, 'finance', financeFixture(0));
    stubPillar(service, 'marketing', marketingFixture(100, 80));
    stubPillar(service, 'system', systemFixture([SLO_OK]));

    const response = await service.overview({ ...ACTOR, role: 'ADMIN' });

    expect(response.data.pillars.map((p) => p.pillar)).toEqual([
      'STUDENTS',
      'FINANCE',
      'MARKETING',
      'AI',
      'SYSTEM',
    ]);
    const students = response.data.pillars.find((p) => p.pillar === 'STUDENTS');
    expect(students?.headline.metric.value).toBe(6);
    const finance = response.data.pillars.find((p) => p.pillar === 'FINANCE');
    expect(finance?.headline.metric.value).toBe(500);
    const marketing = response.data.pillars.find((p) => p.pillar === 'MARKETING');
    expect(marketing?.headline.metric.value).toBe(100);
  });

  it('fica CRITICAL quando há alerta de segurança, mesmo sem risco de cancelamento', async () => {
    const { service } = serviceWithSystemResults(
      [{ total: 3 }],
      [{ total: 0, blocked: 0, validated: 0 }],
    );
    stubPillar(service, 'students', studentsFixture([0, 0]));

    const response = await service.overview({ ...ACTOR, role: 'PROFESSIONAL' });

    const students = response.data.pillars.find((p) => p.pillar === 'STUDENTS');
    expect(students?.state).toBe('CRITICAL');
    expect(students?.reason).toMatch(/alerta/);
  });

  it('Financeiro fica ATTENTION quando a receita em risco passa do limiar', async () => {
    const { service } = serviceWithSystemResults();
    stubPillar(service, 'finance', financeFixture(400));

    const response = await service.overview({ ...ACTOR, role: 'FINANCE' });

    expect(response.data.pillars[0]).toMatchObject({ pillar: 'FINANCE', state: 'ATTENTION' });
  });

  it('Marketing fica ATTENTION quando a conclusão da anamnese cai abaixo do limiar', async () => {
    const { service } = serviceWithSystemResults();
    stubPillar(service, 'marketing', marketingFixture(100, 20));

    const response = await service.overview({ ...ACTOR, role: 'MARKETING' });

    expect(response.data.pillars[0]).toMatchObject({ pillar: 'MARKETING', state: 'ATTENTION' });
  });

  it('Financeiro não cria alerta a partir de um lucro não apurado', async () => {
    const { service } = serviceWithSystemResults();
    stubPillar(service, 'finance', financeFixture(0, [0], -10));

    const response = await service.overview({ ...ACTOR, role: 'FINANCE' });

    expect(response.data.pillars[0]).toMatchObject({ pillar: 'FINANCE', state: 'OK' });
  });

  it('Marketing ancora no CAC do canal principal e alerta acima do teto (US-8.8)', async () => {
    const { service } = serviceWithSystemResults();
    stubPillar(service, 'marketing', marketingFixture(100, 90, 200));

    const response = await service.overview({ ...ACTOR, role: 'MARKETING' });

    const marketing = response.data.pillars[0];
    expect(marketing?.details.at(-1)).toMatchObject({
      label: 'CAC do canal principal (meta_ads)',
      metric: { value: 200 },
    });
    expect(marketing).toMatchObject({ state: 'ATTENTION' });
  });

  it('IA ancora na taxa retida e fica ATTENTION quando ela passa do limiar', async () => {
    const { service } = serviceWithSystemResults([{ blocked: 6, validated: 100 }]);
    stubPillar(service, 'system', systemFixture([SLO_OK]));

    const response = await service.overview({ ...ACTOR, role: 'ENGINEERING' });

    const ai = response.data.pillars.find((p) => p.pillar === 'AI');
    expect(ai?.state).toBe('ATTENTION');
    expect(ai?.headline).toMatchObject({
      label: 'Resposta retida pela validação',
      metric: { value: 6 },
    });
    expect(ai?.reason).toMatch(/retida/);
  });

  it('IA traz a latência p95 do WhatsApp e, com chamadas falhando, pede ação nos fornecedores', async () => {
    const { service } = serviceWithSystemResults([{ blocked: 1, validated: 100 }]);
    stubPillar(service, 'system', systemFixture([SLO_OK]));

    const response = await service.overview({ ...ACTOR, role: 'ENGINEERING' });

    const ai = response.data.pillars.find((p) => p.pillar === 'AI');
    expect(ai?.state).toBe('ATTENTION');
    expect(ai?.details).toEqual([
      expect.objectContaining({
        label: 'Resposta no WhatsApp (p95)',
        metric: expect.objectContaining({ value: 9000 }),
      }),
      expect.objectContaining({ metric: expect.objectContaining({ value: 2 }) }),
    ]);
    expect(ai?.reason).toMatch(/créditos e chaves/);
  });

  it('IA fica OK com taxa baixa e nenhuma chamada falha', async () => {
    const { service } = serviceWithSystemResults([{ blocked: 0, validated: 100 }]);
    stubPillar(service, 'system', systemFixture([SLO_OK], 0));

    const response = await service.overview({ ...ACTOR, role: 'ENGINEERING' });

    const ai = response.data.pillars.find((p) => p.pillar === 'AI');
    expect(ai).toMatchObject({ state: 'OK', reason: null, signals: [] });
  });

  it('IA e Sistema compartilham uma única leitura de system() por Visão Geral', async () => {
    const { service } = serviceWithSystemResults([{ blocked: 0, validated: 0 }]);
    const systemSpy = stubPillar(service, 'system', systemFixture([SLO_OK]));

    await service.overview({ ...ACTOR, role: 'ENGINEERING' });

    expect(systemSpy).toHaveBeenCalledTimes(1);
  });

  it('Sistema herda o pior SLO: um RED vira CRITICAL na linha-resumo', async () => {
    const { service } = serviceWithSystemResults([{ total: 0, blocked: 0, validated: 0 }]);
    stubPillar(
      service,
      'system',
      systemFixture([
        SLO_OK,
        {
          status: 'RED',
          title: 'Trabalhos que não viraram tarefa manual',
          currentPercent: 90,
          errorBudgetConsumedPercent: 120,
          objective: 'Menos de 0,5% em DLQ.',
        },
      ]),
    );

    const response = await service.overview({ ...ACTOR, role: 'ENGINEERING' });

    const system = response.data.pillars.find((p) => p.pillar === 'SYSTEM');
    expect(system?.state).toBe('CRITICAL');
    expect(system?.headline.label).toBe('Trabalhos que não viraram tarefa manual');
  });

  describe('conexão do WhatsApp no pilar Sistema', () => {
    const connected = (status: 'CONNECTED' | 'CONNECTING' | 'DISCONNECTED' | 'NOT_CONFIGURED') => ({
      hasCredentials: () => true,
      currentInstanceName: vi.fn().mockResolvedValue('movivo'),
      connectionState: vi.fn().mockResolvedValue(status),
    });

    async function systemPillar(evolution: Partial<EvolutionTransport>) {
      withEvolution(evolution);
      const { service } = serviceWithSystemResults([{ blocked: 0, validated: 0 }]);
      stubPillar(service, 'system', systemFixture([SLO_OK]));
      const response = await service.overview({ ...ACTOR, role: 'ENGINEERING' });
      return response.data.pillars.find((p) => p.pillar === 'SYSTEM');
    }

    it('conectado mantém o pilar OK', async () => {
      const system = await systemPillar(connected('CONNECTED'));
      expect(system?.state).toBe('OK');
      expect(system?.signals).toEqual([{ label: 'WhatsApp', state: 'OK', text: 'Conectado' }]);
      expect(system?.reason).toBeNull();
    });

    it('desconectado derruba o pilar para CRITICAL mesmo com todos os SLOs verdes', async () => {
      const system = await systemPillar(connected('DISCONNECTED'));
      expect(system?.state).toBe('CRITICAL');
      expect(system?.signals[0]).toMatchObject({ label: 'WhatsApp', state: 'CRITICAL' });
      expect(system?.reason).toMatch(/^WhatsApp: Desconectado/);
    });

    it('aguardando QR Code é ATTENTION, não CRITICAL', async () => {
      const system = await systemPillar(connected('CONNECTING'));
      expect(system?.state).toBe('ATTENTION');
    });

    it('sem credencial da Evolution aparece como não configurado', async () => {
      const system = await systemPillar({ hasCredentials: () => false });
      expect(system?.state).toBe('ATTENTION');
      expect(system?.signals[0]).toMatchObject({ text: 'Não configurado' });
    });

    it('Evolution que não responde vira ATTENTION no limite de tempo, sem travar a tela', async () => {
      vi.useFakeTimers();
      try {
        const pending = systemPillar({
          hasCredentials: () => true,
          currentInstanceName: () => new Promise<string | null>(() => undefined),
        });
        await vi.advanceTimersByTimeAsync(3100);
        const system = await pending;
        expect(system?.state).toBe('ATTENTION');
        expect(system?.signals[0]).toMatchObject({ text: 'Não foi possível consultar a conexão' });
      } finally {
        vi.useRealTimers();
      }
    });

    it('o pior SLO ainda manda quando é pior que o WhatsApp', async () => {
      withEvolution(connected('CONNECTING'));
      const { service } = serviceWithSystemResults([{ blocked: 0, validated: 0 }]);
      stubPillar(
        service,
        'system',
        systemFixture([{ ...SLO_OK, status: 'RED', errorBudgetConsumedPercent: 150 }]),
      );
      const response = await service.overview({ ...ACTOR, role: 'ENGINEERING' });
      const system = response.data.pillars.find((p) => p.pillar === 'SYSTEM');
      expect(system?.state).toBe('CRITICAL');
      expect(system?.reason).toMatch(/fora da meta/);
    });
  });

  it('Financeiro resume MRR, receita em risco e inadimplência — sem cancelamentos', async () => {
    const { service } = serviceWithSystemResults();
    stubPillar(service, 'finance', financeFixture(0));

    const response = await service.overview({ ...ACTOR, role: 'FINANCE' });

    expect(response.data.pillars[0]?.details.map((d) => d.label)).toEqual([
      'Receita em risco (30 dias)',
      'Inadimplência',
    ]);
    expect(response.data.pillars[0]?.details[1]?.metric.value).toBe(4);
  });

  it('Marketing inclui a conversão do trial e a deixa indisponível quando a taxa não é publicável', async () => {
    const { service } = serviceWithSystemResults();
    const available = marketingFixture(100, 90);
    stubPillar(service, 'marketing', available);
    const first = await service.overview({ ...ACTOR, role: 'MARKETING' });
    expect(first.data.pillars[0]?.details.map((d) => d.label)).toEqual([
      'Taxa de conclusão da anamnese',
      'Conversão do trial',
      'CAC do canal principal (meta_ads)',
    ]);
    expect(first.data.pillars[0]?.details[1]?.metric).toMatchObject({
      value: 35,
      status: 'AVAILABLE',
    });

    const { service: second } = serviceWithSystemResults();
    const unavailable = marketingFixture(100, 90);
    unavailable.data.trialConversion = {
      ...unavailable.data.trialConversion,
      status: 'UNAVAILABLE',
      conversionRatePercent: null,
      reason: 'Menos de 10 entradas em trial registradas.',
    };
    stubPillar(second, 'marketing', unavailable);
    const response = await second.overview({ ...ACTOR, role: 'MARKETING' });
    expect(response.data.pillars[0]?.details[1]?.metric).toMatchObject({
      value: null,
      status: 'UNAVAILABLE',
    });
  });
});

describe('ControlCenterService projections', () => {
  const FUNNEL_9 = {
    settledSessions: 100,
    reached2: 60,
    reached3: 40,
    reached4: 40,
    reached5: 40,
    reached6: 40,
    reached7: 40,
    reached8: 40,
    reached9: 40,
    submitted: 30,
  };
  function marketingHead(
    macro: unknown,
    funnel: unknown = FUNNEL_9,
    exit: unknown = { identification: 25, codeSent: 15, afterVerification: 0 },
  ) {
    return [
      [macro],
      [funnel],
      [exit],
      [
        { dayOfWeek: 2, hour: 20, total: 12 },
        { dayOfWeek: 3, hour: 9, total: 9 },
      ],
    ];
  }

  it('calcula campanha por utm_campaign e suprime n menor que 10 sem tolerancia numerica', async () => {
    withExecute(
      [
        {
          month: '2026-01',
          cohort_size: 20,
          converted: 8,
          retained: 7,
          reconstructed: false,
        },
      ],
      [
        {
          source: 'instagram',
          medium: 'cpc',
          campaign: 'lancamento_agosto',
          students: 12,
          converted: 3,
          received_cents: '240000',
        },
        {
          source: 'instagram',
          medium: 'cpc',
          campaign: 'teste_pequeno',
          students: 9,
          converted: 2,
          received_cents: '90000',
        },
      ],
    );
    const { service } = serviceWithSystemResults(
      [
        { channel: 'meta_ads', campaign: 'lancamento_agosto', cents: '120000' },
        { channel: 'meta_ads', campaign: 'teste_pequeno', cents: '9000' },
      ],
      [{ months: 2 }],
    );

    const response = await service.campaigns();
    expect(response.data.suppressedCampaigns).toBe(1);
    expect(response.data.mediaInvestmentBrl).toBe(1290);
    expect(response.data.campaigns).toHaveLength(1);
    expect(response.data.campaigns[0]).toMatchObject({
      campaign: 'lancamento_agosto',
      channel: 'meta_ads',
      students: 12,
      converted: 3,
      investmentBrl: 1200,
      cac: { value: 400 },
      receivedRevenue: { value: 2400 },
      roas: { value: 2 },
      ltv: { value: 800 },
      ltvToCac: { value: 2 },
      paybackMonths: { value: 1 },
      signal: 'ATTENTION',
    });
    expect(controlCenterCampaignsResponseSchema.safeParse(response).success).toBe(true);
  });

  it('suprime segmentos de marketing com menos de 10 registros', async () => {
    withExecute(
      [],
      [],
      [],
      [
        { dimension: 'PRIMARY_GOAL', value: 'GAIN_STRENGTH', total: 9 },
        { dimension: 'PRIMARY_GOAL', value: 'FAT_LOSS', total: 10 },
        { dimension: 'TRAINING_LOCATION', value: 'HOME', total: 8 },
        { dimension: 'PREFERRED_PERIOD', value: 'MORNING', total: 11 },
        { dimension: 'AGE_BAND', value: '25-34', total: 14 },
        { dimension: 'MODALITY', value: 'STRENGTH', total: 20 },
        { dimension: 'MODALITY', value: 'RUNNING', total: 12 },
      ],
    );
    const { service } = serviceWithSystemResults(
      ...marketingHead({
        formStarted: 20,
        formSubmitted: 18,
        planActive: 15,
        subscriptionActive: 12,
      }),
      [],
      [{ total: 0 }],
    );

    const response = await service.marketing();

    expect(response.data.segments).toEqual([
      { dimension: 'MODALITY', value: 'STRENGTH', label: 'Musculação', count: 20 },
      { dimension: 'MODALITY', value: 'RUNNING', label: 'Corrida', count: 12 },
      { dimension: 'PREFERRED_PERIOD', value: 'MORNING', label: 'Manhã', count: 11 },
      { dimension: 'AGE_BAND', value: '25-34', label: '25 a 34 anos', count: 14 },
    ]);
    expect(response.data.suppressedSegments).toBe(3);
    expect(response.data.acquisition).toMatchObject({ value: 0, status: 'AVAILABLE' });
    expect(JSON.stringify(response)).not.toMatch(/phone|email|parq|pain|health/i);
  });

  it('suprime também totais de funil entre 1 e 9', async () => {
    const { service } = serviceWithSystemResults(
      ...marketingHead({
        formStarted: 12,
        formSubmitted: 9,
        planActive: 1,
        subscriptionActive: 0,
      }),
      [],
      [{ total: 0 }],
    );

    const response = await service.marketing();

    expect(response.data.funnel.formStarted).toMatchObject({ value: 12, status: 'AVAILABLE' });
    expect(response.data.funnel.formSubmitted).toMatchObject({
      value: null,
      status: 'UNAVAILABLE',
    });
    expect(response.data.funnel.planActive).toMatchObject({
      value: null,
      status: 'UNAVAILABLE',
    });
    expect(response.data.funnel.subscriptionActive).toMatchObject({
      value: 0,
      status: 'AVAILABLE',
    });
  });

  it('não devolve valor de segmento fora do vocabulário fechado', async () => {
    withExecute(
      [],
      [],
      [],
      [{ dimension: 'PRIMARY_GOAL', value: 'pessoa@example.com', total: 12 }],
    );
    const { service } = serviceWithSystemResults(
      ...marketingHead({
        formStarted: 20,
        formSubmitted: 20,
        planActive: 20,
        subscriptionActive: 20,
      }),
      [],
      [{ total: 0 }],
    );

    const response = await service.marketing();

    expect(response.data.segments).toEqual([]);
    expect(response.data.suppressedSegments).toBe(1);
    expect(JSON.stringify(response)).not.toContain('pessoa@example.com');
  });

  it('publica o funil da anamnese, aponta a etapa de maior queda e o ponto de parada', async () => {
    const { service } = serviceWithSystemResults(
      ...marketingHead({
        formStarted: 100,
        formSubmitted: 30,
        planActive: 25,
        subscriptionActive: 20,
      }),
      [],
      [{ total: 0 }],
    );

    const response = await service.marketing();
    const { anamnesisFunnel, signupSeasonality } = response.data;

    expect(anamnesisFunnel.steps.map((step) => step.abandoned)).toEqual([
      40, 20, 0, 0, 0, 0, 0, 0, 10,
    ]);
    expect(anamnesisFunnel.steps[8]).toMatchObject({ step: 9, label: 'Etapa 9: PAR-Q' });
    expect(anamnesisFunnel.worstStep).toBe(1);
    expect(anamnesisFunnel.exitPoint).toMatchObject({
      status: 'AVAILABLE',
      step: 1,
      checkpoint: 'Identificação (nome, nascimento, telefone)',
      count: 25,
    });
    expect(signupSeasonality).toHaveLength(7 * 24);
    expect(signupSeasonality.find((cell) => cell.dayOfWeek === 2 && cell.hour === 20)?.value).toBe(
      12,
    );
  });

  it('nenhuma célula entre 1 e 9 sai no payload do Marketing, nem no heatmap de sazonalidade', async () => {
    withExecute(
      [],
      [],
      [],
      [
        { dimension: 'PRIMARY_GOAL', value: 'LOSE_FAT', total: 3 },
        { dimension: 'TRAINING_LOCATION', value: 'HOME', total: 1 },
        { dimension: 'PREFERRED_PERIOD', value: 'MORNING', total: 9 },
        { dimension: 'AGE_BAND', value: '25-34', total: 2 },
      ],
    );
    const { service } = serviceWithSystemResults(
      ...marketingHead({
        formStarted: 40,
        formSubmitted: 35,
        planActive: 30,
        subscriptionActive: 25,
      }),
      [],
      [{ total: 0 }],
    );

    const response = await service.marketing();

    expect(controlCenterMarketingResponseSchema.safeParse(response).success).toBe(true);
    const cell = (dayOfWeek: number, hour: number) =>
      response.data.signupSeasonality.find((c) => c.dayOfWeek === dayOfWeek && c.hour === hour)
        ?.value;
    expect(cell(3, 9)).toBe(0);
    expect(cell(2, 20)).toBe(12);
    expect(response.data.segments).toEqual([]);
    expect(response.data.suppressedSegments).toBe(4);
  });

  it('não abre drill-down para indivíduo a partir do Marketing', async () => {
    withExecute([], [], [], [{ dimension: 'PRIMARY_GOAL', value: 'FAT_LOSS', total: 21 }]);
    const { service } = serviceWithSystemResults(
      ...marketingHead({
        formStarted: 40,
        formSubmitted: 35,
        planActive: 30,
        subscriptionActive: 25,
      }),
      [],
      [{ total: 0 }],
    );

    const payload = JSON.stringify(await service.marketing());

    expect(payload).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    expect(payload).not.toMatch(/userId|studentId|subscriptionId|phone|email|birthDate|@/i);
  });

  it('agrupa etapas com queda entre 1 e 9 até o grupo somar 10 ou mais', async () => {
    const { service } = serviceWithSystemResults(
      ...marketingHead(
        { formStarted: 100, formSubmitted: 30, planActive: 25, subscriptionActive: 20 },
        {
          settledSessions: 100,
          reached2: 95,
          reached3: 90,
          reached4: 80,
          reached5: 80,
          reached6: 80,
          reached7: 80,
          reached8: 80,
          reached9: 80,
          submitted: 70,
        },
      ),
      [],
      [{ total: 0 }],
    );

    const response = await service.marketing();
    const { steps } = response.data.anamnesisFunnel;

    expect(steps[0]).toMatchObject({ step: 1, toStep: 2, reached: 100, abandoned: 10 });
    expect(steps.every((step) => step.abandoned === 0 || step.abandoned >= 10)).toBe(true);
    expect(controlCenterMarketingResponseSchema.safeParse(response).success).toBe(true);
  });

  it('suprime o funil da anamnese inteiro quando nem agrupando sai do 1–9', async () => {
    const { service } = serviceWithSystemResults(
      ...marketingHead(
        { formStarted: 100, formSubmitted: 30, planActive: 25, subscriptionActive: 20 },
        {
          ...FUNNEL_9,
          settledSessions: 12,
          reached2: 11,
          reached3: 11,
          submitted: 4,
          reached4: 11,
          reached5: 11,
          reached6: 11,
          reached7: 11,
          reached8: 11,
          reached9: 11,
        },
      ),
      [],
      [{ total: 0 }],
    );

    const response = await service.marketing();

    expect(response.data.anamnesisFunnel.steps).toEqual([]);
    expect(response.data.anamnesisFunnel.worstStep).toBeNull();
    expect(response.data.anamnesisFunnel.exitPoint.status).toBe('UNAVAILABLE');
  });

  it('calcula CAC/ROAS/LTV-CAC por canal e nunca publica CAC zero em canal sem investimento', async () => {
    withExecute(
      [{ trials: 60, converted: 15, median_days: '5', reconstructed: 0 }],
      [],
      [
        {
          source: 'instagram',
          medium: 'cpc',
          students: 40,
          converted: 10,
          received_cents: '400000',
        },
        { source: 'organico', medium: null, students: 20, converted: 5, received_cents: '100000' },
      ],
    );
    const { service } = serviceWithSystemResults(
      ...marketingHead({
        formStarted: 60,
        formSubmitted: 50,
        planActive: 40,
        subscriptionActive: 30,
      }),
      [
        { source: 'instagram', medium: 'cpc', total: 40 },
        { source: 'organico', medium: null, total: 20 },
      ],
      [{ total: 0 }],
      [{ channel: 'meta_ads', cents: '200000' }],
      [{ months: 2 }],
    );

    const response = await service.marketing();
    const economics = response.data.channelEconomics;
    const paid = economics.find((channel) => channel.channel === 'meta_ads');
    const organic = economics.find((channel) => channel.channel === 'organico');

    expect(response.data.attributionWindowDays).toBe(60);
    expect(response.data.mediaInvestmentBrl).toBe(2000);

    expect(paid?.investmentBrl).toBe(2000);
    expect(paid?.cac.value).toBe(200);
    expect(paid?.roas.value).toBe(2);
    expect(paid?.receivedRevenue.value).toBe(4000);
    expect(paid?.ltv.value).toBe(400);
    expect(paid?.ltv.status).toBe('PROXY');
    expect(paid?.ltvToCac.value).toBe(2);
    expect(paid?.paybackMonths.value).toBe(1);
    expect(paid?.signal).toBe('ATTENTION');

    expect(organic?.investmentBrl).toBeNull();
    expect(organic?.investmentStatus).toBe('NO_DIRECT_INVESTMENT');
    expect(organic?.cac).toMatchObject({ value: null, status: 'UNAVAILABLE' });
    expect(organic?.roas).toMatchObject({ value: null, status: 'UNAVAILABLE' });
    expect(organic?.signal).toBe('UNKNOWN');

    expect(controlCenterMarketingResponseSchema.safeParse(response).success).toBe(true);
  });

  function financeResults(
    payments: unknown[] = [],
    settlementLag: unknown[] = [],
    exceptions: unknown[] = [],
  ): unknown[][] {
    return [
      [{ active: 7, contractedMrr: '273.00' }],
      [
        { plan: 'MONTHLY', active: 4, contractedBrl: '156.00' },
        { plan: 'QUARTERLY', active: 3, contractedBrl: '297.00' },
      ],
      [{ month: '2026-09', plan: 'QUARTERLY', subscriptions: 3, amountBrl: '297.00' }],
      [
        {
          subscriptionId: '55555555-5555-4555-8555-555555555555',
          plan: 'QUARTERLY',
          currentPeriodEnd: new Date('2026-09-02T12:00:00.000Z'),
          amountBrl: '99.00',
        },
      ],
      [{ reason: 'PRECO', total: 5, last90Days: 3 }],
      [],
      payments,
      settlementLag,
      exceptions,
    ];
  }

  function aiCostRows() {
    return [
      {
        model: 'gpt-4.1-2025-04-14',
        jobs: 10,
        tokens_input: 1_000_000,
        tokens_output: 100_000,
        priced_jobs: 10,
        cost_brl: 15.12,
      },
      {
        model: 'modelo-sem-preco',
        jobs: 2,
        tokens_input: 500,
        tokens_output: 100,
        priced_jobs: 0,
        cost_brl: 0,
      },
    ];
  }

  it('financeiro retorna apenas agregados reais e marca fontes ausentes', async () => {
    withExecute(aiCostRows());
    const { service } = serviceWithSystemResults(...financeResults());

    const response = await service.finance();

    expect(response.data.activeSubscriptions.value).toBe(7);
    expect(response.data.contractedMrr.value).toBe(273);
    expect(response.data.receivedRevenue.status).toBe('UNAVAILABLE');
    expect(response.data.customerAcquisitionCost.status).toBe('UNAVAILABLE');
    expect(JSON.stringify(response.data)).not.toMatch(/phoneNumber|email|userId/);
  });

  it('calendário, risco, churn por motivo e MRR/ARR por plano conferem com o cálculo manual', async () => {
    withExecute(aiCostRows());
    const { service } = serviceWithSystemResults(...financeResults());

    const response = await service.finance();

    expect(response.data.renewalCalendar).toEqual([
      { month: '2026-09', plan: 'QUARTERLY', subscriptions: 3, amountBrl: 297 },
    ]);
    expect(response.data.revenueAtRisk30d.value).toBe(99);
    expect(response.data.subscriptionsAtRisk[0]?.riskSignal).toBe(
      'Sem mensagem recebida há 14 dias',
    );
    expect(response.data.churnByReason).toEqual([{ reason: 'PRECO', total: 5, last90Days: 3 }]);
    expect(response.data.mrrByPlan).toEqual([
      { plan: 'MONTHLY', activeSubscriptions: 4, mrrBrl: 156, arrBrl: 1872 },
      { plan: 'QUARTERLY', activeSubscriptions: 3, mrrBrl: 99, arrBrl: 1188 },
    ]);
  });

  it('soma o custo de IA em reais por modelo e não inventa custo de modelo sem preço', async () => {
    withExecute(aiCostRows());
    const { service } = serviceWithSystemResults(...financeResults());

    const response = await service.finance();

    const EXPECTED_AI_COST_BRL = 15.12;
    expect(response.data.aiCostByModel[0]?.costBrl).toBe(EXPECTED_AI_COST_BRL);
    expect(response.data.aiCostByModel[1]?.costBrl).toBeNull();
    expect(response.data.aiCost.value).toBe(EXPECTED_AI_COST_BRL);
    expect(response.data.aiCostPerActiveUser.value).toBe(EXPECTED_AI_COST_BRL / 7);
  });

  it('marca o custo de IA como indisponível quando nenhum modelo tem preço cadastrado', async () => {
    withExecute([aiCostRows()[1]]);
    const { service } = serviceWithSystemResults(...financeResults());

    const response = await service.finance();

    expect(response.data.aiCost.status).toBe('UNAVAILABLE');
    expect(response.data.aiCost.value).toBeNull();
    expect(response.data.aiCostPerActiveUser.status).toBe('UNAVAILABLE');
  });

  it('custo por categoria/mês e lucro conferem com o cálculo manual e declaram o regime', async () => {
    const results = financeResults();
    const month = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
    }).format(new Date());
    results[5] = [
      { month, category: 'INFRA', amountCents: '12000' },
      { month, category: 'IA_LLM', amountCents: '3000' },
      { month, category: 'MARKETING', amountCents: '3000' },
      { month: '2026-01', category: 'INFRA', amountCents: '9900' },
    ];
    withExecute(aiCostRows());
    const { service } = serviceWithSystemResults(...results);

    const response = await service.finance();

    expect(response.data.totalExpense.value).toBe(180);
    expect(response.data.costByCategory).toEqual([
      { category: 'INFRA', amountBrl: 219 },
      { category: 'IA_LLM', amountBrl: 30 },
      { category: 'MARKETING', amountBrl: 30 },
    ]);
    expect(response.data.costByMonth.at(-1)).toEqual({ month, amountBrl: 180 });
    expect(response.data.infrastructureCost.value).toBe(219);
    expect(response.data.expensePerActiveUser.value).toBe(180 / 7);
  });

  it('finance() não lê `ad_spend`: gasto de mídia entra uma única vez, pelo Marketing (US-8.6)', async () => {
    withExecute(aiCostRows());
    const { service } = serviceWithSystemResults(...financeResults());

    await service.finance();

    expect(touchedTables).toContain('expenses');
    expect(touchedTables).not.toContain('ad_spend');
  });

  it('com liquidação registrada o lucro passa a regime de CAIXA e a taxa do gateway vira custo (US-8.5)', async () => {
    const month = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
    }).format(new Date());
    const results = financeResults(
      [{ month, grossCents: '20000', netCents: '19000', settlements: 4, failures: 1 }],
      [{ days: '2.5' }],
      [],
    );
    results[5] = [{ month, category: 'INFRA', amountCents: '12000' }];
    withExecute(aiCostRows());
    const { service } = serviceWithSystemResults(...results);

    const response = await service.finance();

    expect(response.data.contractedMrr.value).toBe(273);
    expect(response.data.receivedRevenue.value).toBe(200);
    expect(response.data.receivedRevenueByMonth).toEqual([
      { month, grossBrl: 200, netBrl: 190, settlements: 4 },
    ]);

    expect(response.data.gatewayFee.value).toBe(10);
    expect(response.data.gatewayFeePercent.value).toBe(5);
    expect(response.data.costByCategory).toContainEqual({
      category: 'GATEWAY_PAGAMENTO',
      amountBrl: 10,
    });

    expect(response.data.delinquencyRate.value).toBe(20);
    expect(response.data.averageSettlementDays.value).toBe(2.5);
  });

  it('liquidação órfã aparece na fila de exceção — nunca é descartada (US-8.5)', async () => {
    const occurredAt = new Date('2026-08-01T12:00:00.000Z');
    const results = financeResults(
      [],
      [],
      [
        {
          paymentId: '66666666-6666-4666-8666-666666666666',
          gateway: 'STRIPE',
          status: 'SETTLED',
          amountCents: 3900,
          occurredAt,
          receivedAt: occurredAt,
        },
      ],
    );
    withExecute(aiCostRows());
    const { service } = serviceWithSystemResults(...results);

    const response = await service.finance();

    expect(response.data.paymentExceptions).toEqual([
      {
        paymentId: '66666666-6666-4666-8666-666666666666',
        gateway: 'STRIPE',
        status: 'SETTLED',
        amountBrl: 39,
        occurredAt: occurredAt.toISOString(),
        receivedAt: occurredAt.toISOString(),
      },
    ]);
    expect(JSON.stringify(response.data.paymentExceptions)).not.toMatch(/userId|email|phone/);
  });

  it('lista de alunos (recorte de suporte) não carrega nenhum campo de saúde', async () => {
    const enrolledAt = new Date('2026-07-01T12:00:00.000Z');
    const student = {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Pessoa',
      email: 'pessoa@example.com',
      phoneNumber: '+5511999999999',
      status: 'ACTIVE',
      subscriptionStatus: 'ACTIVE',
      subscriptionPlan: 'MONTHLY',
      protocolStatus: 'ACTIVE',
      enrolledAt,
    };
    const { service, db } = serviceWithSystemResults([student], [{ blocked: 0, validated: 0 }]);

    const response = await service.students({ ...ACTOR, role: 'SUPPORT' });

    expect(response.data.students).toEqual([
      { ...student, enrolledAt: enrolledAt.toISOString(), churnRisk: { score: 0, signals: [] } },
    ]);
    expect(JSON.stringify(response.data.students)).not.toMatch(
      /parq|anamnes|checkin|conversation|pain/i,
    );
    expect(db.runAsUser).toHaveBeenCalled();
    expect(db.runAsUser).toHaveBeenCalledWith(ACTOR.userId, 'SUPPORT', expect.any(Function));
  });

  it('audita a listagem de alunos com o volume de PII devolvido', async () => {
    const { service, audit } = serviceWithSystemResults(
      [{ id: 'a' }, { id: 'b' }],
      [{ blocked: 0, validated: 0 }],
    );

    await service.students({ ...ACTOR, role: 'PROFESSIONAL' });

    expect(audit.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        actorId: ACTOR.userId,
        action: 'STUDENTS_LIST_VIEWED',
        changes: expect.objectContaining({ recordCount: 2 }),
      }),
    );
  });

  it('não inventa latência zero quando nenhuma chamada possui amostra', async () => {
    withExecute([{ delivered: 0, within_sla: 0 }]);
    const { service } = serviceWithSystemResults(
      [
        {
          total: 0,
          completed: 0,
          failed: 0,
          primaryRoute: 0,
          samples: 0,
          p50: null,
          p95: null,
          p99: null,
        },
      ],
      [],
      [],
      [{ samples: 0, p50: null, p95: null, p99: null, withinSla: 0 }],
      [],
    );

    const response = await service.system();

    expect(response.data.aiLatency.p95).toMatchObject({ value: null, status: 'UNAVAILABLE' });
    expect(response.data.whatsappLatency.p95).toMatchObject({ value: null, status: 'UNAVAILABLE' });
    expect(response.data.slos.every((slo) => slo.status === 'UNKNOWN')).toBe(true);
  });

  it('publica percentis reais e o orçamento de erro consumido por SLO', async () => {
    const yesterday = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(Date.now() - 86_400_000));
    withExecute([{ delivered: 100, within_sla: 97 }]);
    const { service } = serviceWithSystemResults(
      [
        {
          total: 100,
          completed: 98,
          failed: 2,
          primaryRoute: 96,
          samples: 100,
          p50: '1200',
          p95: '4800.5',
          p99: '9000',
        },
      ],
      [
        {
          model: 'deepseek-v4-pro',
          jobType: 'conversation.answer_question',
          samples: 100,
          p50: '1200',
          p95: '4800',
          p99: '9000',
        },
      ],
      [{ day: yesterday, total: '4800.5' }],
      [{ samples: 50, p50: '9000', p95: '25000', p99: '31000', withinSla: 49 }],
      [],
    );

    const response = await service.system();

    expect(response.data.aiLatency.p95).toMatchObject({ value: 4800.5, status: 'AVAILABLE' });
    expect(response.data.aiLatencyByModel[0]).toMatchObject({
      model: 'deepseek-v4-pro',
      p95: 4800,
    });
    expect(response.data.aiLatencyP95Daily.some((point) => point.value === 4801)).toBe(true);

    const delivery = response.data.slos.find((slo) => slo.key === 'PLAN_DELIVERY');
    expect(delivery).toMatchObject({
      currentPercent: 97,
      errorBudgetConsumedPercent: 60,
      status: 'GREEN',
    });
    const success = response.data.slos.find((slo) => slo.key === 'MODEL_SUCCESS');
    expect(success).toMatchObject({ errorBudgetConsumedPercent: 200, status: 'RED' });
    expect(response.data.slos.find((slo) => slo.key === 'MODEL_PRIMARY_ROUTE')).toMatchObject({
      currentPercent: 96,
    });
    expect(response.data.slos.length).toBeGreaterThanOrEqual(3);
    expect(response.data.slos.length).toBeLessThanOrEqual(5);
  });

  it('não exibe indicador ausente como zero: nomeia dependência e sprint', async () => {
    withExecute([{ delivered: 0, within_sla: 0 }]);
    const { service } = serviceWithSystemResults(
      [{ total: 0, completed: 0, failed: 0, primaryRoute: 0, samples: 0 }],
      [],
      [],
      [{ samples: 0, withinSla: 0 }],
      [],
    );

    const response = await service.system();

    expect(response.data.pendingCapabilities).toHaveLength(2);
    expect(response.data.pendingCapabilities.map((item) => item.plannedFor)).toEqual([
      'Sprint 9',
      'Fase 6: Infraestrutura',
    ]);
    expect(JSON.stringify(response.data.pendingCapabilities)).not.toMatch(/Sprint 8/);
    expect(response.meta.dataQuality.join(' ')).not.toMatch(/latência de IA é um proxy/i);
  });
});
