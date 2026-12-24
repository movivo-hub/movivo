import { describe, expect, it } from 'vitest';

import { plannedSlot } from './meal-clock';
import { mealByClock } from './orchestrator.service';

const at = (iso: string) => new Date(iso);
const plan = ['BREAKFAST', 'LUNCH', 'AFTERNOON_SNACK', 'DINNER'] as const;

describe('refeição pela hora local', () => {
  it('escolhe a refeição do horário entre as do plano', () => {
    expect(mealByClock(plan, at('2026-11-03T18:30:00Z'), 'America/Sao_Paulo')).toBe(
      'AFTERNOON_SNACK',
    );
    expect(mealByClock(plan, at('2026-11-03T15:00:00Z'), 'America/Sao_Paulo')).toBe('LUNCH');
    expect(mealByClock(plan, at('2026-11-03T11:00:00Z'), 'America/Sao_Paulo')).toBe('BREAKFAST');
    expect(mealByClock(plan, at('2026-11-03T23:00:00Z'), 'America/Sao_Paulo')).toBe('DINNER');
  });

  it('sem a refeição da hora no plano, não adivinha', () => {
    expect(
      mealByClock(['BREAKFAST', 'LUNCH'], at('2026-11-04T01:30:00Z'), 'America/Sao_Paulo'),
    ).toBeNull();
  });
});

describe('refeição pedida pelo aluno', () => {
  it('fica a pedida quando está no plano', () => {
    expect(plannedSlot('DINNER', plan)).toBe('DINNER');
  });

  it('lanche que não está no plano usa o lanche que existe', () => {
    expect(plannedSlot('PRE_WORKOUT', plan)).toBe('AFTERNOON_SNACK');
    expect(plannedSlot('SUPPER', ['LUNCH', 'MORNING_SNACK'])).toBe('MORNING_SNACK');
  });

  it('refeição principal fora do plano ou plano sem lanche: não adivinha', () => {
    expect(plannedSlot('BREAKFAST', ['LUNCH', 'AFTERNOON_SNACK'])).toBeNull();
    expect(plannedSlot('PRE_WORKOUT', ['LUNCH', 'DINNER'])).toBeNull();
  });
});
