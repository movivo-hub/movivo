import { describe, expect, it } from 'vitest';

import { shareDishWeight } from './dish-weight';

const items = (...portions: Array<[string, number]>) =>
  portions.map(([label, grams]) => ({ label, grams }));

describe('peso do prato inteiro (achado de 2026-12-21)', () => {
  it('reparte o peso dito entre os ingredientes, na proporção que o relato deu', () => {
    const shared = shareDishWeight(
      '180g de frango com batata e molho branco\n100g arroz branco\n1 bombom',
      items(
        ['peito de frango cozido', 180],
        ['batata cozida', 100],
        ['molho branco', 40],
        ['arroz branco cozido', 100],
        ['bombom', 12],
      ),
    );
    expect(shared).toEqual(
      items(
        ['peito de frango cozido', 101],
        ['batata cozida', 56],
        ['molho branco', 23],
        ['arroz branco cozido', 100],
        ['bombom', 12],
      ),
    );
  });

  it('aceita quilo e vírgula, e nunca zera um item', () => {
    expect(
      shareDishWeight('0,3 kg de macarrão com carne', items(['macarrão', 300], ['carne moída', 1])),
    ).toEqual(items(['macarrão', 300], ['carne moída', 1]));
    expect(
      shareDishWeight('0,3 kg de macarrão com carne', items(['macarrão', 600], ['carne moída', 1])),
    ).toEqual(items(['macarrão', 300], ['carne moída', 1]));
  });

  it('não mexe no que já cabe no peso, no que foi pesado à parte nem no alimento sozinho', () => {
    const fits = items(['ovo mexido', 200], ['tomate cru', 50]);
    expect(shareDishWeight('250g ovo mexido com tomate', fits)).toEqual(fits);
    const buttered = items(['pão francês', 50], ['manteiga', 6]);
    expect(shareDishWeight('50 g de pão com manteiga', buttered)).toEqual(buttered);
    const apart = items(['frango grelhado', 150], ['salada de alface', 80]);
    expect(shareDishWeight('150 g de frango com salada', apart)).toEqual(apart);
    const weighed = items(['frango grelhado', 150], ['arroz branco cozido', 100]);
    expect(shareDishWeight('150 g de frango com 100 g de arroz', weighed)).toEqual(weighed);
    const alone = items(['carne cozida', 200]);
    expect(shareDishWeight('200 g de carne cozida com osso e mandioca à parte', alone)).toEqual(
      alone,
    );
  });
});
