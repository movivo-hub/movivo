import { exampleParameters, methodologyDomainSpec } from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import type { TenantDatabase } from '../../core/database/tenant-database.service';
import { PublishedMethodologyReader } from './published-methodology.reader';

const ROW = {
  domain: 'COMMUNICATION',
  version: 4,
  parameters: exampleParameters(methodologyDomainSpec('COMMUNICATION')),
  guidance: { voice: 'fale como gente', examples: 'exemplos longos' },
};

function readerWith(rows: readonly unknown[]) {
  const where = vi.fn(async () => rows);
  const tx = { select: () => ({ from: () => ({ where }) }) };
  const db = { runAsSystem: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)) };
  return new PublishedMethodologyReader(db as unknown as TenantDatabase);
}

describe('PublishedMethodologyReader', () => {
  it('renderiza os domínios publicados e respeita o foco pedido', async () => {
    const reader = readerWith([ROW]);

    const full = await reader.render(['COMMUNICATION', 'STRENGTH']);
    const focused = await reader.render(['COMMUNICATION'], { COMMUNICATION: ['voice'] });

    expect(full.versions).toEqual({ COMMUNICATION: 4 });
    expect(full.text).toContain('exemplos longos');
    expect(focused.text).toContain('fale como gente');
    expect(focused.text).not.toContain('exemplos longos');
  });
});
