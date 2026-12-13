import { describe, expect, it } from 'vitest';

import { nameExceptions, nameMatchesLoosely, namePhrases } from './exercise-names';

describe('exceções no texto do aluno', () => {
  const text = 'leg press e hack dão mt dor tbm, menos o leg horiontal';

  it('a frase de exceção não vira gatilho e vira exceção', () => {
    expect(namePhrases(text)).toEqual([
      ['leg', 'pres'],
      ['hack', 'dao', 'dor'],
    ]);
    expect(nameExceptions(text)).toEqual([['leg', 'horiontal']]);
  });

  it('reconhece exceto, tirando, salvo e "com exceção do"', () => {
    expect(nameExceptions('agachamento exceto smith; tirando o hack')).toEqual([
      ['smith'],
      ['hack'],
    ]);
    expect(nameExceptions('remada, salvo a cavalinho, com exceção do serrote')).toEqual([
      ['cavalinho'],
      ['serrote'],
    ]);
    expect(nameExceptions('menos o')).toEqual([]);
    expect(nameExceptions('leg press')).toEqual([]);
  });
});

describe('nome com erro de digitação', () => {
  const matches = (term: string) =>
    nameMatchesLoosely('Leg Press Horizontal (Máquina)', [['leg', term]]);

  it('aceita uma letra a menos, a mais ou trocada', () => {
    expect(matches('horiontal')).toBe(true);
    expect(matches('horizonttal')).toBe(true);
    expect(matches('horizantal')).toBe(true);
    expect(matches('horizontalz')).toBe(true);
    expect(matches('hori')).toBe(true);
  });

  it('recusa duas diferenças, tamanho muito diferente e termo curto', () => {
    expect(matches('huriuontal')).toBe(false);
    expect(matches('hrzontal')).toBe(false);
    expect(matches('hrizntal')).toBe(false);
    expect(nameMatchesLoosely('Leg Press Horizontal (Máquina)', [['lgg']])).toBe(false);
    expect(nameMatchesLoosely('Leg Press Horizontal (Máquina)', [])).toBe(false);
  });
});
