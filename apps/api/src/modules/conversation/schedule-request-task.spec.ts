import { describe, expect, it } from 'vitest';

import type { DeclaredGoalKind } from '@movivo/shared';

import type { ValidationContext } from '../../core/agents/agent-task';
import {
  scheduleRequestCases,
  scheduleRequestValidators,
  type ScheduleRequestInput,
  type ScheduleRequestOutput,
} from './schedule-request-task';

type Routine = NonNullable<ScheduleRequestOutput['routine']>;

const ctx: ValidationContext = { state: {}, methodology: {} };
const input = scheduleRequestCases[0]?.input as ScheduleRequestInput;

const output = (over: Partial<ScheduleRequestOutput> = {}): ScheduleRequestOutput => ({
  decision: 'ADD_THIS_WEEK',
  move: null,
  add: { planSessionKey: 'B', date: '2026-11-07' },
  routine: null,
  reply: 'Incluí o treino de Superiores no sábado. Ele já aparece no link do dia.',
  rationale: 'Superior não pesa nas pernas.',
  ...over,
});

const violations = async (o: ScheduleRequestOutput, request: ScheduleRequestInput = input) =>
  (await Promise.all(scheduleRequestValidators.map((v) => v(request, o, ctx)))).flat();

describe('scheduleRequestValidators', () => {
  const moving = scheduleRequestCases.find((c) => c.id === 'descanso-amanha-em-vez-de-sexta')
    ?.input as ScheduleRequestInput;
  const moveViolations = async (o: ScheduleRequestOutput, i: ScheduleRequestInput = moving) =>
    (await Promise.all(scheduleRequestValidators.map((v) => v(i, o, ctx)))).flat();

  it('MOVE_THIS_WEEK: aceita levar um treino previsto para um dia livre da semana', async () => {
    const found = await moveViolations(
      output({
        decision: 'MOVE_THIS_WEEK',
        add: null,
        move: { planSessionKey: 'C', fromDate: '2026-11-04', toDate: '2026-11-06' },
        reply: 'Fechado: o Posterior e glúteo foi para sexta e amanhã fica de descanso.',
      }),
    );
    expect(found).toEqual([]);
  });

  it('MOVE_THIS_WEEK: recusa treino já feito, dia fora da semana e o mesmo dia', async () => {
    const done = await moveViolations(
      output({
        decision: 'MOVE_THIS_WEEK',
        add: null,
        move: { planSessionKey: 'B', fromDate: '2026-11-03', toDate: '2026-11-06' },
      }),
    );
    expect(done.map((v) => v.path)).toContain('move');
    const outside = await moveViolations(
      output({
        decision: 'MOVE_THIS_WEEK',
        add: null,
        move: { planSessionKey: 'C', fromDate: '2026-11-04', toDate: '2026-11-10' },
      }),
    );
    expect(outside.map((v) => v.path)).toContain('move.toDate');
    const same = await moveViolations(
      output({
        decision: 'MOVE_THIS_WEEK',
        add: null,
        move: { planSessionKey: 'C', fromDate: '2026-11-04', toDate: '2026-11-04' },
      }),
    );
    expect(same.map((v) => v.path)).toContain('move.toDate');
  });

  it('não deixa perguntar pela terceira vez seguida', async () => {
    const clarify = output({
      decision: 'CLARIFY',
      add: null,
      reply: 'Qual treino você quer levar para hoje?',
    });
    expect(await moveViolations(clarify, { ...moving, clarificationsAsked: 1 })).toEqual([]);
    const third = await moveViolations(clarify, { ...moving, clarificationsAsked: 2 });
    expect(third.map((v) => v.path)).toContain('decision');
  });

  it('aceita um treino do plano num dia livre', async () => {
    expect(await violations(output())).toEqual([]);
  });

  it('recusa sessão que não existe no plano e dia que já tem treino', async () => {
    const found = await violations(output({ add: { planSessionKey: 'Z', date: '2026-11-05' } }));
    expect(found.map((v) => v.path)).toEqual(['add.planSessionKey', 'add.date']);
  });

  it('mudança de rotina precisa dizer o que muda e não repete modalidade que já existe', async () => {
    const found = await violations(
      output({
        decision: 'CHANGE_ROUTINE',
        add: null,
        routine: {
          weekdays: [],
          sessionMinutes: null,
          daysPerWeek: null,
          slot: null,
          addModality: { modality: 'STRENGTH', level: 'INTERMEDIATE' },
          removeModalities: [],
          venues: [],
          goal: null,
          training: null,
          instruction: 'Incluir mais musculação na semana.',
        },
        reply: 'Fechado, estou refazendo seu protocolo.',
      }),
    );
    expect(found.map((v) => v.path)).toContain('routine.addModality');
  });

  it('pedido sobre o treino em si já é uma mudança, mesmo sem mexer na agenda', async () => {
    const change = (training: string | null) =>
      output({
        decision: 'CHANGE_ROUTINE',
        add: null,
        routine: {
          weekdays: [],
          sessionMinutes: null,
          daysPerWeek: null,
          slot: null,
          addModality: null,
          removeModalities: [],
          venues: [],
          goal: null,
          training,
          instruction: 'Periodizar em blocos de 3 semanas.',
        },
        reply: 'Fechado, seu protocolo está sendo refeito em blocos.',
      });
    expect(await violations(change('blocos de 3 semanas, um por ênfase'))).toEqual([]);
    expect((await violations(change(null))).map((v) => v.path)).toEqual(['routine']);
  });

  it('objetivo novo já é uma mudança; o mesmo objetivo não é', async () => {
    const change = (goal: DeclaredGoalKind, over: Partial<Routine> = {}) =>
      violations(
        output({
          decision: 'CHANGE_ROUTINE',
          add: null,
          routine: {
            weekdays: [],
            sessionMinutes: null,
            daysPerWeek: null,
            slot: null,
            addModality: null,
            removeModalities: [],
            venues: [],
            goal,
            training: null,
            instruction: 'Refazer para o objetivo novo.',
            ...over,
          },
          reply: 'Fechado: o treino e a alimentação estão sendo refeitos para o objetivo novo.',
        }),
      );
    expect(input.currentGoal).toBe('HYPERTROPHY');
    expect(await change('FAT_LOSS')).toEqual([]);
    expect((await change('HYPERTROPHY')).map((v) => v.path)).toEqual(['routine.goal']);

    const running = { modality: 'RUNNING' as const, level: 'BEGINNER' as const };
    expect((await change('RUNNING_PERFORMANCE')).map((v) => v.path)).toEqual([
      'routine.addModality',
    ]);
    expect(await change('RUNNING_PERFORMANCE', { addModality: running })).toEqual([]);
    expect(
      (
        await change('RUNNING_PERFORMANCE', {
          addModality: running,
          removeModalities: ['RUNNING'],
        })
      ).map((v) => v.path),
    ).toContain('routine.addModality');
  });

  it('lugar novo já é uma mudança; só vale onde a modalidade cabe e se ele ainda não treina ali', async () => {
    const strength = {
      ...input,
      modalities: [{ modality: 'STRENGTH', level: 'INTERMEDIATE', venue: 'FULL_GYM' as const }],
    };
    const paths = async (venues: Routine['venues'], over: Partial<Routine> = {}) => {
      const decided = output({
        decision: 'CHANGE_ROUTINE',
        add: null,
        routine: {
          weekdays: [],
          sessionMinutes: null,
          daysPerWeek: null,
          slot: null,
          addModality: null,
          removeModalities: [],
          goal: null,
          training: null,
          instruction: 'Treinar em casa com dois halteres de 10 kg.',
          ...over,
          venues,
        },
        reply: 'Fechado: seu treino está sendo refeito para fazer em casa.',
      });
      return (await violations(decided, strength)).map((v) => v.path);
    };
    expect(await paths([{ modality: 'STRENGTH', venue: 'HOME' }])).toEqual([]);
    expect(await paths([{ modality: 'STRENGTH', venue: 'FULL_GYM' }])).toEqual(['routine.venues']);
    expect(await paths([{ modality: 'STRENGTH', venue: 'TRACK' }])).toEqual(['routine.venues']);
    expect(await paths([{ modality: 'RUNNING', venue: 'TRACK' }])).toEqual(['routine.venues']);
    expect(
      await paths([{ modality: 'RUNNING', venue: 'TRACK' }], {
        addModality: { modality: 'RUNNING', level: 'BEGINNER' },
      }),
    ).toEqual([]);
  });

  it('troca de modalidade: sai a que existe, entra a nova; nunca fica sem nenhuma', async () => {
    const current = input.modalities.map((m) => m.modality);
    const routine = (patch: object) => ({
      weekdays: [],
      sessionMinutes: null,
      daysPerWeek: null,
      slot: null,
      addModality: null,
      removeModalities: [],
      venues: [],
      goal: null,
      training: null,
      instruction: 'Trocar a modalidade do plano.',
      ...patch,
    });
    const swap = await violations(
      output({
        decision: 'CHANGE_ROUTINE',
        add: null,
        routine: routine({
          addModality: current.includes('RUNNING')
            ? null
            : { modality: 'RUNNING', level: 'BEGINNER' },
          removeModalities: [current[0]],
        }),
        reply: 'Fechado, estou refazendo seu protocolo.',
      }),
    );
    expect(swap.map((v) => v.path)).not.toContain('routine.removeModalities');

    const empty = await violations(
      output({
        decision: 'CHANGE_ROUTINE',
        add: null,
        routine: routine({ removeModalities: current }),
        reply: 'Fechado, estou refazendo seu protocolo.',
      }),
    );
    expect(empty.map((v) => v.path)).toContain('routine.removeModalities');
  });

  it('não promete levar o pedido ao profissional (achado do beta)', async () => {
    const found = await violations(
      output({
        decision: 'FREE_ACTIVITY',
        add: null,
        reply: 'Vou levar esse pedido pro profissional CREF avaliar e encaixar no protocolo.',
      }),
    );
    expect(found.map((v) => v.path)).toContain('reply');
  });

  it('pergunta de esclarecimento termina em pergunta', async () => {
    const found = await violations(
      output({ decision: 'CLARIFY', add: null, reply: 'Me diz o dia que você quer.' }),
    );
    expect(found.map((v) => v.path)).toContain('reply');
  });
});
