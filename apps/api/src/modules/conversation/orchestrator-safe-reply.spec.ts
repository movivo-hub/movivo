import { DEFAULT_BEHAVIOR_FLAGS } from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import { AgentTaskError } from '../../core/agents/agent-runner';
import { guardrailSummary, safeReplySummary } from './answer-hold';
import * as msg from './messages';
import { ConversationOrchestrator } from './orchestrator.service';
import {
  SAFE_ANSWER_CONCERN_MAX_CHARS,
  SAFE_ANSWER_MAX_CONCERNS,
  safeAnswerTask,
} from './safe-answer-task';

const FLAG = { label: 'dose de medicamento' };
const MODEL_REPLY = 'resposta da nutricionista';
const SAFE_REPLY = 'Entendi a sua dúvida. A parte do remédio a equipe olha e te responde por aqui.';
const BLOCKED = new AgentTaskError(
  'nutrition.answer_question',
  [{ path: 'reply', message: 'fala insegura' }],
  [],
);

function build(options: {
  inputFlagged?: boolean;
  outputFlagged?: boolean;
  safeFlagged?: boolean;
  failure?: unknown;
  safeFailure?: unknown;
  needsProfessional?: boolean;
}) {
  const run = vi.fn(async (task: { id: string }, input: Record<string, unknown>) => {
    if (task.id === safeAnswerTask.id) {
      if (options.safeFailure) throw options.safeFailure;
      return { output: { reply: SAFE_REPLY }, input };
    }
    if (options.failure) throw options.failure;
    return {
      output: { reply: MODEL_REPLY, needsProfessional: options.needsProfessional ?? false },
    };
  });
  const evaluate = vi.fn(async (input: string, output: string) => {
    if (input) return options.inputFlagged ? [FLAG] : [];
    if (output === SAFE_REPLY) return options.safeFlagged ? [FLAG] : [];
    return options.outputFlagged ? [FLAG] : [];
  });
  const openCase = vi.fn(async (..._args: unknown[]) => undefined);
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const o = Object.create(ConversationOrchestrator.prototype) as Record<string, unknown>;
  Object.assign(o, {
    flags: { current: async () => ({ ...DEFAULT_BEHAVIOR_FLAGS, conversationQuality: 'v2' }) },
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
  const askIn = async (mustInclude: readonly string[]) => {
    const answer = (
      o as unknown as { answer: (...args: unknown[]) => Promise<{ reply: string | null }> }
    ).answer;
    const situation = { kind: 'EMERGENCY', facts: {}, mustInclude };
    const options = { situation, fallback: msg.EMERGENCY_MESSAGE };
    const result = await answer.call(o, 'u1', 'e agora?', 'HEALTH', {}, 'EMERGENCY', options);
    return result.reply;
  };
  const caseOf = () => {
    const [, kind, , summary, , subject] = openCase.mock.calls[0] ?? [];
    return { kind, summary, subject };
  };
  const inputOf = (index: number) => run.mock.calls[index]?.[1];
  return { ask, askIn, run, caseOf, openCase, inputOf };
}

describe('v2: bloqueio vira resposta segura, não texto fixo', () => {
  it('frase sensível na pergunta não impede a resposta: vira contexto e abre caso', async () => {
    const { ask, caseOf, inputOf } = build({ inputFlagged: true });

    expect(await ask()).toBe(MODEL_REPLY);
    expect(inputOf(0)).toMatchObject({ signals: [FLAG.label] });
    expect(caseOf()).toMatchObject({
      kind: 'NO_APPLICABLE_POLICY',
      summary: guardrailSummary([FLAG.label]),
      subject: { source: 'WHATSAPP', cause: 'NEEDS_PROFESSIONAL' },
    });
  });

  it('resposta barrada pela segurança: a voz escreve a resposta segura e a equipe recebe o caso', async () => {
    const { ask, caseOf, inputOf } = build({ failure: BLOCKED });

    expect(await ask()).toBe(SAFE_REPLY);
    expect(inputOf(1)).toMatchObject({ concerns: ['fala insegura'], topic: 'NUTRITION' });
    expect(caseOf()).toMatchObject({
      summary: safeReplySummary(['fala insegura']),
      subject: { source: 'WHATSAPP', cause: 'SAFE_REPLY' },
    });
  });

  it('frase proibida na resposta: também vai a resposta segura', async () => {
    const { ask, caseOf } = build({ outputFlagged: true });

    expect(await ask()).toBe(SAFE_REPLY);
    expect(caseOf().subject).toEqual({ source: 'WHATSAPP', cause: 'SAFE_REPLY' });
  });

  it('se a resposta segura também falhar ou for barrada, aí sim a mensagem de encaminhamento', async () => {
    for (const options of [
      { failure: BLOCKED, safeFailure: new Error('timeout') },
      { failure: BLOCKED, safeFlagged: true },
    ]) {
      const { ask, caseOf } = build(options);

      expect(await ask()).toBe(msg.ESCALATED_MESSAGE);
      expect(caseOf()).toMatchObject({
        summary: guardrailSummary(['fala insegura']),
        subject: { source: 'WHATSAPP', cause: 'GUARDRAIL' },
      });
    }
  });

  it('resposta segura sem o que a situação exige não sai: vai a mensagem da situação', async () => {
    const { askIn } = build({ failure: BLOCKED });

    expect(await askIn(['equipe'])).toBe(SAFE_REPLY);
    expect(await askIn(['192'])).toBe(msg.EMERGENCY_MESSAGE);
  });

  it('motivos repetidos ou longos chegam à resposta segura sem estourar o limite', async () => {
    const long = 'x'.repeat(SAFE_ANSWER_CONCERN_MAX_CHARS + 50);
    const violations = [long, long, 'a', 'b', 'c', 'd', 'e'].map((message) => ({
      path: 'reply',
      message,
    }));
    const { ask, inputOf } = build({
      failure: new AgentTaskError('nutrition.answer_question', violations, []),
    });

    await ask();
    const concerns = (inputOf(1) as { concerns: string[] }).concerns;

    expect(concerns).toHaveLength(SAFE_ANSWER_MAX_CONCERNS);
    expect(concerns[0]).toHaveLength(SAFE_ANSWER_CONCERN_MAX_CHARS);
  });

  it('fornecedor fora do ar segue com a mensagem neutra, sem resposta segura', async () => {
    const { ask, run, caseOf } = build({ failure: new Error('timeout') });

    expect(await ask()).toBe(msg.TECHNICAL_HOLD_MESSAGE);
    expect(run).toHaveBeenCalledTimes(1);
    expect(caseOf().subject).toEqual({ source: 'WHATSAPP', cause: 'TECHNICAL' });
  });
});
