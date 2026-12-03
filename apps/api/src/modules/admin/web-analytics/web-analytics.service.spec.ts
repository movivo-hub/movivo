import { controlCenterWebAnalyticsResponseSchema } from '@movivo/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AppConfigService } from '../../../core/config';
import { RedisKeyBuilder } from '../../../core/redis/redis-key.util';
import { PosthogQueryClient, PosthogQueryError } from './posthog-query.client';
import {
  breakdownsQuery,
  dailyQuery,
  landingEventsQuery,
  sessionsQuery,
  summaryQuery,
} from './web-analytics.queries';
import { WebAnalyticsService } from './web-analytics.service';

const CONFIGURED = {
  personalApiKey: 'phx_' + 'a'.repeat(40),
  projectId: '12345',
  apiHost: 'https://us.posthog.com',
};

function memoryRedis() {
  const store = new Map<string, string>();
  return {
    store,
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
      return 'OK';
    }),
  };
}

function result(columns: string[], ...rows: unknown[][]) {
  return { columns, results: rows };
}

function posthogResponses() {
  return {
    summary: result(
      [
        'visitors_cur',
        'visitors_prev',
        'pageviews_cur',
        'pageviews_prev',
        'cta_cur',
        'cta_prev',
        'form_cur',
        'form_prev',
        'landing_cur',
      ],
      [1200, 900, 4000, 3100, 300, 200, 180, 150, 1000],
    ),
    sessions: result(
      ['is_current', 'sessions', 'bounces', 'avg_duration', 'pages_per_session'],
      [1, 1500, 600, 74.26, 2.66],
      [0, 1000, 500, 60, 2],
    ),
    daily: result(['day', 'visitors', 'pageviews'], ['2020-01-01', 5, 9]),
    breakdowns: result(
      ['dim', 'value', 'visitors', 'views'],
      ['pages', '/', 1000, 2500],
      ['pages', '/assinar', 300, 400],
      ['referrers', '$direct', 700, 0],
      ['utmCampaigns', 'lancamento', 90, 120],
      ['devices', 'Mobile', 800, 0],
      ['desconhecido', 'x', 1, 1],
    ),
    landing: result(
      ['event', 'item', 'visitors', 'total'],
      ['hero_start_trial', '', 150, 190],
      ['pricing_start_trial', '', 90, 100],
      ['section_view_pricing', '', 500, 600],
      ['section_view_hero', '', 1000, 1100],
      ['pricing_select_annual', '', 40, 50],
      ['faq_item_open', 'cancelamento', 30, 35],
      ['footer_instagram_click', '', 12, 14],
      ['section_view_inexistente', '', 5, 5],
    ),
  };
}

function setup({
  configured = true,
  hogql,
}: {
  configured?: boolean;
  hogql?: (query: string, name: string) => Promise<unknown>;
} = {}) {
  const responses = posthogResponses();
  const client = {
    configured,
    hogql: vi.fn(
      hogql ?? (async (_query: string, name: string) => responses[name as keyof typeof responses]),
    ),
    experiments: vi.fn(async () => [
      {
        id: 1,
        name: 'Preço anual em destaque',
        feature_flag_key: 'annual-first',
        start_date: '2026-11-01T00:00:00Z',
        end_date: null,
      },
      { id: 2, name: 'Rascunho', feature_flag_key: null, start_date: null, end_date: null },
      {
        id: 3,
        name: 'Arquivado',
        start_date: '2026-01-01',
        end_date: '2026-02-01',
        archived: true,
      },
    ]),
  } as unknown as PosthogQueryClient;
  const redis = memoryRedis();
  const config = { isProduction: true } as unknown as AppConfigService;
  const service = new WebAnalyticsService(
    client,
    config,
    redis as never,
    new RedisKeyBuilder('movivo'),
  );
  return { service, client, redis };
}

describe('WebAnalyticsService', () => {
  afterEach(() => vi.restoreAllMocks());

  it('sem chave/projeto responde NOT_CONFIGURED sem chamar o PostHog', async () => {
    const { service, client } = setup({ configured: false });
    const response = await service.overview(30);
    expect(response.data.status).toBe('NOT_CONFIGURED');
    expect(response.data.kpis).toBeNull();
    expect(client.hogql).not.toHaveBeenCalled();
    expect(controlCenterWebAnalyticsResponseSchema.safeParse(response).success).toBe(true);
  });

  it('agrega KPIs, rankings, landing e experimentos dentro do contrato', async () => {
    const { service } = setup();
    const response = await service.overview(30);
    const { data } = response;

    expect(data.status).toBe('OK');
    expect(data.kpis?.visitors).toEqual({ current: 1200, previous: 900 });
    expect(data.kpis?.bounceRate.current).toBeCloseTo(0.4);
    expect(data.kpis?.avgSessionSeconds.current).toBe(74.3);
    expect(data.daily).toHaveLength(30);
    expect(data.breakdowns?.pages.map((row) => row.value)).toEqual(['/', '/assinar']);
    expect(data.breakdowns?.utmCampaigns).toEqual([
      { value: 'lancamento', visitors: 90, views: 120 },
    ]);

    expect(data.landing?.landingVisitors).toBe(1000);
    expect(data.landing?.sections.map((row) => row.key)).toEqual(['hero', 'pricing']);
    expect(data.landing?.ctaClicks[0]).toMatchObject({
      key: 'hero_start_trial',
      label: 'Abertura (topo)',
    });
    expect(data.landing?.planSelections).toEqual([
      { key: 'ANNUAL', label: 'Anual', visitors: 40, total: 50 },
    ]);
    expect(data.landing?.faqOpens[0]).toMatchObject({ key: 'cancelamento', total: 35 });
    expect(data.landing?.instagramClicks).toBe(14);
    expect(data.landing?.ctaVisitors).toEqual({ current: 300, previous: 200 });

    expect(data.experiments?.map((item) => [item.name, item.status])).toEqual([
      ['Preço anual em destaque', 'RUNNING'],
      ['Rascunho', 'DRAFT'],
    ]);
    expect(controlCenterWebAnalyticsResponseSchema.safeParse(response).success).toBe(true);
    expect(JSON.stringify(response)).not.toContain('phx_');
  });

  it('serve do cache por 15 min e não repete as consultas', async () => {
    const { service, client } = setup();
    await service.overview(30);
    await service.overview(30);
    expect(client.hogql).toHaveBeenCalledTimes(5);
    await service.overview(30, { refresh: true });
    expect(client.hogql).toHaveBeenCalledTimes(5);
  });

  it('PostHog fora do ar: devolve ERROR com a última leitura boa', async () => {
    const { service, redis } = setup();
    await service.overview(7);
    for (const key of [...redis.store.keys()]) if (key.endsWith(':fresh')) redis.store.delete(key);

    const failing = setup({
      hogql: async () => {
        throw new PosthogQueryError('RATE_LIMITED', 'Limite de consultas do PostHog atingido.');
      },
    });
    for (const [key, value] of redis.store) failing.redis.store.set(key, value);

    const response = await failing.service.overview(7);
    expect(response.data.status).toBe('ERROR');
    expect(response.data.reason).toMatch(/Limite.*última leitura/);
    expect(response.data.kpis?.visitors.current).toBe(1200);
  });

  it('PostHog fora do ar sem cópia: ERROR sem dado', async () => {
    const { service } = setup({
      hogql: async () => {
        throw new PosthogQueryError('UNAUTHORIZED', 'O PostHog recusou a chave pessoal.');
      },
    });
    const response = await service.overview(90);
    expect(response.data).toMatchObject({ status: 'ERROR', kpis: null, periodDays: 90 });
    expect(controlCenterWebAnalyticsResponseSchema.safeParse(response).success).toBe(true);
  });
});

describe('consultas HogQL', () => {
  const options = { days: 30 as const, excludeLocalHosts: true };

  it('deixam o painel interno e localhost fora de toda consulta', () => {
    for (const query of [
      summaryQuery(options),
      sessionsQuery(options),
      dailyQuery(options),
      breakdownsQuery(options),
      landingEventsQuery(options),
    ]) {
      expect(query).toContain("'/dashboard'");
      expect(query).toContain('localhost');
    }
    expect(dailyQuery({ days: 7, excludeLocalHosts: false })).not.toContain('localhost');
  });

  it('usam janela atual e anterior de mesma duração', () => {
    expect(summaryQuery(options)).toContain('INTERVAL 60 DAY');
    expect(summaryQuery(options)).toContain('INTERVAL 30 DAY');
    expect(dailyQuery(options)).not.toContain('INTERVAL 60 DAY');
  });

  it('recusam período fora da lista (nada de entrada externa na string)', () => {
    expect(() => dailyQuery({ days: 31 as never, excludeLocalHosts: false })).toThrow();
  });

  it('juntam todos os rankings numa chamada só', () => {
    const query = breakdownsQuery(options);
    expect(query.match(/UNION ALL/g)).toHaveLength(10);
    expect(query).toContain("'entryPages'");
  });
});

describe('PosthogQueryClient', () => {
  afterEach(() => vi.unstubAllGlobals());

  function client() {
    return new PosthogQueryClient({ posthog: CONFIGURED } as unknown as AppConfigService);
  }

  it('consulta a Query API do projeto com a chave pessoal no header', async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ columns: ['a'], results: [[1]] }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const response = await client().hogql('SELECT 1', 'teste');
    expect(response).toEqual({ columns: ['a'], results: [[1]] });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://us.posthog.com/api/projects/12345/query/');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Bearer ${CONFIGURED.personalApiKey}`,
    );
    expect(JSON.parse(String(init.body))).toMatchObject({
      query: { kind: 'HogQLQuery', query: 'SELECT 1' },
    });
  });

  it('traduz 401/429 em erro legível, sem vazar a chave', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 401 })),
    );
    await expect(client().hogql('SELECT 1', 'x')).rejects.toMatchObject({ kind: 'UNAUTHORIZED' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 429 })),
    );
    const error = await client()
      .hogql('SELECT 1', 'x')
      .catch((caught: Error) => caught);
    expect(error).toMatchObject({ kind: 'RATE_LIMITED' });
    expect(String((error as Error).message)).not.toContain('phx_');
  });

  it('experimentos sem escopo viram null, não erro', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 403 })),
    );
    await expect(client().experiments()).resolves.toBeNull();
  });
});
