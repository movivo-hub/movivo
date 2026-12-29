import { describe, expect, it } from 'vitest';

import {
  hasOpenQuestion,
  isProactive,
  pace,
  PROACTIVE_WINDOW_MS,
  withoutQuestions,
  withoutRepeats,
} from './proactive-pacing';

const NOW = new Date('2026-12-13T22:15:00Z');
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);

describe('ritmo das mensagens por iniciativa dos agentes', () => {
  it('só os acompanhamentos por iniciativa própria entram na conta', () => {
    expect(isProactive('training_u1_2026-12-13')).toBe(true);
    expect(isProactive('silence_1_2026-12-13')).toBe(true);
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
    expect(pace(['oi'], { recentSends: sends, openQuestion: false, alreadySaid: [] }, NOW)).toEqual(
      {
        verdict: 'DEFER',
        delayMs: 11 * 60_000,
      },
    );
    const old = [minutesAgo(200).getTime(), ...sends.slice(1)];
    expect(pace(['oi'], { recentSends: old, openQuestion: false, alreadySaid: [] }, NOW)).toEqual({
      verdict: 'SEND',
      messages: ['oi'],
    });
    expect(PROACTIVE_WINDOW_MS).toBe(3 * 3_600_000);
  });

  it('com pergunta em aberto, só vai o que não for pergunta; se nada sobrar, não manda', () => {
    expect(
      pace(
        ['Boa semana!', 'Como foi?'],
        { recentSends: [], openQuestion: true, alreadySaid: [] },
        NOW,
      ),
    ).toEqual({ verdict: 'SEND', messages: ['Boa semana!'] });
    expect(
      pace(['Como foi?'], { recentSends: [], openQuestion: true, alreadySaid: [] }, NOW),
    ).toEqual({
      verdict: 'DROP',
    });
  });

  it('frase que outra mensagem do dia já trouxe não vai de novo; o resto da mensagem vai', () => {
    const said = [
      'Ana, você registrou a alimentação quase todos os dias e comeu mais proteína. Isso conta.\n---\nAmanhã tem força.',
    ];
    expect(
      withoutRepeats(
        [
          'Ana, você registrou a alimentação quase todos os dias e comeu mais proteína.',
          'A energia ficou um pouco acima da meta. Amanhã tem força.',
        ],
        said,
      ),
    ).toEqual(['A energia ficou um pouco acima da meta. Amanhã tem força.']);
    expect(withoutRepeats(['Oi, Ana!'], [])).toEqual(['Oi, Ana!']);
  });

  it('frase parecida com outro número é informação nova', () => {
    const said = ['A proteína ficou em 90 g na média dos dias completos.'];
    const next = ['A proteína ficou em 110 g na média dos dias completos.'];
    expect(withoutRepeats(next, said)).toEqual(next);
  });

  it('se a mensagem só repete o que já foi dito, não manda', () => {
    const text = 'Você fez as quatro sessões previstas e segurou a carga do agachamento.';
    expect(
      pace([text], { recentSends: [], openQuestion: false, alreadySaid: [text] }, NOW),
    ).toEqual({ verdict: 'DROP' });
  });
});
