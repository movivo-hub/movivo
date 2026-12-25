import { describe, expect, it } from 'vitest';

import type { WeekMetrics } from '@movivo/shared';

import type { TenantTransaction } from '../../core/database/tenant-database.service';
import { languageViolations } from '../planning/tasks/common';
import {
  formatDuration,
  loadMonthlyReport,
  previousMonth,
  raceEstimate,
  reportMessage,
  summarize,
} from './monthly-report';

const week = (over: Partial<WeekMetrics> = {}): WeekMetrics => ({
  weekStart: '2026-10-05',
  planned: 4,
  done: 3,
  missed: 1,
  upcoming: 0,
  unfinished: 0,
  ownWorkouts: 0,
  keyPlanned: 2,
  keyDone: 2,
  load: 1000,
  avgRpe: 6,
  painReports: 0,
  foodLogDays: 5,
  weightKg: null,
  checkIn: null,
  ...over,
});

describe('relatório mensal', () => {
  it('mês anterior atravessa a virada do ano', () => {
    expect(previousMonth('2026-11-02')).toBe('2026-10');
    expect(previousMonth('2027-01-04')).toBe('2026-12');
  });

  it('estimativa de prova pela melhor corrida e sem extrapolar demais', () => {
    expect(raceEstimate([{ date: '2026-10-10', meters: 2_000, seconds: 600 }])).toBeNull();
    const estimate = raceEstimate([
      { date: '2026-10-03', meters: 5_000, seconds: 1_800 },
      { date: '2026-10-17', meters: 10_000, seconds: 3_300 },
    ]);
    expect(estimate?.basedOn.meters).toBe(10_000);
    expect(estimate?.races.map((r) => r.label)).toEqual(['5 km', '10 km', '21,1 km']);
    const short = raceEstimate([{ date: '2026-10-03', meters: 5_000, seconds: 1_500 }]);
    expect(short?.races.map((r) => r.label)).toEqual(['5 km', '10 km']);
    expect(short?.races[0]?.seconds).toBe(1_500);
    expect(formatDuration(3_725)).toBe('1h02min05s');
  });

  it('compara só com o próprio mês anterior, sem promessa nem culpa', () => {
    const report = summarize(
      '2026-10',
      'Ana',
      [
        week({
          weightKg: 80,
          checkIn: {
            energy: 4,
            sleep: 3,
            soreness: null,
            intensityFeel: null,
            barrier: null,
            foodDifficulty: null,
          },
        }),
        week({ weightKg: 79.4 }),
      ],
      [week({ done: 2 })],
      [{ date: '2026-10-10', meters: 8_000, seconds: 2_880 }],
      [{ status: 'OK', findings: [], strengths: [], focus: 'Manter as duas sessões-chave.' }],
    );
    expect(report.sessions).toEqual({ planned: 8, done: 6, keyPlanned: 4, keyDone: 4, own: 0 });
    expect(report.previousRate).toBe(0.5);
    expect(report.weight).toEqual({ first: 80, last: 79.4 });
    const text = reportMessage(report);
    expect(text).toContain('6 de 8 sessões (75%)');
    expect(text).toContain('no mês anterior foram 50%');
    expect(languageViolations(text, 'mensagem')).toEqual([]);
    expect(text).not.toContain('—');
  });

  it('sessão que ainda não aconteceu fica fora da conta e treino por conta própria entra', () => {
    const report = (own: number) =>
      summarize(
        '2026-10',
        null,
        [week(), week({ upcoming: 1, missed: 0, ownWorkouts: own })],
        [],
        [],
        [],
      );
    expect(report(1).sessions).toMatchObject({ planned: 7, done: 6, own: 1 });
    expect(report(1).weeks[1]).toMatchObject({ planned: 3, upcoming: 0 });
    expect(reportMessage(report(1))).toContain(
      'Você concluiu 6 de 7 sessões (86%). E ainda fez 1 treino por conta própria.',
    );
    expect(reportMessage(report(3))).toContain('E ainda fez 3 treinos por conta própria.');
  });

  it('carrega o mês com o nome completo do aluno', async () => {
    let queue: unknown[][] = [...Array.from({ length: 12 }, () => []), [{ name: 'Ana Souza' }]];
    const query = () => {
      const rows = queue.shift() ?? [];
      const chain: object = new Proxy(
        {},
        {
          get: (_target, prop) =>
            prop === 'then' ? (resolve: (value: unknown) => unknown) => resolve(rows) : () => chain,
        },
      );
      return chain;
    };
    const report = await loadMonthlyReport(
      { select: query } as unknown as TenantTransaction,
      'u1',
      '2026-11',
    );
    expect(report?.fullName).toBe('Ana Souza');
    expect(report?.firstName).toBe('Ana');
    expect(report?.weeks.map((w) => w.weekStart)).toEqual([
      '2026-11-02',
      '2026-11-09',
      '2026-11-16',
      '2026-11-23',
      '2026-11-30',
    ]);
    queue = [];
    const unnamed = await loadMonthlyReport(
      { select: query } as unknown as TenantTransaction,
      'u1',
      '2026-11',
    );
    expect(unnamed?.fullName).toBeNull();
  });
});
