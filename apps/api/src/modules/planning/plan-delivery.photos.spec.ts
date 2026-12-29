import { describe, expect, it, vi } from 'vitest';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import {
  anamnesisSessionPhotos,
  bodyAssessments,
  nutritionPlans,
  trainingPlans,
} from '../../core/database/schema';
import { PlanDelivery, UNREAD_PHOTOS_MESSAGE } from './plan-delivery.service';

const USER = 'e3f9286c-7372-4f53-8b25-401b2d161c14';
const plan = (id: string) => ({ id, startsOn: '2026-01-01' });

async function firstDelivery(photos: object[], readings: object[], plans = [plan('t1')]) {
  const { db } = fakeTransaction([
    [trainingPlans, plans],
    [nutritionPlans, [plan('n1')]],
    [anamnesisSessionPhotos, photos],
    [bodyAssessments, readings],
  ]);
  const enqueue = vi.fn().mockResolvedValue(undefined);
  const service = new PlanDelivery(
    db,
    { enqueue } as never,
    {} as never,
    { register: vi.fn() } as never,
    { pendingFor: async () => null } as never,
  );
  await service.sendProtocols(USER, 'entrega-1');
  return (enqueue.mock.calls[0]?.[2] as { text: string }).text.split('\n---\n');
}

describe('fotos que não deu para avaliar', () => {
  it('a primeira entrega conta isso ao aluno e como mandar novas', async () => {
    const bubbles = await firstDelivery([{ id: 'foto' }], []);
    expect(bubbles.at(-1)).toBe(UNREAD_PHOTOS_MESSAGE);
    expect(UNREAD_PHOTOS_MESSAGE).not.toMatch(/sistema|modelo|IA\b/);
  });

  it('não aparece sem fotos, com a avaliação feita ou nas entregas seguintes', async () => {
    for (const bubbles of [
      await firstDelivery([], []),
      await firstDelivery([{ id: 'foto' }], [{ id: 'avaliacao' }]),
      await firstDelivery([{ id: 'foto' }], [], [plan('t1'), plan('t2')]),
    ]) {
      expect(bubbles).not.toContain(UNREAD_PHOTOS_MESSAGE);
    }
  });
});
