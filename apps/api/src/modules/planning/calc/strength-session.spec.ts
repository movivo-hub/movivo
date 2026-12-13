import { describe, expect, it } from 'vitest';

import type { strengthRules } from './params';
import { minimumRestFor, restRangeFor } from './strength-session';

type Rules = ReturnType<typeof strengthRules>;

const rulesWith = (restByKind: Rules['restByKind']): Rules => ({ restByKind }) as Rules;

describe('descanso por tipo de exercício', () => {
  it('sem faixa de força principal, o teto é o da própria faixa; core descansa como isolado', () => {
    const rules = rulesWith({ ISOLATION: { min: 45, max: 75 } });
    expect(restRangeFor(rules, 'CORE')).toEqual({
      min: 45,
      max: 75,
      label: 'core (descansa como isolado)',
    });
    expect(minimumRestFor(rules, 'CORE')).toBe(45);
  });

  it('sem faixa na metodologia, usa o descanso padrão', () => {
    const rules = rulesWith({});
    expect(restRangeFor(rules, 'COMPOUND')).toBeNull();
    expect(minimumRestFor(rules, 'COMPOUND')).toBe(90);
    expect(minimumRestFor(rules, 'ISOLATION')).toBe(60);
  });
});
