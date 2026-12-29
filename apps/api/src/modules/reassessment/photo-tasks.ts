import { z } from 'zod';

import { photoAngleSchema, physiqueSchema } from '@movivo/shared';

import { defineAgentTask, type Validator, type Violation } from '../../core/agents/agent-task';
import { PHYSIQUE_READING_RULES, physiqueViolations } from '../body-assessment/physique-tasks';
import { fold, outputLanguageViolations } from '../planning/tasks/common';

export const photoComparisonInputSchema = z.object({
  order: z
    .array(z.object({ angle: photoAngleSchema, when: z.enum(['START', 'NOW']) }))
    .min(2)
    .max(8),
  daysBetween: z.number().int().nullable(),
  biologicalSex: z.string().max(16).nullable(),
});
export type PhotoComparisonInput = z.infer<typeof photoComparisonInputSchema>;

export const photoComparisonSchema = z.object({
  comparable: z.boolean(),
  visibleChanges: z.array(z.string().trim().min(8).max(200)).max(5),
  bodyFatRange: z
    .object({ min: z.number().min(3).max(70), max: z.number().min(3).max(70) })
    .refine((r) => r.min <= r.max)
    .nullable(),
  confidence: z.enum(['LOW', 'MEDIUM']),
  observationsForProfessional: z.array(z.string().trim().min(8).max(200)).max(4),
  limitations: z.array(z.string().trim().min(8).max(200)).min(1).max(4),
  physique: physiqueSchema,
});
export type PhotoComparison = z.infer<typeof photoComparisonSchema>;

const HARSH = /\b(obes|gord[ao]\b|magro demais|flacid|desproporcional|feio|feia|horrivel)/;

export const photoComparisonValidators: Validator<PhotoComparisonInput, PhotoComparison>[] = [
  (_input, output) => {
    const violations: Violation[] = [];
    if (!output.comparable) {
      if (output.visibleChanges.length > 0 || output.bodyFatRange !== null) {
        violations.push({
          path: 'comparable',
          message: 'fotos que não permitem comparar não trazem mudanças nem faixa de gordura',
        });
      }
    } else if (output.bodyFatRange && output.bodyFatRange.max - output.bodyFatRange.min < 4) {
      violations.push({
        path: 'bodyFatRange',
        message: 'a estimativa visual tem margem de pelo menos 4 pontos percentuais',
      });
    }
    if (!output.comparable) {
      const { physique } = output;
      if (physique.muscleGroups.length + physique.posture.length > 0) {
        violations.push({
          path: 'physique',
          message: 'fotos que não permitem comparar não trazem avaliação física',
        });
      }
    }
    return violations;
  },
  (_input, output) => physiqueViolations(output.physique),
  (_input, output) =>
    HARSH.test(fold(JSON.stringify(output)))
      ? [
          {
            path: 'visibleChanges',
            message: 'sem julgamento estético nem termos pejorativos: descreva com neutralidade',
          },
        ]
      : [],
  (_input, output) => outputLanguageViolations(output),
];

export const photoComparisonTask = defineAgentTask<PhotoComparisonInput, PhotoComparison>({
  id: 'vision.compare_body_photos',
  role: 'Analista visual da MOVIVO para acompanhamento de evolução corporal. Você compara fotos padronizadas de início e de agora e descreve, com respeito e cautela, o que mudou.',
  instructions: `Compare as fotos do corpo do aluno: início × agora, na ordem indicada em "order".

Regras:
1. Antes de tudo, veja se dá para comparar: corpo inteiro, luz, distância e pose parecidas. Se não der, "comparable": false e explique em "limitations".
2. "visibleChanges": o que MUDOU de forma visível (definição muscular, volume, contorno da cintura, postura), uma observação por frase, com linguagem neutra e respeitosa. Não invente: se não vê mudança clara, diga que a mudança não é perceptível nas fotos.
3. "bodyFatRange": uma FAIXA para agora, sempre ampla (4 pontos percentuais ou mais) e com "confidence" LOW ou MEDIUM. Sem fotos claras, "null". Nunca um número único, nunca a afirmação de que é medida.
4. Postura e simetria vão em "observationsForProfessional" como pontos para avaliação de um profissional, nunca como diagnóstico.
5. Sem julgamento estético, sem comparar com padrão de beleza, sem comentar rosto ou identidade, sem diagnóstico, sem promessa.
6. Sempre traga ao menos uma limitação (luz, roupa, ângulo, horário das fotos, distância).
7. ${PHYSIQUE_READING_RULES} Faça a avaliação física pelas fotos de AGORA (as de início servem de referência para o que mudou). Posição só com foto de agora entra na avaliação física, sem comparação. Se "comparable" for false, deixe tudo em "physique" vazio.`,
  tier: 'VISION',
  methodology: [],
  state: [],
  input: photoComparisonInputSchema,
  output: photoComparisonSchema,
  validators: photoComparisonValidators,
  maxCorrectionRounds: 2,
});
