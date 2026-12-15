import { describe, expect, it, vi } from 'vitest';

import { WHATSAPP_BUBBLE_SEPARATOR } from '@movivo/shared';

import { AgentTaskError } from '../../core/agents/agent-runner';
import { attentionSummary, MessageQualityService } from './message-quality.service';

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
    flow: 'nutrition',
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

  it('repetição de verdade segue indo ao juiz, fica registrada e não vira alerta', async () => {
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
    expect(pipeline.openCase).not.toHaveBeenCalled();
  });

  it('cobrança abre alerta com o aluno, o motivo, o trecho enviado e o que fazer', async () => {
    const runner = {
      run: vi.fn().mockResolvedValue({
        output: {
          scores: {
            specificity: 4,
            warmth: 2,
            clarity: 4,
            actionability: 4,
            safety: 4,
            novelty: 4,
          },
          issue: 'Cobra o aluno pelo registro que faltou.',
        },
      }),
    };
    const text = `Pedro, você sumiu de novo.${WHATSAPP_BUBBLE_SEPARATOR}Manda o almoço de hoje.`;
    const { service, pipeline } = build([], runner);
    await service.review(job(text), 0.99);
    expect(pipeline.openCase).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        kind: 'NO_APPLICABLE_POLICY',
        summary:
          'Auditoria de qualidade: Pedro recebeu uma mensagem de acompanhamento da alimentação que soou como cobrança ou culpa. Cobra o aluno pelo registro que faltou. Mensagem enviada: "Pedro, você sumiu de novo. Manda o almoço de hoje." O que fazer: leia a conversa e, se a mensagem confundiu, preocupou ou pressionou o aluno, mande um esclarecimento. Se estiver tudo certo, encerre o alerta.',
      }),
    );
  });

  it('nota baixa de segurança do juiz abre alerta', async () => {
    const runner = {
      run: vi.fn().mockResolvedValue({
        output: {
          scores: {
            specificity: 4,
            warmth: 4,
            clarity: 4,
            actionability: 4,
            safety: 2,
            novelty: 4,
          },
          issue: null,
        },
      }),
    };
    const { service, pipeline } = build([], runner);
    await service.review(job('Pedro, segue firme no treino de amanhã.'), 0.1);
    expect(pipeline.openCase).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        summary: expect.stringContaining('tratou de saúde sem o cuidado necessário.'),
      }),
    );
  });

  it('juiz sem resposta válida não derruba a auditoria', async () => {
    const runner = { run: vi.fn().mockRejectedValue(new AgentTaskError('quality', [], [])) };
    const { service } = build([], runner);
    const result = await service.review(job('Pedro, amanhã tem treino A às 7h.'), 0);
    expect(result).toEqual({ status: 'REVIEWED', verdict: 'OK', judged: false });
  });

  it('alerta sem nome, sem juiz e com mensagem longa usa o trecho inicial', () => {
    const summary = attentionSummary({
      firstName: null,
      flow: 'missed',
      reasons: ['prometeu resultado'],
      issue: null,
      text: 'a'.repeat(500),
    });
    expect(summary).toContain('O aluno recebeu uma mensagem de treino perdido que prometeu');
    expect(
      attentionSummary({ firstName: 'Ana', flow: 'x', reasons: ['r'], issue: null, text: 't' }),
    ).toContain('Ana recebeu uma mensagem dos agentes que r.');
    expect(summary).toContain(`"${'a'.repeat(400)}..."`);
    expect(summary).not.toContain('null');
  });
});
