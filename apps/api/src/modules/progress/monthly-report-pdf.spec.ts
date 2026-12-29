import { describe, expect, it } from 'vitest';

import type { WeekMetrics } from '@movivo/shared';

import { summarize } from './monthly-report';
import { comparison, monthlyReportPdf } from './monthly-report-pdf';

const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const week = (weekStart: string, over: Partial<WeekMetrics> = {}): WeekMetrics => ({
  weekStart,
  planned: 4,
  done: 4,
  missed: 0,
  upcoming: 0,
  unfinished: 0,
  ownWorkouts: 0,
  keyPlanned: 2,
  keyDone: 1,
  load: 900,
  avgRpe: 6,
  painReports: 0,
  foodLogDays: 0,
  weightKg: null,
  checkIn: null,
  ...over,
});

const checkIn = (energy: number, motivation: number, win: string | null = null) => ({
  energy,
  sleep: null,
  soreness: 3,
  intensityFeel: null,
  barrier: null,
  foodDifficulty: null,
  stress: 6 - energy,
  motivation,
  win,
});

const isPdf = (buffer: Buffer) => buffer.subarray(0, 5).toString() === '%PDF-';

describe('PDF do relatório mensal', () => {
  it('monta o relatório completo com fotos, semanas, sensações, peso, ritmo e conquistas', async () => {
    const report = summarize(
      '2026-11',
      ' Ana  Souza ',
      [
        week('2026-11-02', {
          foodLogDays: 6,
          weightKg: 70,
          checkIn: checkIn(5, 1, 'Primeiro 10 km.'),
        }),
        week('2026-11-09', {
          done: 0,
          missed: 4,
          keyDone: 0,
          weightKg: 69.6,
          checkIn: checkIn(4, 2, 'Dormi melhor.'),
        }),
        week('2026-11-16', {
          planned: 0,
          done: 0,
          keyPlanned: 0,
          keyDone: 0,
          checkIn: checkIn(3, 1),
        }),
        week('2026-11-23', { done: 3, foodLogDays: 7, weightKg: 69.4 }),
      ],
      [week('2026-10-26', { done: 2 })],
      [{ date: '2026-11-20', meters: 10_000, seconds: 3_000 }],
      [{ status: 'OK', findings: [], strengths: [], focus: 'Dormir antes das 23h.' }],
    );
    expect(report.fullName).toBe('Ana  Souza');
    expect(report.firstName).toBe('Ana');
    expect(report.race?.races[0]).toMatchObject({ label: '5 km', meters: 5_000 });
    const pdf = await monthlyReportPdf(report, [
      {
        angle: 'FRONT',
        before: { takenOn: '2026-09-01', dataUri: PIXEL },
        now: { takenOn: '2026-11-28', dataUri: PIXEL },
      },
      {
        angle: 'BACK',
        before: { takenOn: '2026-09-01', dataUri: PIXEL },
        now: { takenOn: '2026-11-28', dataUri: PIXEL },
      },
    ]);
    expect(isPdf(pdf)).toBe(true);
  });

  it('monta o mês vazio sem fotos, peso, ritmo nem check-in', async () => {
    const report = summarize(
      '2026-11',
      null,
      [week('2026-11-02', { planned: 0, done: 0, keyPlanned: 0, keyDone: 0 })],
      [],
      [],
      [],
    );
    expect(report.firstName).toBeNull();
    expect(report.fullName).toBeNull();
    expect(isPdf(await monthlyReportPdf(report))).toBe(true);
    expect(isPdf(await monthlyReportPdf({ ...report, weeks: [] }))).toBe(true);
    const gained = summarize(
      '2026-11',
      'Ana',
      [week('2026-11-02', { weightKg: 70 }), week('2026-11-09', { weightKg: 70.5 })],
      [],
      [],
      [],
    );
    expect(gained.weight).toEqual({ first: 70, last: 70.5 });
    expect(isPdf(await monthlyReportPdf(gained))).toBe(true);
    const trainedAlone = summarize(
      '2026-11',
      'Ana',
      [week('2026-11-02', { ownWorkouts: 2 })],
      [],
      [],
      [],
    );
    expect(trainedAlone.sessions.own).toBe(2);
    expect(isPdf(await monthlyReportPdf(trainedAlone))).toBe(true);
  });

  it('compara a taxa de sessões só com o mês anterior do próprio aluno', () => {
    const base = summarize('2026-01', 'Ana', [week('2026-01-05', { done: 3 })], [], [], []);
    expect(comparison(base)).toBe('Primeiro mês acompanhado.');
    expect(comparison({ ...base, previousRate: 0.75 })).toBe('Igual a dezembro.');
    expect(comparison({ ...base, previousRate: 0.5 })).toBe('25 pontos acima de dezembro.');
    expect(comparison({ ...base, previousRate: 1 })).toBe('25 pontos abaixo de dezembro.');
  });
});
