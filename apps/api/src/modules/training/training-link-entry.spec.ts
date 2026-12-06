import { describe, expect, it } from 'vitest';

import { entryOf } from './training-link.service';

describe('entryOf', () => {
  it('check-in da semana e reavaliação têm entrada própria, separada do diário', () => {
    expect(entryOf('/check-in')).toEqual({ path: '/check-in/acessar', shortPrefix: '/check-in' });
    expect(entryOf('/reavaliacao')).toEqual({
      path: '/reavaliacao/acessar',
      shortPrefix: '/reavaliacao',
    });
  });

  it('o resto segue pela entrada do dia', () => {
    expect(entryOf()).toEqual({ path: '/hoje/acessar', shortPrefix: '/hoje' });
    expect(entryOf('/alimentacao')).toEqual({ path: '/hoje/acessar', shortPrefix: '/hoje' });
  });
});
