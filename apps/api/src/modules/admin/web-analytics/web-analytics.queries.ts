import { LANDING_CTA_EVENTS, type MarketingPeriodDays } from '@movivo/shared';

export interface QueryOptions {
  days: MarketingPeriodDays;
  excludeLocalHosts: boolean;
}

const CTA_EVENTS = Object.keys(LANDING_CTA_EVENTS);
const START_EVENTS = Object.entries(LANDING_CTA_EVENTS)
  .filter(([, cta]) => cta.startsTrial)
  .map(([event]) => event);

function list(values: readonly string[]): string {
  for (const value of values) {
    if (!/^[a-z0-9_$]+$/.test(value)) throw new Error(`Evento fora do padrão: ${value}`);
  }
  return values.map((value) => `'${value}'`).join(', ');
}

function assertDays(days: number): number {
  if (![7, 30, 90].includes(days)) throw new Error(`Período inválido: ${days}`);
  return days;
}

function baseFilter({ excludeLocalHosts }: QueryOptions): string {
  const filters = [`NOT startsWith(coalesce(toString(properties.$pathname), ''), '/dashboard')`];
  if (excludeLocalHosts) {
    filters.push(
      `NOT match(coalesce(toString(properties.$host), ''), '^(localhost|127\\\\.0\\\\.0\\\\.1)(:|$)')`,
    );
  }
  return filters.join(' AND ');
}

function current(days: number): string {
  return `timestamp >= now() - INTERVAL ${assertDays(days)} DAY`;
}

function bothPeriods(days: number): string {
  return `timestamp >= now() - INTERVAL ${assertDays(days) * 2} DAY`;
}

export function summaryQuery(options: QueryOptions): string {
  const { days } = options;
  const cur = current(days);
  const prev = `timestamp < now() - INTERVAL ${assertDays(days)} DAY`;
  return `
SELECT
  uniqIf(person_id, event = '$pageview' AND ${cur}) AS visitors_cur,
  uniqIf(person_id, event = '$pageview' AND ${prev}) AS visitors_prev,
  countIf(event = '$pageview' AND ${cur}) AS pageviews_cur,
  countIf(event = '$pageview' AND ${prev}) AS pageviews_prev,
  uniqIf(person_id, event IN (${list(START_EVENTS)}) AND ${cur}) AS cta_cur,
  uniqIf(person_id, event IN (${list(START_EVENTS)}) AND ${prev}) AS cta_prev,
  uniqIf(person_id, event = 'form_started' AND ${cur}) AS form_cur,
  uniqIf(person_id, event = 'form_started' AND ${prev}) AS form_prev,
  uniqIf(person_id, event = '$pageview' AND toString(properties.$pathname) = '/' AND ${cur}) AS landing_cur
FROM events
WHERE ${bothPeriods(days)} AND ${baseFilter(options)}`.trim();
}

export function sessionsQuery(options: QueryOptions): string {
  const { days } = options;
  return `
SELECT
  if(started_at >= now() - INTERVAL ${assertDays(days)} DAY, 1, 0) AS is_current,
  count() AS sessions,
  countIf(pageviews <= 1 AND duration < 10) AS bounces,
  avg(duration) AS avg_duration,
  avg(pageviews) AS pages_per_session
FROM (
  SELECT
    toString(properties.$session_id) AS session_id,
    min(timestamp) AS started_at,
    dateDiff('second', min(timestamp), max(timestamp)) AS duration,
    countIf(event = '$pageview') AS pageviews
  FROM events
  WHERE ${bothPeriods(days)} AND ${baseFilter(options)}
    AND properties.$session_id IS NOT NULL AND toString(properties.$session_id) != ''
  GROUP BY session_id
  HAVING pageviews > 0
)
GROUP BY is_current`.trim();
}

export function dailyQuery(options: QueryOptions): string {
  return `
SELECT
  toString(toDate(toTimeZone(timestamp, 'America/Sao_Paulo'))) AS day,
  uniq(person_id) AS visitors,
  count() AS pageviews
FROM events
WHERE event = '$pageview' AND ${current(options.days)} AND ${baseFilter(options)}
GROUP BY day
ORDER BY day`.trim();
}

const BREAKDOWNS: ReadonlyArray<{ key: string; expression: string; limit: number }> = [
  { key: 'pages', expression: 'toString(properties.$pathname)', limit: 12 },
  { key: 'referrers', expression: 'toString(properties.$referring_domain)', limit: 12 },
  { key: 'utmSources', expression: 'toString(properties.utm_source)', limit: 12 },
  { key: 'utmMediums', expression: 'toString(properties.utm_medium)', limit: 12 },
  { key: 'utmCampaigns', expression: 'toString(properties.utm_campaign)', limit: 50 },
  { key: 'countries', expression: 'toString(properties.$geoip_country_name)', limit: 12 },
  { key: 'regions', expression: 'toString(properties.$geoip_subdivision_1_name)', limit: 12 },
  { key: 'devices', expression: 'toString(properties.$device_type)', limit: 6 },
  { key: 'browsers', expression: 'toString(properties.$browser)', limit: 8 },
  { key: 'operatingSystems', expression: 'toString(properties.$os)', limit: 8 },
];

export function breakdownsQuery(options: QueryOptions): string {
  const where = `event = '$pageview' AND ${current(options.days)} AND ${baseFilter(options)}`;
  const branches = BREAKDOWNS.map(
    ({ key, expression, limit }) => `
SELECT dim, value, visitors, views FROM (
  SELECT '${key}' AS dim, ${expression} AS value, uniq(person_id) AS visitors, count() AS views
  FROM events
  WHERE ${where} AND ${expression} IS NOT NULL AND ${expression} != ''
  GROUP BY value
  ORDER BY visitors DESC, views DESC
  LIMIT ${limit}
)`,
  );
  branches.push(`
SELECT dim, value, visitors, views FROM (
  SELECT 'entryPages' AS dim, entry AS value, uniq(person) AS visitors, count() AS views
  FROM (
    SELECT
      toString(properties.$session_id) AS session_id,
      argMin(toString(properties.$pathname), timestamp) AS entry,
      any(person_id) AS person
    FROM events
    WHERE ${where} AND properties.$session_id IS NOT NULL
    GROUP BY session_id
  )
  WHERE entry IS NOT NULL AND entry != ''
  GROUP BY value
  ORDER BY visitors DESC, views DESC
  LIMIT 12
)`);
  return branches.map((branch) => branch.trim()).join('\nUNION ALL\n');
}

export function landingEventsQuery(options: QueryOptions): string {
  return `
SELECT
  event,
  coalesce(toString(properties.item), '') AS item,
  uniq(person_id) AS visitors,
  count() AS total
FROM events
WHERE ${current(options.days)} AND ${baseFilter(options)}
  AND (
    event IN (${list([...CTA_EVENTS, 'faq_item_open', 'footer_instagram_click'])})
    OR startsWith(event, 'section_view_')
    OR startsWith(event, 'pricing_select_')
  )
GROUP BY event, item
ORDER BY total DESC
LIMIT 300`.trim();
}
