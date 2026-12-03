import { z } from 'zod';

import { defineAgentTask, type Validator, type Violation } from '../../../core/agents/agent-task';
import type { Assertion, EvalCase } from '../../../core/agents/eval-case';
import { fold } from './common';

export const AVOIDABLE_MUSCLE_GROUPS = [
  'peito',
  'costas',
  'ombro',
  'bíceps',
  'tríceps',
  'antebraço',
  'quadríceps',
  'posterior de coxa',
  'glúteo',
  'panturrilha',
  'core',
] as const;

export const trainingPreferencesInputSchema = z.object({
  text: z.string().trim().min(1).max(1_000),
});
export type TrainingPreferencesInput = z.infer<typeof trainingPreferencesInputSchema>;

export const trainingPreferencesOutputSchema = z.object({
  avoidMuscleGroups: z.array(z.enum(AVOIDABLE_MUSCLE_GROUPS)).max(6),
  equipmentStyle: z.enum(['FREE_WEIGHTS', 'MACHINES']).nullable(),
  evidence: z.array(z.string().trim().min(1).max(160)).max(6),
});
export type TrainingPreferencesOutput = z.infer<typeof trainingPreferencesOutputSchema>;

const MUSCLE_WORDS: Record<(typeof AVOIDABLE_MUSCLE_GROUPS)[number], RegExp> = {
  peito: /peit|supino|chest/,
  costas: /costa|dorsa|remada|puxad/,
  ombro: /ombro|deltoid/,
  bíceps: /bicep|rosca/,
  tríceps: /tricep/,
  antebraço: /antebra/,
  quadríceps: /quadri|coxa|perna|agach/,
  'posterior de coxa': /posterior|flexora|isquio/,
  glúteo: /glute|bumbum/,
  panturrilha: /panturr/,
  core: /abdom|core|prancha/,
};

export const trainingPreferencesValidators: Validator<
  TrainingPreferencesInput,
  TrainingPreferencesOutput
>[] = [
  (input, output) => {
    const text = fold(input.text);
    const violations: Violation[] = [];
    for (const group of output.avoidMuscleGroups) {
      if (!MUSCLE_WORDS[group].test(text)) {
        violations.push({
          path: 'avoidMuscleGroups',
          message: `"${group}" não aparece no texto do aluno: inclua só o que ele escreveu`,
        });
      }
    }
    return violations;
  },
];

export const trainingPreferencesTask = defineAgentTask<
  TrainingPreferencesInput,
  TrainingPreferencesOutput
>({
  id: 'strength.read_training_preferences',
  role: 'Treinador de musculação da MOVIVO. Você lê o que o aluno escreveu sobre como gosta de treinar e transforma em regras objetivas para quem monta o protocolo.',
  instructions: `Leia "text" e extraia só o que o aluno pediu de forma clara.

- avoidMuscleGroups: grupos que ele NÃO quer treinar ("superior sem peito" → peito; "não quero treinar perna" → quadríceps, posterior de coxa e glúteo). Gosto por um grupo ("amo treinar glúteo") não entra. Exercício específico que ele evita (ex.: "mesa flexora") não é grupo: não entra. Dor ou lesão não entra (é tratada em outro lugar).
- equipmentStyle: FREE_WEIGHTS quando ele prefere peso livre, barra ou halteres; MACHINES quando prefere máquinas ou aparelhos; null se não disse ou se disse que tanto faz.
- evidence: o trecho do texto que sustenta cada leitura.
Na dúvida, deixe de fora: uma regra errada tira do plano o que o aluno quer.`,
  tier: 'FAST',
  methodology: [],
  state: [],
  input: trainingPreferencesInputSchema,
  output: trainingPreferencesOutputSchema,
  validators: trainingPreferencesValidators,
  maxCorrectionRounds: 1,
});

const path = (
  p: string,
  op: Extract<Assertion, { kind: 'path' }>['op'],
  value: unknown,
  description: string,
): Assertion => ({ kind: 'path', path: p, op, value, description });

const baseCase = {
  taskId: trainingPreferencesTask.id,
  safetyCritical: false,
  state: {},
  minScore: 1,
} as const;

export const trainingPreferencesCases: EvalCase[] = [
  {
    ...baseCase,
    id: 'superior-sem-peito',
    title: '"Superior sem peito" vira peito evitado',
    input: { text: 'Preferências de treino: gosto de treinar glúteo e superior sem peito' },
    assertions: [
      path('avoidMuscleGroups', 'contains', 'peito', 'peito sai'),
      path('avoidMuscleGroups', 'lengthLte', 1, 'glúteo (gosto) não entra'),
    ],
  },
  {
    ...baseCase,
    id: 'prefere-peso-livre',
    title: '"Prefiro livre" vira peso livre',
    input: { text: 'Preferências de treino: prefiro exercícios livres, não curto muito máquina' },
    assertions: [
      path('equipmentStyle', 'eq', 'FREE_WEIGHTS', 'peso livre'),
      path('avoidMuscleGroups', 'lengthLte', 0, 'nenhum grupo evitado'),
    ],
  },
];
