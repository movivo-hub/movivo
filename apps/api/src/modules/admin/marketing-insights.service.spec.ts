import {
  controlCenterCancellationsResponseSchema,
  controlCenterMarketingInsightsResponseSchema,
} from '@movivo/shared';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import type { TenantDatabase } from '../../core/database/tenant-database.service';
import { MarketingInsightsService, suppressSmall } from './marketing-insights.service';

function serviceWith(...results: unknown[][]) {
  const queue = [...results];
  const tx = { execute: vi.fn(async () => queue.shift() ?? []) };
  const db = {
    runAsSystem: vi.fn((callback: (value: unknown) => Promise<unknown>) => callback(tx)),
  } as unknown as TenantDatabase;
  return { service: new MarketingInsightsService(db), tx };
}

const TODAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

describe('MarketingInsightsService', () => {
  it('suppressSmall esconde só 1 a 9', () => {
    expect([0, 1, 9, 10, 42].map(suppressSmall)).toEqual([0, null, null, 10, 42]);
  });

  it('monta o funil da coorte com período anterior e mostra números pequenos exatos', async () => {
    const { service } = serviceWith(
      [
        {
          started_cur: 120,
          started_prev: 80,
          submitted_cur: 60,
          submitted_prev: 40,
          trial_cur: 55,
          trial_prev: 38,
          paid_cur: 7,
          paid_prev: 12,
        },
      ],
      [
        { kind: 'started', day: TODAY, total: 14 },
        { kind: 'submitted', day: TODAY, total: 3 },
      ],
      [{ submitted: 60, median_minutes: '18.44', paid: 4, median_days: '8' }],
      [
        { host: 'instagram.com', total: 30 },
        { host: 'google.com', total: 4 },
      ],
      [
        { kind: 'selected', plan: 'MONTHLY', total: 100 },
        { kind: 'selected', plan: 'ANNUAL', total: 20 },
        { kind: 'contracted', plan: 'MONTHLY', total: 40 },
        { kind: 'contracted', plan: 'ANNUAL', total: 3 },
      ],
    );

    const response = await service.insights(30);
    const { data } = response;

    expect(data.funnel.started.current).toMatchObject({ value: 120, status: 'AVAILABLE' });
    expect(data.funnel.started.previous).toMatchObject({ value: 80 });
    expect(data.funnel.paid.current).toMatchObject({ value: 7, status: 'AVAILABLE' });
    expect(data.funnel.paid.previous).toMatchObject({ value: 12 });

    expect(data.pace).toHaveLength(30);
    expect(data.pace.at(-1)).toEqual({ date: TODAY, started: 14, submitted: 3 });

    expect(data.medianMinutesToSubmit).toMatchObject({ value: 18.4, status: 'AVAILABLE' });
    expect(data.medianDaysToPaid).toMatchObject({ value: null, status: 'UNAVAILABLE' });

    expect(data.referrers).toEqual([{ host: 'instagram.com', count: 30 }]);
    expect(data.suppressedReferrers).toBe(1);

    const monthly = data.planMix.find((row) => row.plan === 'MONTHLY');
    expect(monthly).toMatchObject({ label: 'Mensal', selected: 100, contracted: null });
    expect(data.planMix.find((row) => row.plan === 'QUARTERLY')).toMatchObject({ selected: 0 });

    expect(controlCenterMarketingInsightsResponseSchema.safeParse(response).success).toBe(true);
    expect(JSON.stringify(response)).not.toMatch(/user_?id|phone|email/i);
  });

  it('sem dado nenhum devolve zeros publicáveis e métricas indisponíveis', async () => {
    const { service } = serviceWith();
    const response = await service.insights(7);
    expect(response.data.periodDays).toBe(7);
    expect(response.data.pace).toHaveLength(7);
    expect(response.data.funnel.submitted.current).toMatchObject({ value: 0 });
    expect(response.data.medianMinutesToSubmit.status).toBe('UNAVAILABLE');
    expect(controlCenterMarketingInsightsResponseSchema.safeParse(response).success).toBe(true);
  });

  it('cancelamentos: soma motivos, lista só quem aceitou contato e não manda Date como parâmetro', async () => {
    const { service, tx } = serviceWith(
      [{ cancellations: 12 }],
      [
        { reason: 'PRICE', count: 5, contact_ok: 3 },
        { reason: 'NO_TIME', count: 2, contact_ok: 0 },
      ],
      [
        {
          user_id: '0b8a3c1e-7a39-4f62-9d55-2f4a9f1d1a01',
          name: '  Ana  ',
          reason: 'PRICE',
          details: 'Volto em março.',
          plan: 'MONTHLY',
          created_at: '2026-11-20T12:00:00.000Z',
        },
        {
          user_id: '0b8a3c1e-7a39-4f62-9d55-2f4a9f1d1a02',
          name: null,
          reason: 'DESCONHECIDO',
          details: '',
          plan: null,
          created_at: '2026-11-21T12:00:00.000Z',
        },
        {
          user_id: '0b8a3c1e-7a39-4f62-9d55-2f4a9f1d1a03',
          name: '   ',
          reason: 'NO_TIME',
          details: '',
          plan: 'PLANO_ANTIGO',
          created_at: '2026-11-22T12:00:00.000Z',
        },
      ],
    );

    const response = await service.cancellations(30);

    expect(response.data).toMatchObject({
      periodDays: 30,
      cancellations: 12,
      answered: 7,
      contactOk: 3,
    });
    expect(response.data.reasons.map((row) => row.reason)).toEqual(['PRICE', 'NO_TIME']);
    expect(response.data.contacts).toEqual([
      expect.objectContaining({ name: 'Ana', reason: 'PRICE', plan: 'MONTHLY' }),
      expect.objectContaining({ name: null, reason: 'NO_TIME', plan: null }),
    ]);
    expect(controlCenterCancellationsResponseSchema.safeParse(response).success).toBe(true);

    const dialect = new PgDialect();
    const params = tx.execute.mock.calls.flatMap(
      (call: unknown[]) => dialect.sqlToQuery(call[0] as SQL).params,
    );
    expect(params.length).toBeGreaterThan(0);
    expect(params.some((param) => param instanceof Date)).toBe(false);
  });
});
