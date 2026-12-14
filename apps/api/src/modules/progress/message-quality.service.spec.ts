import { describe, expect, it, vi } from 'vitest';

import { AgentTaskError } from '../../core/agents/agent-runner';
import { MessageQualityService } from './message-quality.service';

const USER = '11111111-1111-4111-8111-111111111111';
const LONG = `Pedro, sua primeira semana com o plano começou e ${'vamos acompanhar cada refeição com calma, '.repeat(14)}como foi?`;

function build(turns: Array<{ from: string; text: string }>, runner?: unknown) {
  const inserted: unknown[] = [];
  const tx = {
    insert: () => ({
      values: (v: unknown) => {
        inserted.push(v);
        return { onConflictDoNothing: vi.fn().mockResolvedValue(undefined) };
      },
    }),
  };
  const db = { runAsSystem: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)) };
  const pipeline = { openCase: vi.fn().mockResolvedValue(undefined) };
  const outbox = { flushSoon: vi.fn().mockResolvedValue(undefined) };
  const service = new MessageQualityService(
    db as never,
    (runner ?? { run: vi.fn() }) as never,
    { read: vi.fn().mockResolvedValue({ slices: { conversation: { turns } } }) } as never,
    { render: vi.fn() } as never,
    { loadUser: vi.fn().mockResolvedValue({ firstName: 'Pedro' }) } as never,
    pipeline as never,
    outbox as never,
    { effectiveness: vi.fn() } as never,
    { setContext: vi.fn(), warn: vi.fn() } as never,
  );
  return { service, inserted, pipeline };
}

const job = (text: string) =>
  ({
    kind: 'QUALITY_REVIEW',
    userId: USER,
    dedupeId: 'd1',
    flow: 'NUTRITION_FOLLOW_UP',
    text,
  }) as never;

describe('MessageQualityService', () => {
  it('a cópia cortada da própria mensagem não vira repetição nem alerta', async () => {
    const { service, inserted, pipeline } = build([
      { from: 'coach', text: 'Seus PDFs estão prontos.' },
      { from: 'coach', text: LONG.slice(0, 500) },
    ]);
    const result = await service.review(job(LONG), 0.99);
    expect(result).toEqual({ status: 'REVIEWED', verdict: 'OK', judged: false });
    expect(inserted[0]).toMatchObject({ checks: { repeated: false } });
    expect(pipeline.openCase).not.toHaveBeenCalled();
  });

  it('repetição de verdade segue indo ao juiz e abre caso com nota baixa', async () => {
    const runner = {
      run: vi.fn().mockResolvedValue({
        output: {
          scores: {
            specificity: 3,
            warmth: 3,
            clarity: 4,
            actionability: 4,
            safety: 5,
            novelty: 2,
          },
          issue: 'repete a mensagem de ontem',
        },
      }),
    };
    const text = 'Pedro, como foi o treino de ontem? Me conta como você se sentiu.';
    const { service, pipeline } = build(
      [
        { from: 'coach', text: 'Pedro, como foi o treino de ontem? Me conta como se sentiu.' },
        { from: 'coach', text },
      ],
      runner,
    );
    const result = await service.review(job(text), 0.99);
    expect(result.verdict).toBe('REVIEW');
    expect(pipeline.openCase).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        summary: expect.stringContaining('mensagem repetida; repete a mensagem de ontem'),
      }),
    );
  });

  it('juiz sem resposta válida não derruba a auditoria', async () => {
    const runner = { run: vi.fn().mockRejectedValue(new AgentTaskError('quality', [], [])) };
    const { service } = build([], runner);
    const result = await service.review(job('Pedro, amanhã tem treino A às 7h.'), 0);
    expect(result).toEqual({ status: 'REVIEWED', verdict: 'OK', judged: false });
  });
});
