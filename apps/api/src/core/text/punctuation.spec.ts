import { describe, expect, it } from 'vitest';

import { withoutEmDash } from './punctuation';

describe('withoutEmDash', () => {
  it.each([
    [
      'Ainda não consigo ouvir áudio por aqui — pode escrever?',
      'Ainda não consigo ouvir áudio por aqui, pode escrever?',
    ],
    ['Agachamento — 3 × 10', 'Agachamento, 3 × 10'],
    ['— primeiro\n— segundo', '- primeiro\n- segundo'],
    ['treino—descanso', 'treino, descanso'],
    ['Ritmo: —', 'Ritmo: -'],
    ['Faça 4–6 séries', 'Faça 4–6 séries'],
    ['Bom trabalho – continue assim', 'Bom trabalho, continue assim'],
    ['Fim — .', 'Fim.'],
  ])('%s', (input, expected) => {
    expect(withoutEmDash(input)).toBe(expected);
  });

  it('não mexe em texto sem travessão', () => {
    expect(withoutEmDash('Oi, tudo bem? Seu treino está pronto.')).toBe(
      'Oi, tudo bem? Seu treino está pronto.',
    );
  });
});
