import { describe, expect, it } from 'vitest';

import {
  ASK_START_DAY_MESSAGE,
  chatReplySource,
  ESCALATED_MESSAGE,
  FALLBACK_MESSAGE,
  FORBIDDEN_TOPIC_MESSAGE,
  linkMessage,
  oldPrintMessage,
  slotPreferenceMessage,
  startDateMessage,
  swapScopeQuestion,
  swapTodayMessage,
  TECHNICAL_HOLD_MESSAGE,
  workoutAbandonedMessage,
  workoutClosedMessage,
  workoutLoggedMessage,
  workoutOpenMessage,
} from './messages';
import type { LoggedWorkout } from '../training/workout-log';

describe('mensagens de início e período', () => {
  it('confirma o dia de início sem mexer no calendário', () => {
    expect(startDateMessage('segunda')).toBe(
      'Combinado, a gente começa segunda. Até lá não vou te cobrar treino, e o seu calendário continua como está. Se quiser mudar algum treino de dia, é só me dizer.',
    );
    expect(ASK_START_DAY_MESSAGE).toMatch(/em que dia você vai começar/);
  });

  it('registra o período preferido sem refazer o protocolo', () => {
    expect(slotPreferenceMessage('à noite')).toMatch(/^Anotado: você prefere treinar à noite\./);
  });
});

describe('pedido de link', () => {
  const day = 'https://movivo.test/hoje/a';

  it('traz o link do dia e, quando houver, o do formulário em aberto', () => {
    expect(linkMessage({ day, reassessment: null, checkIn: null })).toBe(
      `Aqui está o seu link: ${day}`,
    );
    const all = linkMessage({
      day,
      reassessment: 'https://movivo.test/reavaliacao/b',
      checkIn: 'https://movivo.test/check-in/c',
    }).split('\n---\n');
    expect(all).toHaveLength(3);
    expect(all[1]).toMatch(/^A reavaliação do fim do ciclo .*\/reavaliacao\/b$/);
    expect(all[2]).toMatch(/^O check-in da semana .*\/check-in\/c$/);
  });
});

describe('origem da resposta do chat', () => {
  it.each([
    [ESCALATED_MESSAGE, 'FIXED_ESCALATED'],
    [TECHNICAL_HOLD_MESSAGE, 'FIXED_TECHNICAL'],
    [FALLBACK_MESSAGE, 'FIXED_FALLBACK'],
    [FORBIDDEN_TOPIC_MESSAGE, 'FIXED_FORBIDDEN_TOPIC'],
    [`Anotei a água.\n---\n${ESCALATED_MESSAGE}`, 'FIXED_ESCALATED'],
    ['Pode treinar hoje, sim.', 'CHAT_REPLY'],
  ])('%s vira %s', (reply, source) => {
    expect(chatReplySource(reply)).toBe(source);
  });
});

describe('alcance da troca de exercício', () => {
  it('fala do próximo treino, que nem sempre é hoje', () => {
    const texts = [
      swapScopeQuestion('Supino Reto', 'Supino com Halteres'),
      swapTodayMessage('Supino Reto', 'Supino com Halteres', 'Poupa o ombro.'),
    ];
    for (const text of texts) {
      expect(text).toContain('próximo treino');
      expect(text).not.toContain('hoje');
    }
  });
});

describe('treino contado que virou registro', () => {
  const TODAY = '2026-12-23';
  const logged = (extra: Partial<LoggedWorkout> = {}): LoggedWorkout => ({
    title: 'Força A',
    performedOn: TODAY,
    partial: false,
    minutes: 50,
    rpe: 8,
    metrics: null,
    known: false,
    moved: null,
    stillPlanned: null,
    ...extra,
  });

  it.each<[string, Partial<LoggedWorkout>, string]>([
    ['completo', {}, 'Registrei o seu treino de hoje (Força A): 50 minutos, esforço 8 de 10.'],
    [
      'em parte, sem números',
      { partial: true, minutes: null, rpe: null, performedOn: '2026-12-22' },
      'Registrei o seu treino de ontem (Força A) como feito em parte. Quanto tempo durou e, de 0 a 10, quanto foi puxado?',
    ],
    [
      'por conta própria, sem a duração',
      { title: null, minutes: null, performedOn: '2026-12-20' },
      'Registrei o seu treino por conta própria do dia 20/12: esforço 8 de 10. Quanto tempo durou?',
    ],
    [
      'de corrida, com distância e ritmo',
      {
        title: 'Corrida leve',
        minutes: 28,
        rpe: null,
        metrics: { distanceMeters: 5_020, movingSeconds: 1_694, avgPaceSecondsPerKm: 337 },
      },
      'Registrei o seu treino de hoje (Corrida leve): 5,02 km, 28 minutos, ritmo de 5:37 por km. De 0 a 10, quanto foi puxado?',
    ],
    [
      'que já estava registrado, sem o esforço',
      { known: true, rpe: null },
      'O seu treino de hoje (Força A) está registrado: 50 minutos. De 0 a 10, quanto foi puxado?',
    ],
    [
      'que trocou de dia com o de hoje',
      { moved: { title: 'Força B', to: '2026-12-26' } },
      'Registrei o seu treino de hoje (Força A): 50 minutos, esforço 8 de 10. Força B passou para sábado.',
    ],
    [
      'por conta própria com o do plano ainda marcado',
      { title: null, stillPlanned: 'Força A' },
      'Registrei o seu treino por conta própria de hoje: 50 minutos, esforço 8 de 10. Força A, marcado para hoje, continua na sua agenda.',
    ],
  ])('%s', (_case, extra, message) => {
    expect(workoutLoggedMessage(logged(extra), TODAY)).toBe(message);
  });
});

describe('treino que ficou aberto no link', () => {
  const open = { id: 'e1', title: 'Corrida leve', performedOn: '2026-12-22' };

  it('diz de que dia é, porque pode ser o de ontem', () => {
    expect(workoutOpenMessage(open, '2026-12-23')).toContain('Seu treino de ontem (Corrida leve)');
    expect(workoutClosedMessage(open, '2026-12-22', 28)).toContain(
      'seu treino de hoje (Corrida leve) com 28 minutos',
    );
    expect(workoutAbandonedMessage({ ...open, title: null }, '2026-12-23')).toContain(
      'marquei o treino de ontem como não feito',
    );
  });

  it('print de treino antigo não entra na semana', () => {
    expect(oldPrintMessage('2026-11-12')).toContain('do dia 12/11');
  });
});
