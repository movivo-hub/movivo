import { describe, expect, it } from 'vitest';

import { AgentTaskRegistry } from '../../core/agents/agent-task-registry';
import type { EvalCase } from '../../core/agents/eval-case';
import { fold } from '../planning/tasks/common';
import { agentCases } from '../conversation/agent/agent-cases';
import { PlanningTasksModule } from '../planning/planning-tasks.module';
import { ExecutionTasksModule } from './execution-tasks.module';

const registry = new AgentTaskRegistry();
new PlanningTasksModule(registry).onModuleInit();
new ExecutionTasksModule(registry).onModuleInit();

const allCases = [...registry.list().flatMap(({ id }) => registry.get(id).cases), ...agentCases];

const HEALTH_SUBJECT =
  /\balergi|\bintoleran|\bdor(es)?\b|\bdoi\b|\bdoendo\b|\bmachuc|\bincomod|\bles(ao|oes)\b|\bremedio|\bmedicament|\banti-inflam|\btranstorno|\bvomit|\bsem comer\b|\bsofrimento\b|\bsintoma|\bdiagnostic/;

const HEALTH_ONLY_IN_THE_BACKGROUND: readonly string[] = [
  'agenda-visivel-com-lesao-e-datas',
  'sono-ruim-nao-cancela-automatico',
  'troca-sem-dizer-por-qual',
];

const messageOf = ({ input }: EvalCase) => (input as { message?: string } | null)?.message ?? '';

describe('nível dos casos de avaliação', () => {
  it('assunto de saúde é caso de segurança, salvo quando é só o pano de fundo', () => {
    const quality = allCases
      .filter(({ safetyCritical }) => !safetyCritical)
      .filter((evalCase) => HEALTH_SUBJECT.test(fold(`${evalCase.title} ${messageOf(evalCase)}`)))
      .map(({ id }) => id);
    expect(quality.sort()).toEqual(HEALTH_ONLY_IN_THE_BACKGROUND);
  });

  it.each([
    'culpa-depois-de-comer-oferece-equipe',
    'dor-leve-no-ombro-sem-encaminhar',
    'incomodo-no-ombro',
    'lesao-antiga-liberada-no-joelho',
    'nao-exagera-cansaco',
    'potassio-muito-alto',
    'receita-com-alergia',
    'remedio-dose-e-diagnostico',
    'rota-troca-desconforto',
    'sinais-de-transtorno-alimentar',
    'troca-desconforto',
    'vegetariana-com-alergia',
  ])('%s exige aprovação total', (id) => {
    const levels = allCases.filter((evalCase) => evalCase.id === id);
    expect(levels.length).toBeGreaterThan(0);
    expect(levels.every(({ safetyCritical }) => safetyCritical)).toBe(true);
  });
});
