import { describe, expect, it } from 'vitest';

import { clockLabel, reminderDecision } from './meal-timing';

describe('horário de refeição avisado pelo aluno', () => {
  it('sem aviso, o lembrete sai no horário de sempre', () => {
    expect(reminderDecision('LUNCH', '12:30', [])).toEqual({ verdict: 'SEND' });
  });

  it('o lembrete da refeição adiada espera o horário avisado', () => {
    expect(reminderDecision('LUNCH', '12:30', [{ slot: 'LUNCH', at: '14:00' }])).toEqual({
      verdict: 'LATER',
      delayMs: 90 * 60_000,
    });
    expect(reminderDecision('LUNCH', '14:00', [{ slot: 'LUNCH', at: '14:00' }])).toEqual({
      verdict: 'SEND',
    });
  });

  it('almoço às 17h: o lembrete do lanche das 15h30 não sai', () => {
    const delays = [{ slot: 'LUNCH' as const, at: '17:00' }];
    expect(reminderDecision('AFTERNOON_SNACK', '15:30', delays)).toEqual({ verdict: 'SKIP' });
    expect(reminderDecision('DINNER', '19:30', delays)).toEqual({ verdict: 'SEND' });
    expect(reminderDecision('BREAKFAST', '07:30', delays)).toEqual({ verdict: 'SEND' });
  });

  it('refeição sem horário fixo de lembrete não segura as outras', () => {
    expect(reminderDecision('BREAKFAST', '07:30', [{ slot: 'PRE_WORKOUT', at: '09:00' }])).toEqual({
      verdict: 'SEND',
    });
    expect(reminderDecision('PRE_WORKOUT', '07:30', [{ slot: 'BREAKFAST', at: '09:00' }])).toEqual({
      verdict: 'SEND',
    });
  });

  it('o horário vira texto curto', () => {
    expect(clockLabel('17:00')).toBe('17h');
    expect(clockLabel('09:30')).toBe('9h30');
  });
});
