import { describe, expect, it, vi } from 'vitest';

import type { SafetySeverity } from '@movivo/shared';

import type { TenantTransaction } from '../../../core/database/tenant-database.service';
import { SafetyService } from './safety.service';
import { signalOf } from './sentinel-rules';

async function raised(active: { kind: string; severity: SafetySeverity }[], times = 1) {
  const values = vi.fn(() => ({ returning: async () => [{ id: 'novo' }] }));
  const tx = {
    select: () => ({ from: () => ({ where: async () => [...active] }) }),
    insert: () => ({ values }),
  };
  const events = { record: vi.fn(async () => undefined) };
  const service = new SafetyService(undefined as never, events as never, undefined as never);
  const signal = signalOf('EATING_DISORDER_SIGNS', 'provoquei vômito', null);
  const ids = await service.raiseIn(
    tx as unknown as TenantTransaction,
    'u1',
    Array.from({ length: times }, () => signal),
    'DETECTOR',
  );
  return { ids, values, events };
}

describe('registro de sinal de segurança', () => {
  it('sinal urgente abre um caso para a equipe, uma vez só', async () => {
    const { ids, values, events } = await raised([], 2);
    expect(ids).toHaveLength(1);
    expect(values).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'SAFETY', priority: 'HIGH' }),
    );
    expect(events.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ type: 'ExceptionOpened' }),
    );
  });

  it('sinal ativo de menor gravidade não esconde o relato mais grave', async () => {
    const { ids } = await raised([{ kind: 'EATING_DISORDER_SIGNS', severity: 'ATTENTION' }]);
    expect(ids).toHaveLength(1);
  });

  it('sinal já ativo com a mesma gravidade não se repete', async () => {
    const { ids } = await raised([{ kind: 'EATING_DISORDER_SIGNS', severity: 'URGENT' }]);
    expect(ids).toEqual([]);
  });
});
