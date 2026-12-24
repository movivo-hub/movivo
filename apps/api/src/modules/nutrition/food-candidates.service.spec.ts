import { describe, expect, it, vi } from 'vitest';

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
