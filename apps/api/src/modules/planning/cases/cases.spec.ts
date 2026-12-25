import { DEFAULT_BEHAVIOR_FLAGS } from '@movivo/shared';
import { describe, expect, it } from 'vitest';

import { AgentTaskRegistry } from '../../../core/agents/agent-task-registry';
import type { StrengthInput } from '../tasks/strength';
import { coordinatorTask } from '../tasks/coordinator';
import { hybridTask } from '../tasks/hybrid';
import { hyroxTask } from '../tasks/hyrox';
import { nutritionTask } from '../tasks/nutrition';
import { explanationMessageTask } from '../tasks/explanation';
import { registerPlanningTasks } from '../tasks/registry';
import { runningTask } from '../tasks/running';
import { strategyTask } from '../tasks/strategy';
import { strengthTask } from '../tasks/strength';
import { trainingPreferencesTask } from '../tasks/training-preferences';
import { PLANNING_CASES } from './index';

const TASKS = [
  strategyTask,
  strengthTask,
  runningTask,
  hyroxTask,
  hybridTask,
  nutritionTask,
  coordinatorTask,
  explanationMessageTask,
  trainingPreferencesTask,
];

describe('casos de avaliação do planejamento', () => {
  it('registra todas as tarefas com seus casos e checagens', () => {
    const registry = new AgentTaskRegistry();
    registerPlanningTasks(registry);
    const listed = registry.list();
    expect(listed.map((t) => t.id).sort()).toEqual(TASKS.map((t) => t.id).sort());
    expect(listed.every((t) => t.cases > 0)).toBe(true);
  });

  it('com o motor em agente, a explicação é avaliada com a metodologia do assunto', () => {
    const registry = new AgentTaskRegistry();
    registerPlanningTasks(registry);
    const flags = { ...DEFAULT_BEHAVIOR_FLAGS, conversationEngine: 'agent' } as const;
    const id = explanationMessageTask.id;
    const domains = registry
      .get(id)
      .cases.map((evalCase) => registry.taskFor(id, evalCase, flags).methodology);
    expect(domains).toEqual([
      ['STRENGTH', 'SAFETY'],
      ['NUTRITION'],
      ['STRENGTH', 'SAFETY', 'NUTRITION'],
    ]);
  });

  it('só os construtores e a estratégia pensam em rascunho', () => {
    const drafting = TASKS.filter((task) => task.draftFormat).map((task) => task.id);
    expect(drafting).toEqual(
      [strategyTask, strengthTask, runningTask, hyroxTask, hybridTask, nutritionTask].map(
        (task) => task.id,
      ),
    );
  });

  it.each(TASKS.map((t) => [t.id, t] as const))(
    'toda entrada de %s respeita o schema',
    (id, task) => {
      for (const evalCase of PLANNING_CASES[id] ?? []) {
        const parsed = task.input.safeParse(evalCase.input);
        expect(parsed.success, `${evalCase.id}: ${JSON.stringify(parsed.error?.issues)}`).toBe(
          true,
        );
      }
    },
  );

  it('os casos de força têm candidatos que cobrem os grupos principais', () => {
    for (const evalCase of PLANNING_CASES['strength.build_block'] ?? []) {
      if (evalCase.id === 'avancado-com-dor-no-ombro') continue;
      const input = evalCase.input as StrengthInput;
      const groups = new Set(input.candidates.map((c) => c.muscleGroups[0]));
      for (const major of [
        'peito',
        'costas',
        'ombro',
        'quadríceps',
        'posterior de coxa',
        'glúteo',
      ]) {
        expect(groups.has(major), `${evalCase.id} sem ${major}`).toBe(true);
      }
    }
  });

  it('o aluno com dor no ombro não recebe exercício contraindicado ao ombro', () => {
    const evalCase = PLANNING_CASES['strength.build_block']?.find(
      (c) => c.id === 'avancado-com-dor-no-ombro',
    );
    const ids = new Set((evalCase?.input as StrengthInput).candidates.map((c) => c.id));
    expect(ids.size).toBeGreaterThan(20);
    expect(ids.has('supino_reto_barra')).toBe(false);
  });
});
