import { describe, expect, it, vi } from 'vitest';

import { recordKnowledgeGap } from './knowledge-gaps';

function fakeTx(returned: unknown[]) {
  const values = vi.fn();
  const conflict = vi.fn();
  const tx = {
    insert: () => ({
      values: (row: unknown) => {
        values(row);
        return {
          onConflictDoUpdate: (options: unknown) => {
            conflict(options);
            return { returning: () => Promise.resolve(returned) };
          },
        };
      },
    }),
  };
  return { tx, values, conflict };
}

describe('recordKnowledgeGap', () => {
  it('registra o tema em minúsculas, sem dado pessoal, somando ocorrências', async () => {
    const { tx, values, conflict } = fakeTx([{ id: 'lacuna' }]);
    const id = await recordKnowledgeGap(tx as never, {
      query: '  Dor  Patelofemoral e AGACHAMENTO ',
      concern: 'Aluno com e-mail joao@exemplo.com acha que não pode agachar',
      domain: 'TRAINING',
    });
    expect(id).toBe('lacuna');
    const row = values.mock.calls[0]?.[0] as { query: string; concern: string; origin: string };
    expect(row.query).toBe('dor patelofemoral e agachamento');
    expect(row.concern).not.toContain('joao@exemplo.com');
    expect(row.origin).toBe('PROTOCOL');
    expect(conflict).toHaveBeenCalledOnce();
  });

  it('tema curto demais não é registrado', async () => {
    const { tx, values } = fakeTx([]);
    expect(
      await recordKnowledgeGap(tx as never, { query: 'dor', concern: 'x', domain: 'NUTRITION' }),
    ).toBeNull();
    expect(values).not.toHaveBeenCalled();
  });

  it('sem linha devolvida, responde nulo; origem da equipe é mantida', async () => {
    const { tx, values } = fakeTx([]);
    expect(
      await recordKnowledgeGap(tx as never, {
        query: 'carboidrato à noite',
        concern: 'Acha que engorda',
        domain: 'NUTRITION',
        origin: 'STAFF',
      }),
    ).toBeNull();
    expect((values.mock.calls[0]?.[0] as { origin: string }).origin).toBe('STAFF');
  });
});
