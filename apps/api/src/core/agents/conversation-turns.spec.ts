import { describe, expect, it } from 'vitest';

import type { GatewayMessage, MessagePart } from '../ai/ai.types';
import { studentNow } from '../time/student-clock';
import {
  historyMessages,
  joinTurns,
  splitWindow,
  turnsMessages,
  turnsSlices,
} from './conversation-turns';
import { DAY_TITLE, SHEET_TITLE } from './student-sheet';

const upper = (text: string) => text.toUpperCase();
const textOf = (part: MessagePart | undefined) => (part?.type === 'text' ? part.text : '');
const partsOf = (message: GatewayMessage | undefined) => message?.content as MessagePart[];

describe('historyMessages', () => {
  it('aluno vira user e MOVIVO vira assistant, com o filtro em cada fala', () => {
    expect(
      historyMessages(
        [
          { from: 'student', text: 'oi' },
          { from: 'coach', text: 'tudo' },
        ],
        upper,
      ),
    ).toEqual([
      { role: 'user', content: 'OI' },
      { role: 'assistant', content: 'TUDO' },
    ]);
  });

  it('a fala do aluno leva a data e a hora locais na frente; a da MOVIVO não', () => {
    expect(
      historyMessages(
        [
          { from: 'student', at: '2026-12-16 07:12', text: 'treinei' },
          { from: 'coach', at: '2026-12-16 07:14', text: 'boa' },
        ],
        upper,
      ),
    ).toEqual([
      { role: 'user', content: '[2026-12-16 07:12] TREINEI' },
      { role: 'assistant', content: 'BOA' },
    ]);
  });
});

describe('joinTurns', () => {
  it('falas seguidas do mesmo lado viram partes da mesma mensagem', () => {
    const image = { type: 'image' as const, mediaType: 'image/png' as const, base64: 'x' };
    expect(
      joinTurns([
        { role: 'user', content: 'a' },
        { role: 'user', content: [{ type: 'text', text: 'b' }, image] },
        { role: 'assistant', content: 'c' },
      ]),
    ).toEqual([
      {
        role: 'user',
        content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }, image],
      },
      { role: 'assistant', content: 'c' },
    ]);
  });
});

describe('janela da conversa', () => {
  it('pede a janela no lugar da conversa', () => {
    expect(turnsSlices(['goals', 'conversation'])).toEqual(['goals', 'conversationWindow']);
  });

  it('separa os turnos e deixa o resumo em "conversation"', () => {
    const turns = [{ from: 'student' as const, text: 'oi' }];
    expect(
      splitWindow({ goals: {}, conversationWindow: { turns, summary: 'antes', replyingTo: 'x' } }),
    ).toEqual({
      turns,
      slices: { goals: {}, conversation: { summary: 'antes', replyingTo: 'x' } },
    });
    expect(splitWindow({ goals: {}, conversationWindow: {} })).toEqual({
      turns: [],
      slices: { goals: {}, conversation: {} },
    });
    expect(splitWindow({ goals: {} })).toEqual({ turns: [], slices: { goals: {} } });
  });
});

describe('turnsMessages', () => {
  const identity = { fullName: 'Ana Paula Leite' };
  const state = (turns: { from: 'student' | 'coach'; text: string }[]) => ({
    slices: {
      goals: { motivation: 'Correr a meia com a Ana Paula Leite de 2025 como referência.' },
      conversationWindow: { turns, summary: 'Combinamos treinar cedo.' },
    },
    version: 1,
    identity,
    now: studentNow(new Date('2026-12-18T12:30:00.000Z'), 'America/Sao_Paulo'),
  });

  it('a ficha abre a conversa com a marca de cache, e o dia e a entrada vão com a última fala', () => {
    const messages = turnsMessages(
      state([
        { from: 'coach', text: 'Bom dia, Ana Paula Leite!' },
        { from: 'student', text: 'posso correr hoje?' },
      ]),
      { message: 'posso correr hoje?' },
    );

    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    const [sheet] = partsOf(messages[0]);
    expect(sheet).toMatchObject({ type: 'text', cache: true });
    expect(textOf(sheet)).toMatch(new RegExp(`^<dados>\\n${SHEET_TITLE}`));
    expect(textOf(sheet)).toContain('Combinamos treinar cedo.');
    expect(textOf(sheet)).not.toContain('Paula Leite');
    expect(messages[1]).toEqual({ role: 'assistant', content: 'Bom dia, Ana!' });
    const [student, final] = partsOf(messages[2]);
    expect(textOf(student)).toBe('posso correr hoje?');
    expect(textOf(final)).toMatch(new RegExp(`^<dados>\\n${DAY_TITLE}`));
    expect(textOf(final)).toContain('hora: 09:30');
    expect(textOf(final)).toContain('# Entrada\n{"message":"posso correr hoje?"}\n</dados>');
  });

  it('sem histórico, a ficha e o dia ficam na mesma mensagem, com o anexo no fim', () => {
    const image = { type: 'image' as const, mediaType: 'image/png' as const, base64: 'x' };
    const messages = turnsMessages(state([]), { message: 'olha' }, [image]);

    expect(messages).toHaveLength(1);
    expect(partsOf(messages[0]).map((part) => part.type)).toEqual(['text', 'text', 'image']);
  });

  it('sem identidade e sem agora, monta do mesmo jeito', () => {
    const messages = turnsMessages({ slices: { goals: {} }, version: 1 }, { message: 'oi' });

    expect(textOf(partsOf(messages[0])[1])).not.toContain('## Agora');
  });

  it('a mesma entrada em horários diferentes tem o mesmo prefixo até o bloco do dia', () => {
    const turns = [
      { from: 'student' as const, text: 'oi' },
      { from: 'coach' as const, text: 'oi, Ana' },
      { from: 'student' as const, text: 'e hoje?' },
    ];
    const early = turnsMessages(state(turns), { message: 'e hoje?' });
    const late = turnsMessages(
      {
        ...state(turns),
        now: studentNow(new Date('2026-12-18T22:10:00.000Z'), 'America/Sao_Paulo'),
      },
      { message: 'e hoje?' },
    );

    expect(late.slice(0, -1)).toEqual(early.slice(0, -1));
    expect(partsOf(late.at(-1)).slice(0, -1)).toEqual(partsOf(early.at(-1)).slice(0, -1));
    expect(late.at(-1)).not.toEqual(early.at(-1));
  });
});
