import { describe, expect, it, vi } from 'vitest';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import { foodItems } from '../../core/database/schema';
import { FoodCandidatesService } from './food-candidates.service';

describe('FoodCandidatesService.preferencesOf', () => {
  it('junta alergias, notas da anamnese e gostos declarados', async () => {
    const read = vi.fn().mockResolvedValue({
      slices: {
        safety: {
          healthRecords: [
            { kind: 'FOOD_ALLERGY', summary: 'Camarão (SEVERE_ALLERGY)' },
            { kind: 'NOTES', summary: 'Alimentos que gosta: banana | outra nota' },
          ],
        },
        preferences: [{ domain: 'FOOD', key: 'food:jilo', value: 'DISLIKES' }],
      },
    });
    const service = new FoodCandidatesService({} as never, { read } as never);

    expect(await service.preferencesOf('u1')).toEqual({
      allergenTerms: ['camarao'],
      likedFoods: 'banana',
      dislikedFoods: 'jilo',
    });
    expect(read).toHaveBeenCalledWith('u1', ['safety', 'preferences']);
  });
});

describe('FoodCandidatesService.byIds', () => {
  it('lê só os alimentos do plano editado, sem repetir', async () => {
    const rice = {
      id: 'arroz',
      name: 'Arroz, branco, cozido',
      category: 'Cereais',
      per100g: { energyKcal: 128, proteinG: 2.5, carbsG: 28, fatG: 0.2, fiberG: 1.6 },
    };
    const { db } = fakeTransaction([[foodItems, [rice]]]);
    const service = new FoodCandidatesService(db, {} as never);

    expect(await service.byIds(['arroz', 'arroz'])).toMatchObject([{ id: 'arroz' }]);
    expect(await service.byIds([])).toEqual([]);
  });
});
