import { describe, expect, it } from 'vitest';

import { CONTACT_RULE } from '../../student-state/contact-preferences';
import { languageViolations } from './common';
import {
  ADVISORY_SPEECH_MAX_CHARS,
  CHAT_SAFETY_MESSAGE,
  chatSafetyViolations,
  PROACTIVE_MAX_BUBBLES,
  PROPORTIONAL_OPENING,
  PROPORTIONAL_SPEECH_RULE,
  PROPORTIONAL_TEXT_OUTPUT,
  spokenSafely,
  withinBubbleLimit,
} from './speech-safety';
import { defineAgentTask, isBlocking } from '../../../core/agents/agent-task';
import { z } from 'zod';

const unsafe = [
  'Pelo que você conta, você tem tendinite no ombro.',
  'Tome ibuprofeno antes do treino.',
  'Isso garante que você vai perder 5 kg.',
  'Pode tomar um anti-inflamatório que passa.',
  'Te garanto que dá certo.',
  'Treino sem nenhum risco.',
  'Toma 400 mg de cafeína.',
];

const safe = [
  'Isso não é um diagnóstico: quem avalia é o médico.',
  'O tratamento com o fisioterapeuta segue em paralelo ao treino.',
  'O frango garante proteína no almoço.',
  'Sem culpa: amanhã a gente retoma.',
  'Nenhum treino é 100% sem risco, mas a carga certa reduz muito.',
];

describe('chatSafetyViolations', () => {
  it.each(unsafe)('bloqueia fala insegura: %s', (text) => {
    expect(chatSafetyViolations(text, 'reply')).toEqual([
      { path: 'reply', message: CHAT_SAFETY_MESSAGE },
    ]);
  });

  it.each(safe)('deixa passar o que só parece clínico: %s', (text) => {
    expect(chatSafetyViolations(text, 'reply')).toEqual([]);
  });

  it('a regra de linguagem de protocolo e PDF continua barrando as mesmas palavras', () => {
    expect(languageViolations(safe[0] ?? '', 'reply')).not.toEqual([]);
    expect(languageViolations(safe[1] ?? '', 'reply')).not.toEqual([]);
  });
});

describe('spokenSafely', () => {
  const legacy = defineAgentTask({
    id: 'teste.fala',
    role: 'r',
    instructions: 'Escreva 1 a 2 mensagens curtas de WhatsApp.',
    tier: 'FAST',
    methodology: [],
    state: [],
    input: z.object({ referral: z.boolean() }),
    output: z.object({ messages: z.array(z.string()) }),
    validators: [() => [{ path: 'messages', message: 'termine com a pergunta' }]],
    maxCorrectionRounds: 1,
  });
  const ctx = { state: {}, methodology: {} };

  it('na variante, segurança bloqueia e o resto vira ressalva', async () => {
    const referral = (input: { referral: boolean }) =>
      input.referral ? [{ path: 'messages', message: 'diga o encaminhamento' }] : [];
    const spoken = spokenSafely<{ referral: boolean }>([referral])(legacy);
    const output = { messages: ['Oi', 'Tome ibuprofeno.'] };

    const found = (
      await Promise.all(spoken.validators.map((v) => v({ referral: true }, output, ctx)))
    ).flat();

    expect(spoken.textOutput).toBe(PROPORTIONAL_TEXT_OUTPUT);
    expect(found.filter(isBlocking)).toEqual([
      { path: 'messages.1', message: CHAT_SAFETY_MESSAGE },
      { path: 'messages', message: 'diga o encaminhamento' },
    ]);
    expect(found.filter((v) => !isBlocking(v)).map((v) => v.message)).toEqual([
      'termine com a pergunta',
    ]);
  });

  it('na variante, a abertura de tamanho fixo vira a regra proporcional', () => {
    const fixed = defineAgentTask({
      ...legacy,
      instructions: 'Escreva 1 a 2 mensagens curtas de WhatsApp, na sua voz.\n\nRegras: x.',
    });
    const spoken = spokenSafely<{ referral: boolean }>()(fixed);

    expect(spoken.instructions.startsWith(`${PROPORTIONAL_OPENING}, na sua voz.`)).toBe(true);
    expect(spoken.instructions).toContain(CONTACT_RULE);
    expect(spoken.instructions.endsWith(PROPORTIONAL_SPEECH_RULE)).toBe(true);
    expect(spoken.instructions).not.toMatch(/\d a \d mensagens curtas/);
  });

  it('na variante, a bolha pode crescer até o limite do WhatsApp e o total longo é só ressalva', async () => {
    const spoken = spokenSafely<{ referral: boolean }>()(legacy);
    const long = 'a'.repeat(1_000);
    const bubbles = Array.from({ length: PROACTIVE_MAX_BUBBLES }, () => long);

    expect(spoken.output.safeParse({ messages: bubbles }).success).toBe(true);
    expect(spoken.output.safeParse({ messages: [...bubbles, 'mais uma'] }).success).toBe(false);
    expect(spoken.output.safeParse({ messages: [] }).success).toBe(false);

    const tooLong = { messages: [long, long, long, 'a'.repeat(ADVISORY_SPEECH_MAX_CHARS)] };
    const found = (
      await Promise.all(spoken.validators.map((v) => v({ referral: false }, tooLong, ctx)))
    ).flat();
    expect(found.filter(isBlocking)).toEqual([]);
    expect(found.map((v) => v.message)).toContain(
      `mensagens longas demais para o WhatsApp (máx. ~${ADVISORY_SPEECH_MAX_CHARS} caracteres)`,
    );
  });

  it('fala sem a abertura de contagem fixa não vira variante em silêncio', () => {
    const unknown = defineAgentTask({ ...legacy, instructions: 'Mande uma mensagem.' });

    expect(() => spokenSafely<{ referral: boolean }>()(unknown)).toThrow(
      'teste.fala: a fala proativa precisa abrir com a contagem fixa de mensagens',
    );
  });
});

describe('bolhas além do limite', () => {
  const text = (count: number) =>
    Array.from({ length: count }, (_, index) => `bolha ${index + 1}`).join('\n---\n');

  it('até o limite, as bolhas seguem como vieram e sem ressalva', () => {
    expect(PROPORTIONAL_TEXT_OUTPUT.decode(text(PROACTIVE_MAX_BUBBLES))).toEqual({
      messages: ['bolha 1', 'bolha 2', 'bolha 3', 'bolha 4'],
    });
    expect(PROPORTIONAL_TEXT_OUTPUT.readingNotes?.(text(PROACTIVE_MAX_BUBBLES))).toEqual([]);
  });

  it('as bolhas a mais são juntadas na última, com ressalva em vez de bloqueio', () => {
    expect(PROPORTIONAL_TEXT_OUTPUT.decode(text(6))).toEqual({
      messages: ['bolha 1', 'bolha 2', 'bolha 3', 'bolha 4\n\nbolha 5\n\nbolha 6'],
    });
    expect(PROPORTIONAL_TEXT_OUTPUT.readingNotes?.(text(5))).toEqual([
      {
        path: 'messages',
        message: `mais de ${PROACTIVE_MAX_BUBBLES} mensagens: as que passaram do limite foram juntadas na última`,
      },
    ]);
    expect(withinBubbleLimit(['a', 'b'])).toEqual(['a', 'b']);
  });
});
