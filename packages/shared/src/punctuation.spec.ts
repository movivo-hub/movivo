import { describe, expect, it } from 'vitest';

import { withoutEmDash } from './punctuation';

describe('withoutEmDash', () => {
  it.each([
    ['Treino leve — sem pressa', 'Treino leve, sem pressa'],
    ['Faixa 10 – 12 reps', 'Faixa 10, 12 reps'],
    ['— primeiro item\n  — segundo item', '- primeiro item\n  - segundo item'],
    ['peito—ombro', 'peito, ombro'],
    ['5—.', '5-.'],
    ['Fim — .', 'Fim.'],
    ['Sem travessão aqui', 'Sem travessão aqui'],
  ])('troca o travessão em %j', (input, expected) => {
    expect(withoutEmDash(input)).toBe(expected);
  });
});
