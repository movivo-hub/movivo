import { describe, expect, it } from 'vitest';

import type { RouteItem, RouteOutput } from './route-task';
import {
  classificationOf,
  primaryItem,
  routeCases,
  routeInboundTask,
  routeOutputSchema,
} from './route-task';
import { classifyCases, classifyTask, INTENT_GUIDE, REPORTS_GUIDE } from './tasks';

const item = (intent: RouteItem['intent'], extra: Partial<RouteItem> = {}): RouteItem => ({
  intent,
  text: 'trecho',
  ...extra,
});

const routed = (items: RouteItem[], primary = 0): RouteOutput => ({
  items,
  primary,
  reports: [{ kind: 'SLEEP', score: 2 }],
  reasoning: 'low',
  confidence: 'HIGH',
});

const violationsOf = async (output: RouteOutput) =>
  (
    await Promise.all(
      routeInboundTask.validators.map((validator) =>
        validator({ message: 'm', todayWeekday: 'WED' }, output, { state: {} } as never),
      ),
    )
  ).flat();

describe('conversation.route_inbound', () => {
  it('usa a mesma lista de intenções e a mesma regra de relatos do classificador, lendo a conversa em turnos', () => {
    expect(classifyTask.instructions).toContain(INTENT_GUIDE);
    expect(classifyTask.instructions).toContain(REPORTS_GUIDE);
    expect(routeInboundTask.instructions).toContain(INTENT_GUIDE);
    expect(routeInboundTask.instructions).toContain(REPORTS_GUIDE);
    expect(routeInboundTask.conversationMode).toBe('turns');
    expect(routeInboundTask.tier).toBe('FAST');
  });

  it('aceita até 3 itens com os dados de extração opcionais', () => {
    expect(
      routeOutputSchema.safeParse(routed([item('WATER_LOG', { waterMl: 500 }), item('MOTIVATION')]))
        .success,
    ).toBe(true);
    expect(
      routeOutputSchema.safeParse(
        routed([item('WATER_LOG'), item('FOOD_LOG'), item('MOTIVATION'), item('GREETING')]),
      ).success,
    ).toBe(false);
  });

  it('pede correção para intenção repetida, índice principal fora da lista e dado que falta', async () => {
    expect(await violationsOf(routed([item('WATER_LOG'), item('MOTIVATION')], 1))).toEqual([]);
    const paths = (
      await violationsOf(
        routed([item('UNAVAILABILITY'), item('SHORT_ON_TIME'), item('EXERCISE_SWAP')], 2),
      )
    ).map((violation) => violation.path);
    expect(paths).toEqual([
      'items.0.availableWeekdays',
      'items.1.minutesAvailable',
      'items.2.exerciseMention',
    ]);
    expect(
      (await violationsOf(routed([item('FOOD_LOG'), item('FOOD_LOG')], 2))).map((v) => v.path),
    ).toEqual(['primary', 'items']);
  });

  it('item vira a classificação de sempre, com os padrões e os relatos da mensagem', () => {
    const output = routed([item('EXERCISE_SWAP', { exerciseMention: 'supino', question: 'q' })]);
    expect(classificationOf(primaryItem(output), output)).toEqual({
      intent: 'EXERCISE_SWAP',
      availableWeekdays: null,
      scope: 'UNSPECIFIED',
      minutesAvailable: null,
      exerciseMention: 'supino',
      swapReason: null,
      reports: [{ kind: 'SLEEP', score: 2 }],
      confidence: 'HIGH',
    });
  });

  it('o principal é o do índice, ou o primeiro', () => {
    const output = routed([item('WATER_LOG'), item('MOTIVATION')], 1);
    expect(primaryItem(output).intent).toBe('MOTIVATION');
    expect(primaryItem({ ...output, primary: 2 }).intent).toBe('WATER_LOG');
  });

  it('os casos do classificador valem para o primeiro item, e os relatos para a mensagem', () => {
    const derived = routeCases.filter(
      (c) => c.id.startsWith('rota-') && c.taskId === routeInboundTask.id,
    );
    expect(derived).toHaveLength(routeCases.length);
    expect(routeCases.length).toBeGreaterThan(classifyCases.length);
    expect(new Set(routeCases.map((c) => c.id)).size).toBe(routeCases.length);
    const report = routeCases.find((c) => c.id === 'rota-relato-junto-de-pedido');
    expect(report?.assertions.map((a) => (a.kind === 'path' ? a.path : a.kind))).toEqual([
      'items.0.intent',
      'reports.*.kind',
    ]);
  });
});
