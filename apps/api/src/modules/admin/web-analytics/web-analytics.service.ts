import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  LANDING_CTA_EVENTS,
  LANDING_SECTION_LABELS,
  SUBSCRIPTION_PLANS,
  type ControlCenterWebAnalyticsResponse,
  type LandingEventRow,
  type MarketingPeriodDays,
  type WebAnalyticsBreakdowns,
  type WebAnalyticsRow,
  type WebExperiment,
} from '@movivo/shared';
import type { Redis } from 'ioredis';

import { AppConfigService } from '../../../core/config';
import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../../core/redis';
import {
  PosthogQueryClient,
  PosthogQueryError,
  type PosthogExperiment,
  type PosthogQueryResult,
} from './posthog-query.client';
import {
  breakdownsQuery,
  dailyQuery,
  landingEventsQuery,
  sessionsQuery,
  summaryQuery,
  type QueryOptions,
} from './web-analytics.queries';

const TIMEZONE = 'America/Sao_Paulo' as const;
const FRESH_TTL_SECONDS = 15 * 60;
const STALE_TTL_SECONDS = 24 * 60 * 60;
const MIN_REFRESH_INTERVAL_MS = 60_000;
const DAY_MS = 86_400_000;
const DAY_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

type Data = ControlCenterWebAnalyticsResponse['data'];
type Snapshot = Omit<Data, 'status' | 'reason'>;

function num(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function int(value: unknown): number {
  return Math.max(0, Math.round(num(value)));
}

export function rowsOf(result: PosthogQueryResult): Array<Record<string, unknown>> {
  return result.results.map((row) =>
    Object.fromEntries(result.columns.map((column, index) => [column, row[index]])),
  );
}

const PLAN_LABEL = new Map(SUBSCRIPTION_PLANS.map((plan) => [plan.id.toLowerCase(), plan.label]));
const SECTION_ORDER = Object.keys(LANDING_SECTION_LABELS);

function humanize(id: string): string {
  const text = id.replace(/[-_]+/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : id;
}

function experimentStatus(experiment: PosthogExperiment): WebExperiment['status'] {
  if (!experiment.start_date) return 'DRAFT';
  return experiment.end_date ? 'COMPLETE' : 'RUNNING';
}

@Injectable()
export class WebAnalyticsService {
  private readonly logger = new Logger(WebAnalyticsService.name);
  private readonly inFlight = new Map<MarketingPeriodDays, Promise<Snapshot>>();

  constructor(
    private readonly posthog: PosthogQueryClient,
    private readonly config: AppConfigService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
  ) {}

  async overview(
    days: MarketingPeriodDays,
    { refresh = false }: { refresh?: boolean } = {},
  ): Promise<ControlCenterWebAnalyticsResponse> {
    if (!this.posthog.configured) {
      return this.envelope({
        ...this.empty(days),
        status: 'NOT_CONFIGURED',
        reason: 'Falta informar ao servidor a chave pessoal e o número do projeto do PostHog.',
      });
    }
    const freshKey = this.keys.global('marketing', 'web', `d${days}`, 'fresh');
    const staleKey = this.keys.global('marketing', 'web', `d${days}`, 'stale');
    const cached = await this.read(freshKey);
    const age = cached?.fetchedAt ? Date.now() - Date.parse(cached.fetchedAt) : Infinity;
    if (cached && (!refresh || age < MIN_REFRESH_INTERVAL_MS)) {
      return this.envelope({ ...cached, status: 'OK', reason: null });
    }
    try {
      const snapshot = await this.load(days);
      const serialized = JSON.stringify(snapshot);
      await Promise.all([
        this.redis.set(freshKey, serialized, 'EX', FRESH_TTL_SECONDS),
        this.redis.set(staleKey, serialized, 'EX', STALE_TTL_SECONDS),
      ]).catch(() => undefined);
      return this.envelope({ ...snapshot, status: 'OK', reason: null });
    } catch (error) {
      const reason =
        error instanceof PosthogQueryError ? error.message : 'Falha inesperada ao ler o PostHog.';
      if (!(error instanceof PosthogQueryError)) {
        this.logger.error(`Leitura do PostHog falhou: ${(error as Error).message}`);
      }
      const stale = await this.read(staleKey);
      return this.envelope({
        ...(stale ?? this.empty(days)),
        status: 'ERROR',
        reason: stale ? `${reason} Mostrando a última leitura disponível.` : reason,
      });
    }
  }

  private load(days: MarketingPeriodDays): Promise<Snapshot> {
    const running = this.inFlight.get(days);
    if (running) return running;
    const promise = this.query(days).finally(() => this.inFlight.delete(days));
    this.inFlight.set(days, promise);
    return promise;
  }

  private async query(days: MarketingPeriodDays): Promise<Snapshot> {
    const options: QueryOptions = { days, excludeLocalHosts: this.config.isProduction };
    const [summary, sessions, daily, breakdowns, landing, experiments] = await Promise.all([
      this.posthog.hogql(summaryQuery(options), 'summary'),
      this.posthog.hogql(sessionsQuery(options), 'sessions'),
      this.posthog.hogql(dailyQuery(options), 'daily'),
      this.posthog.hogql(breakdownsQuery(options), 'breakdowns'),
      this.posthog.hogql(landingEventsQuery(options), 'landing'),
      this.posthog.experiments().catch(() => null),
    ]);

    const totals = rowsOf(summary)[0] ?? {};
    const sessionRows = rowsOf(sessions);
    const sessionsOf = (isCurrent: number) =>
      sessionRows.find((row) => num(row.is_current) === isCurrent);
    const cur = sessionsOf(1);
    const prev = sessionsOf(0);
    const ratio = (row: Record<string, unknown> | undefined, key: string) => {
      const count = num(row?.sessions);
      return count > 0 ? num(row?.[key]) / count : null;
    };
    const average = (row: Record<string, unknown> | undefined, key: string) =>
      num(row?.sessions) > 0 ? Math.round(num(row?.[key]) * 10) / 10 : null;

    return {
      periodDays: days,
      fetchedAt: new Date().toISOString(),
      kpis: {
        visitors: { current: int(totals.visitors_cur), previous: int(totals.visitors_prev) },
        pageviews: { current: int(totals.pageviews_cur), previous: int(totals.pageviews_prev) },
        sessions: { current: int(cur?.sessions), previous: int(prev?.sessions) },
        bounceRate: { current: ratio(cur, 'bounces'), previous: ratio(prev, 'bounces') },
        avgSessionSeconds: {
          current: average(cur, 'avg_duration'),
          previous: average(prev, 'avg_duration'),
        },
        pagesPerSession: {
          current: average(cur, 'pages_per_session'),
          previous: average(prev, 'pages_per_session'),
        },
      },
      daily: this.fillDaily(days, rowsOf(daily)),
      breakdowns: this.breakdowns(rowsOf(breakdowns)),
      landing: this.landing(rowsOf(landing), totals),
      experiments:
        experiments === null
          ? null
          : experiments
              .filter((experiment) => !experiment.archived)
              .map((experiment) => ({
                id: experiment.id,
                name: experiment.name,
                featureFlagKey: experiment.feature_flag_key ?? null,
                status: experimentStatus(experiment),
                startDate: experiment.start_date ?? null,
                endDate: experiment.end_date ?? null,
              })),
    };
  }

  private fillDaily(days: number, rows: Array<Record<string, unknown>>): Data['daily'] {
    const byDay = new Map(rows.map((row) => [String(row.day), row]));
    const now = Date.now();
    return Array.from({ length: days }, (_, index) => {
      const date = DAY_FORMATTER.format(new Date(now - (days - 1 - index) * DAY_MS));
      const row = byDay.get(date);
      return { date, visitors: int(row?.visitors), pageviews: int(row?.pageviews) };
    });
  }

  private breakdowns(rows: Array<Record<string, unknown>>): WebAnalyticsBreakdowns {
    const result: WebAnalyticsBreakdowns = {
      pages: [],
      entryPages: [],
      referrers: [],
      utmSources: [],
      utmMediums: [],
      utmCampaigns: [],
      countries: [],
      regions: [],
      devices: [],
      browsers: [],
      operatingSystems: [],
    };
    for (const row of rows) {
      const dim = String(row.dim) as keyof WebAnalyticsBreakdowns;
      if (!(dim in result) || row.value == null) continue;
      const item: WebAnalyticsRow = {
        value: String(row.value).slice(0, 200),
        visitors: int(row.visitors),
        views: int(row.views),
      };
      result[dim].push(item);
    }
    for (const key of Object.keys(result) as Array<keyof WebAnalyticsBreakdowns>) {
      result[key].sort((a, b) => b.visitors - a.visitors || b.views - a.views);
    }
    return result;
  }

  private landing(
    rows: Array<Record<string, unknown>>,
    totals: Record<string, unknown>,
  ): NonNullable<Data['landing']> {
    const ctaClicks: LandingEventRow[] = [];
    const sections: LandingEventRow[] = [];
    const planSelections: LandingEventRow[] = [];
    const faq = new Map<string, LandingEventRow>();
    let instagramClicks = 0;
    for (const row of rows) {
      const event = String(row.event ?? '');
      const visitors = int(row.visitors);
      const total = int(row.total);
      if (event in LANDING_CTA_EVENTS) {
        const cta = LANDING_CTA_EVENTS[event as keyof typeof LANDING_CTA_EVENTS];
        ctaClicks.push({ key: event, label: cta.label, visitors, total });
      } else if (event.startsWith('section_view_')) {
        const id = event.slice('section_view_'.length);
        const label = LANDING_SECTION_LABELS[id as keyof typeof LANDING_SECTION_LABELS];
        if (label) sections.push({ key: id, label, visitors, total });
      } else if (event.startsWith('pricing_select_')) {
        const plan = event.slice('pricing_select_'.length);
        const label = PLAN_LABEL.get(plan);
        if (label) planSelections.push({ key: plan.toUpperCase(), label, visitors, total });
      } else if (event === 'faq_item_open') {
        const item = String(row.item ?? '').slice(0, 80);
        if (!item) continue;
        const existing = faq.get(item);
        faq.set(item, {
          key: item,
          label: humanize(item),
          visitors: (existing?.visitors ?? 0) + visitors,
          total: (existing?.total ?? 0) + total,
        });
      } else if (event === 'footer_instagram_click') {
        instagramClicks += total;
      }
    }
    const merge = (items: LandingEventRow[]) => {
      const merged = new Map<string, LandingEventRow>();
      for (const item of items) {
        const existing = merged.get(item.key);
        merged.set(item.key, {
          ...item,
          visitors: (existing?.visitors ?? 0) + item.visitors,
          total: (existing?.total ?? 0) + item.total,
        });
      }
      return [...merged.values()];
    };
    return {
      landingVisitors: int(totals.landing_cur),
      sections: merge(sections).sort(
        (a, b) => SECTION_ORDER.indexOf(a.key) - SECTION_ORDER.indexOf(b.key),
      ),
      ctaClicks: merge(ctaClicks).sort((a, b) => b.total - a.total),
      planSelections: merge(planSelections).sort((a, b) => b.total - a.total),
      faqOpens: [...faq.values()].sort((a, b) => b.total - a.total).slice(0, 12),
      formStarted: { current: int(totals.form_cur), previous: int(totals.form_prev) },
      ctaVisitors: { current: int(totals.cta_cur), previous: int(totals.cta_prev) },
      instagramClicks,
    };
  }

  private empty(days: MarketingPeriodDays): Snapshot {
    return {
      periodDays: days,
      fetchedAt: null,
      kpis: null,
      daily: [],
      breakdowns: null,
      landing: null,
      experiments: null,
    };
  }

  private async read(key: string): Promise<Snapshot | null> {
    try {
      const raw = await this.redis.get(key);
      return raw ? (JSON.parse(raw) as Snapshot) : null;
    } catch {
      return null;
    }
  }

  private envelope(data: Data): ControlCenterWebAnalyticsResponse {
    return {
      data,
      meta: {
        generatedAt: new Date().toISOString(),
        timezone: TIMEZONE,
        dataQuality: [
          'Fonte: PostHog, que mede a navegação no site. Os números são atualizados a cada 15 minutos.',
          'Visitante = pessoa distinta no navegador, sem vínculo com o cadastro. A mesma pessoa em dois aparelhos conta duas vezes.',
          'Acessos da equipe ao painel interno não entram nas contagens.',
          'Rejeição = visita que viu uma página só e saiu em menos de 10 segundos.',
          'Comparação: período atual contra o período anterior de mesma duração.',
          'Quem recusa cookies de análise ou usa bloqueador não aparece aqui. A contagem oficial de cadastros e pagamentos é a do banco da MOVIVO.',
        ],
      },
    };
  }
}
