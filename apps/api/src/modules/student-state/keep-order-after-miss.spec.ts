import { describe, expect, it } from 'vitest';

import { asksToKeepOrderAfterMiss } from './onboarding-projection';

describe('asksToKeepOrderAfterMiss', () => {
  it.each([
    'Se eu faltar, não quero que mude a ordem dos dias',
    'Prefiro manter a mesma ordem, se perder um dia segue o próximo',
    'Não precisa reorganizar os dias quando eu faltar',
    'não repor treino perdido',
  ])('reconhece "%s"', (text) => {
    expect(asksToKeepOrderAfterMiss(text)).toBe(true);
  });

  it.each(['Gosto de treinar de manhã', 'Prefiro treinos curtos', '', null])(
    'ignora "%s"',
    (text) => {
      expect(asksToKeepOrderAfterMiss(text)).toBe(false);
    },
  );
});
