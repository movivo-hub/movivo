import { describe, expect, it } from 'vitest';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import {
  bodyMeasurements,
  checkIns,
  dailyCheckIns,
  foodLogs,
  scheduledSessions,
  sessionExecutions,
} from '../../core/database/schema';
import { isQuietWeek } from './quiet-week';

const SUNDAY = '2026-12-27';
const DAY = '2026-12-23';
const quiet = (answers: Parameters<typeof fakeTransaction>[0] = []) =>
  isQuietWeek(fakeTransaction(answers).tx, 'aluno', SUNDAY);

describe('semana sem nenhum registro', () => {
  it('sem treino, refeição, peso nem check-in é semana quieta, mesmo com treino marcado', async () => {
    expect(await quiet()).toBe(true);
    const missed = { on: DAY, status: 'MISSED', priority: 'KEY', execution: null };
    expect(await quiet([[scheduledSessions, [missed]]])).toBe(true);
  });

  it('qualquer registro do aluno tira a semana do silêncio', async () => {
    const own = { on: DAY, rpe: 6, load: 200, pain: [], scheduledSessionId: null };
    const done = { on: DAY, status: 'DONE', priority: 'KEY', execution: 'COMPLETED' };
    const opened = { on: DAY, status: 'MISSED', priority: 'KEY', execution: 'IN_PROGRESS' };
    expect(await quiet([[sessionExecutions, [own]]])).toBe(false);
    expect(await quiet([[scheduledSessions, [done]]])).toBe(false);
    expect(await quiet([[scheduledSessions, [opened]]])).toBe(false);
    expect(await quiet([[foodLogs, [{ on: DAY }]]])).toBe(false);
    expect(await quiet([[bodyMeasurements, [{ on: DAY, value: 80 }]]])).toBe(false);
    const weekly = { answers: {}, askedAt: new Date(`${DAY}T18:00:00Z`) };
    expect(await quiet([[checkIns, [weekly]]])).toBe(false);
    expect(await quiet([[dailyCheckIns, [{ id: 'check-in' }]]])).toBe(false);
  });
});
