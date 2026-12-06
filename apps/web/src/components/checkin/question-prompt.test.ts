import { describe, expect, it } from 'vitest';

import { parsePrompt } from './question-prompt';

describe('parsePrompt', () => {
  it('sem nota entre parênteses devolve só o título', () => {
    expect(parsePrompt('Como foi o seu sono?')).toEqual({
      title: 'Como foi o seu sono?',
      optional: false,
    });
  });

  it('lê os extremos da escala', () => {
    expect(parsePrompt('Disposição hoje (1 = sem energia, 5 = muita energia)')).toEqual({
      title: 'Disposição hoje',
      low: 'sem energia',
      high: 'muita energia',
      optional: false,
    });
  });

  it('separa a ajuda e marca a pergunta opcional', () => {
    expect(parsePrompt('Algo mais? (opcional; conte o que quiser)')).toEqual({
      title: 'Algo mais?',
      optional: true,
      help: 'Conte o que quiser.',
    });
  });

  it('não repete a pontuação final da ajuda', () => {
    expect(parsePrompt('Peso (em jejum, se puder!)')).toEqual({
      title: 'Peso',
      optional: false,
      help: 'Em jejum, se puder!',
    });
  });

  it('nota só com opcional não vira ajuda', () => {
    expect(parsePrompt('Cintura ( Opcional )')).toEqual({ title: 'Cintura', optional: true });
  });

  it('nota vazia não vira ajuda', () => {
    expect(parsePrompt('Cintura ( ; )')).toEqual({ title: 'Cintura', optional: false });
  });
});
