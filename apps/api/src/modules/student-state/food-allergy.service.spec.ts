import { describe, expect, it, vi } from 'vitest';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import { studentHealthRecords } from '../../core/database/schema';
import { allergenTerms } from '../planning/calc/allergens';
import { FoodAllergyService } from './food-allergy.service';

const USER = '22222222-2222-4222-8222-222222222222';
const SHRIMP = { allergen: 'Camarão', severity: 'ALLERGY' } as const;

function setup(known: string[] = [], consented = true) {
  const { db, written } = fakeTransaction();
  const healthRecords = known.map((summary) => ({ kind: 'FOOD_ALLERGY', summary }));
  const service = new FoodAllergyService(
    db,
    { encryptHealth: async (text: string) => `cifrado:${text}` } as never,
    { hasActiveForUser: vi.fn(async () => consented) } as never,
    { read: async () => ({ slices: { safety: { healthRecords } } }) } as never,
  );
  return { service, saved: () => written(studentHealthRecords) };
}

describe('alergia contada fora da anamnese', () => {
  it('entra na ficha cifrada e no formato que tira o alimento do cardápio', async () => {
    const { service, saved } = setup(['leite (ALLERGY)']);
    expect(await service.add(USER, SHRIMP)).toBe(true);
    const [record] = saved();
    expect(record).toMatchObject({
      op: 'insert',
      values: { userId: USER, kind: 'FOOD_ALLERGY', origin: 'DECLARED' },
    });
    const { summary } = JSON.parse(String(record?.values.payload).replace('cifrado:', ''));
    expect(
      allergenTerms({ safety: { healthRecords: [{ kind: 'FOOD_ALLERGY', summary }] } }),
    ).toEqual(['camarao']);
  });

  it('a que já está na ficha não entra duas vezes', async () => {
    const { service, saved } = setup(['camarão (SEVERE_ALLERGY)']);
    expect(await service.add(USER, SHRIMP)).toBe(true);
    expect(saved()).toEqual([]);
  });

  it('sem autorização para dados de saúde, nada é guardado', async () => {
    const { service, saved } = setup([], false);
    expect(await service.add(USER, SHRIMP)).toBe(false);
    expect(saved()).toEqual([]);
  });
});
