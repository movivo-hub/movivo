import { DEFAULT_BEHAVIOR_FLAGS } from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import { AgentTaskError } from '../../core/agents/agent-runner';
import { guardrailSummary, NEEDS_PROFESSIONAL_SUMMARY } from './answer-hold';
import { PROPORTIONAL_ANSWER_RULE } from './answer-variants';
import * as msg from './messages';
import { ConversationOrchestrator } from './orchestrator.service';
import { COMPLETE_ANSWER_RULE } from './tasks';

const FLAG = { label: 'dose de medicamento' };
const MODEL_REPLY = 'resposta da nutricionista';

function build(options: {
  inputFlagged?: boolean;
  outputFlagged?: boolean;
  needsProfessional?: boolean;
  failure?: unknown;
  quality?: 'legacy' | 'v2';
}) {
  const run = vi.fn(async () => {
    if (options.failure) throw options.failure;
    return {
      output: { reply: MODEL_REPLY, needsProfessional: options.needsProfessional ?? false },
    };
  });
  const evaluate = vi.fn(async (input: string, output: string) =>
    (input && options.inputFlagged) || (output && options.outputFlagged) ? [FLAG] : [],
  );
  const openCase = vi.fn(async (..._args: unknown[]) => undefined);
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const o = Object.create(ConversationOrchestrator.prototype) as Record<string, unknown>;
  Object.assign(o, {
    flags: {
      current: async () => ({
        ...DEFAULT_BEHAVIOR_FLAGS,
        conversationQuality: options.quality ?? 'legacy',
      }),
    },
    runner: { run },
    state: { read: vi.fn(async () => ({ slices: { identity: {} } })) },
    methodology: { render: vi.fn() },
    guardrails: { evaluate },
    retrieval: null,
    openCase,
    logger,
  });
  const ask = () =>
    (
      o as unknown as { answerFoodPhoto: (u: string, q: string, f: string[]) => Promise<string> }
    ).answerFoodPhoto.call(o, 'u1', 'posso tomar isso antes do treino?', ['suplemento']);
  const caseOf = () => {
    const [userId, kind, domain, summary, priority, subject] = openCase.mock.calls[0] ?? [];
    return { userId, kind, domain, summary, priority, subject };
  };
  return { ask, run, caseOf, logger, openCase };
}

describe('respostas retidas, separadas pela causa', () => {
  it('guardrail na pergunta: nem chama o especialista e encaminha à equipe', async () => {
    const { ask, run, caseOf, logger } = build({ inputFlagged: true });

    expect(await ask()).toBe(msg.ESCALATED_MESSAGE);
    expect(run).not.toHaveBeenCalled();
    expect(caseOf()).toMatchObject({
      kind: 'NO_APPLICABLE_POLICY',
      domain: 'NUTRITION',
      summary: guardrailSummary([FLAG.label]),
      subject: { source: 'WHATSAPP', cause: 'GUARDRAIL' },
    });
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'answer_held_by_guardrail' }),
      expect.any(String),
    );
  });

  it('guardrail na resposta: segura o texto do modelo e encaminha à equipe', async () => {
    const { ask, caseOf } = build({ outputFlagged: true });

    expect(await ask()).toBe(msg.ESCALATED_MESSAGE);
    expect(caseOf().subject).toEqual({ source: 'WHATSAPP', cause: 'GUARDRAIL' });
  });

  it('pergunta que exige profissional: o aluno recebe a resposta do especialista e abre caso', async () => {
    const { ask, caseOf, logger } = build({ needsProfessional: true });

    expect(await ask()).toBe(MODEL_REPLY);
    expect(caseOf()).toMatchObject({
      summary: NEEDS_PROFESSIONAL_SUMMARY,
      subject: { source: 'WHATSAPP', cause: 'NEEDS_PROFESSIONAL' },
    });
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'answer_needs_professional' }),
      expect.any(String),
    );
  });

  it('validação reprovada: mensagem neutra, sem encaminhamento clínico, e caso para a equipe responder', async () => {
    const { ask, caseOf, logger } = build({
      failure: new AgentTaskError('nutrition.answer_question', [], []),
    });

    const reply = await ask();

    expect(reply).toBe(msg.TECHNICAL_HOLD_MESSAGE);
    expect(reply).not.toMatch(/prefiro deixar com a equipe/i);
    expect(caseOf()).toMatchObject({
      subject: { source: 'WHATSAPP', cause: 'TECHNICAL' },
      summary: expect.stringMatching(/validação.*nutrition\.answer_question.*não é caso clínico/),
    });
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'answer_technical_failure' }),
      expect.any(String),
    );
  });

  it('fornecedor fora do ar: mesma mensagem neutra, com a causa no caso', async () => {
    const { ask, caseOf } = build({ failure: new Error('timeout') });

    expect(await ask()).toBe(msg.TECHNICAL_HOLD_MESSAGE);
    expect(caseOf().summary).toMatch(/fornecedor de IA não respondeu/);
  });

  it('com a chave em v2, a pergunta vai para a variante de tamanho proporcional', async () => {
    const legacy = build({});
    const v2 = build({ quality: 'v2' });

    await legacy.ask();
    await v2.ask();

    const taskOf = (run: typeof legacy.run) =>
      (run.mock.calls[0] as unknown as [{ id: string; instructions: string }])[0];
    expect(taskOf(v2.run).id).toBe(taskOf(legacy.run).id);
    expect(taskOf(legacy.run).instructions).toContain(COMPLETE_ANSWER_RULE);
    expect(taskOf(v2.run).instructions).toContain(PROPORTIONAL_ANSWER_RULE);
  });

  it('resposta normal não abre caso', async () => {
    const { ask, openCase } = build({});

    expect(await ask()).toBe(MODEL_REPLY);
    expect(openCase).not.toHaveBeenCalled();
  });
});

describe('guardrailSummary', () => {
  it('sem rótulo nomeado, resume sem lista', () => {
    expect(guardrailSummary([' '])).toBe(
      'Resposta retida por regra de segurança dos profissionais.',
    );
  });
});
