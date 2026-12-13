import { describe, expect, it } from 'vitest';

import {
  hasOpenQuestion,
  isProactive,
  pace,
  PROACTIVE_WINDOW_MS,
  withoutQuestions,
} from './proactive-pacing';

const NOW = new Date('2026-12-13T22:15:00Z');
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);

describe('ritmo das mensagens por iniciativa dos agentes', () => {
  it('só os acompanhamentos por iniciativa própria entram na conta', () => {
    expect(isProactive('training_u1_2026-12-13')).toBe(true);
    expect(isProactive('meal-reminder_2026-12-13_LUNCH')).toBe(true);
    expect(isProactive('pain_exec-1')).toBe(false);
    expect(isProactive('workout_exec-1')).toBe(false);
  });

  it('pergunta nossa sem resposta do aluno fica em aberto por algumas horas', () => {
    const asked = {
      direction: 'OUTBOUND' as const,
      text: 'Qual horário fica melhor?',
      at: minutesAgo(15),
    };
    const answered = { direction: 'INBOUND' as const, text: 'De noite', at: minutesAgo(14) };
    const statement = { direction: 'OUTBOUND' as const, text: 'Combinado.', at: minutesAgo(13) };
    expect(hasOpenQuestion([asked], NOW)).toBe(true);
    expect(hasOpenQuestion([statement, answered, asked], NOW)).toBe(false);
    expect(hasOpenQuestion([asked, answered, statement], NOW)).toBe(false);
    expect(hasOpenQuestion([{ ...asked, at: minutesAgo(7 * 60) }], NOW)).toBe(false);
    expect(hasOpenQuestion([], NOW)).toBe(false);
  });

  it('tira as perguntas e mantém o resto da mensagem', () => {
    expect(
      withoutQuestions([
        'Rodrigo, você entrou ontem e já está se organizando.',
        'Você conseguiu começar os treinos? Se não, o que mais atrapalhou além do tempo?',
        'Faltou registro. O que dificultou registrar? Amanhã tem cardápio novo.',
        'Bom dia!\n- 2 pães\n\n- 1 banana\n\nQuer trocar?',
      ]),
    ).toEqual([
      'Rodrigo, você entrou ontem e já está se organizando.',
      'Faltou registro. Amanhã tem cardápio novo.',
      'Bom dia!\n- 2 pães\n\n- 1 banana',
    ]);
  });

  it('com 3 mensagens nas últimas 3 horas, a próxima espera a janela abrir', () => {
    const sends = [minutesAgo(170), minutesAgo(60), minutesAgo(10)].map((d) => d.getTime());
    expect(pace(['oi'], { recentSends: sends, openQuestion: false }, NOW)).toEqual({
      verdict: 'DEFER',
      delayMs: 11 * 60_000,
    });
    const old = [minutesAgo(200).getTime(), ...sends.slice(1)];
    expect(pace(['oi'], { recentSends: old, openQuestion: false }, NOW)).toEqual({
      verdict: 'SEND',
      messages: ['oi'],
    });
    expect(PROACTIVE_WINDOW_MS).toBe(3 * 3_600_000);
  });

  it('com pergunta em aberto, só vai o que não for pergunta; se nada sobrar, não manda', () => {
    expect(
      pace(['Boa semana!', 'Como foi?'], { recentSends: [], openQuestion: true }, NOW),
    ).toEqual({ verdict: 'SEND', messages: ['Boa semana!'] });
    expect(pace(['Como foi?'], { recentSends: [], openQuestion: true }, NOW)).toEqual({
      verdict: 'DROP',
    });
  });
});
