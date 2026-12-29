import { describe, expect, it } from 'vitest';

import { fakeTransaction } from '../../../core/database/fake-transaction.fixture';
import { foodItems } from '../../../core/database/schema';
import { FoodCatalogService } from './food-catalog.service';

const row = (id: string, name: string, energyKcal: number) => ({
  id,
  name,
  category: 'Frutas e derivados',
  per100g: { energyKcal, proteinG: 1, carbsG: 10, fatG: 0, fiberG: 1, micros: {} },
});
const FUJI = row('fuji', 'Maçã, Fuji, com casca, crua', 56);
const MACAUBA = row('macauba', 'Macaúba, crua', 404);
const PRATA = row('prata', 'Banana, prata, crua', 98);

const build = () =>
  new FoodCatalogService(fakeTransaction([[foodItems, [MACAUBA, FUJI, PRATA]]]).db);

describe('FoodCatalogService', () => {
  it('procura todos os alimentos de um registro de uma vez, cada um no seu lugar', async () => {
    expect(await build().bestMatches(['maçã', 'pizza', 'banana'])).toEqual([FUJI, null, PRATA]);
    expect(await build().bestMatches([])).toEqual([]);
  });

  it('a busca digitada traz o alimento comum primeiro e respeita o limite', async () => {
    expect(await build().search('maca')).toEqual([FUJI, MACAUBA]);
    expect(await build().search('maca', 1)).toEqual([FUJI]);
    expect(await build().search('de')).toEqual([]);
  });
});
