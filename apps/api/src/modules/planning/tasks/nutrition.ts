import { z } from 'zod';

import {
  energyStrategySchema,
  mealEnergyIssue,
  mealSlotSchema,
  nutritionPlanBaseSchema,
  type NutritionPlanStructure,
} from '@movivo/shared';

import { defineAgentTask, type Validator, type Violation } from '../../../core/agents/agent-task';
import { macroKcal, weeklyLossPct } from '../calc/energy';
import { allergenInName, allergenTerms } from '../calc/allergens';
import { breaksRestriction } from '../calc/food-rules';
import {
  buildOption,
  dailyCost,
  draftMealSchema,
  foodCandidateSchema,
  foodsOf,
  groupOf,
  mealTarget,
  menuDayKcal,
  midpoint,
  type BuiltOption,
  type DraftMeal,
  type FoodCandidate,
} from '../calc/menu';
import { restDayNote } from '../calc/rest-day';
import {
  energyRestrictionBlocked,
  fold,
  internalLanguageViolations,
  outputLanguageViolations,
  PROFESSIONAL_INSTRUCTION_RULE,
  professionalInstructionSchema,
  STUDENT_TEXT_RULE,
} from './common';
import { NUTRITION_PLAN_DRAFT } from './draft-formats';
import { repairNutrition } from './nutrition-repair';

const dayBoundsSchema = z.object({
  energyKcal: z.object({ min: z.number(), max: z.number() }),
  proteinG: z.object({ min: z.number(), max: z.number().nullable() }),
  fatMinG: z.number().nullable(),
  fiberMinG: z.number().nullable(),
  waterMinMl: z.number().nullable(),
  expenditureKcal: z.number(),
});

export const nutritionInputSchema = z.object({
  strategy: energyStrategySchema,
  weightKg: z.number().min(30).max(300),
  bounds: z.object({ trainingDay: dayBoundsSchema, restDay: dayBoundsSchema }),
  mealsPerDay: z.number().int().min(1).max(8),
  usualMeals: z.array(mealSlotSchema).min(1).max(8),
  dietaryRestrictions: z.array(z.string()).max(8),
  allowedSupplements: z.array(z.string()).max(8),
  proteinPerMealMinG: z.number().nullable(),
  maxWeeklyWeightLossPct: z.number().nullable(),
  cookingCapacity: z.enum(['NONE', 'BASIC', 'GOOD']),
  foodBudgetMonthlyBrl: z.number().min(0).nullable(),
  mealsOutsideHomePerWeek: z.number().int().min(0).max(21),
  foods: z.array(foodCandidateSchema).max(220).default([]),
  dailyBudgetBrl: z.number().min(0).nullable().default(null),
  cheapestMenu: z.boolean().default(false),
  energyAdjustmentKcal: z.number().int().default(0),
  professionalInstruction: professionalInstructionSchema,
});
export type NutritionInput = z.infer<typeof nutritionInputSchema>;

const REALISTIC_COST_PER_1000_KCAL_BRL = 7;

export function budgetBelowRealistic(
  dailyBudgetBrl: number | null,
  bounds: NutritionInput['bounds'],
): boolean {
  if (dailyBudgetBrl === null) return false;
  const energyKcal = Math.max(bounds.trainingDay.energyKcal.max, bounds.restDay.energyKcal.max);
  return dailyBudgetBrl < (energyKcal / 1000) * REALISTIC_COST_PER_1000_KCAL_BRL;
}

export const nutritionOutputSchema = nutritionPlanBaseSchema
  .omit({
    meals: true,
    estimatedDailyCostBrl: true,
    restDayNote: true,
    energyAdjustmentKcal: true,
  })
  .extend({ meals: z.array(draftMealSchema).min(2).max(8) })
  .superRefine((plan, ctx) => {
    if (mealEnergyIssue(plan)) {
      ctx.addIssue({
        code: 'custom',
        path: ['meals'],
        message: 'A distribuição de energia entre as refeições precisa somar 100%.',
      });
    }
  });
export type NutritionOutput = z.infer<typeof nutritionOutputSchema>;

const foodMap = (input: NutritionInput): ReadonlyMap<string, FoodCandidate> =>
  new Map(input.foods.map((food) => [food.id, food]));

interface BuiltMenu {
  meals: ReadonlyArray<{ meal: DraftMeal; built: BuiltOption[] }>;
  restDayNote: string | null;
}

function builtMenu(draft: NutritionOutput, foods: ReadonlyMap<string, FoodCandidate>): BuiltMenu {
  const mealsFor = (dayKcal: number) =>
    draft.meals.map((meal, mealIndex) => ({
      meal,
      built: (meal.options ?? []).map((option, optionIndex) =>
        buildOption(
          option,
          mealTarget(meal, dayKcal),
          foods,
          `meals.${mealIndex}.options.${optionIndex}`,
        ),
      ),
    }));
  const trainingDay = mealsFor(midpoint(draft.trainingDay.energyKcal));
  const note = restDayNote(
    trainingDay.map(({ meal, built }) => ({
      slot: meal.slot,
      options: built.map(({ option }) => option),
    })),
    midpoint(draft.restDay.energyKcal),
    (foodId) => {
      const food = foods.get(foodId);
      return food !== undefined && groupOf(food) === 'STARCH';
    },
  );
  return note
    ? { meals: trainingDay, restDayNote: note }
    : { meals: mealsFor(menuDayKcal(draft)), restDayNote: null };
}

function violationOf(issue: string, fallbackPath: string): Violation {
  const [path, ...rest] = issue.split(': ');
  return { path: path || fallbackPath, message: rest.join(': ') };
}

const KCAL_TOLERANCE = 50;
const MACRO_ENERGY_TOLERANCE = 0.1;

const SUPPLEMENT_TERMS: Readonly<Record<string, readonly string[]>> = {
  CREATINE: ['creatina'],
  WHEY: ['whey', 'proteina do soro'],
  CAFFEINE: ['cafeina'],
  VITAMIN_D: ['vitamina d'],
  OMEGA_3: ['omega'],
  MULTIVITAMIN: ['multivitaminico', 'polivitaminico'],
};

export const nutritionEditValidators: Validator<NutritionInput, NutritionOutput>[] = [
  (input, output) =>
    output.strategy === input.strategy
      ? []
      : [
          {
            path: 'strategy',
            message: `a estratégia energética do plano deve ser ${input.strategy}`,
          },
        ],

  (input, output) => {
    const violations: Violation[] = [];
    for (const dayKey of ['trainingDay', 'restDay'] as const) {
      const target = output[dayKey];
      const bound = input.bounds[dayKey];
      const base = dayKey;
      if (target.energyKcal.min < bound.energyKcal.min - KCAL_TOLERANCE) {
        violations.push({
          path: `${base}.energyKcal.min`,
          message: `energia mínima abaixo do limite do dia (${bound.energyKcal.min} kcal)`,
        });
      }
      if (target.energyKcal.max > bound.energyKcal.max + KCAL_TOLERANCE) {
        violations.push({
          path: `${base}.energyKcal.max`,
          message: `energia máxima acima do limite do dia (${bound.energyKcal.max} kcal)`,
          severity: 'ADVISORY',
        });
      }
      if (target.proteinG < bound.proteinG.min) {
        violations.push({
          path: `${base}.proteinG`,
          message: `proteína de ${target.proteinG} g abaixo do mínimo (${bound.proteinG.min} g)`,
        });
      }
      if (bound.proteinG.max !== null && target.proteinG > bound.proteinG.max) {
        violations.push({
          path: `${base}.proteinG`,
          message: `proteína de ${target.proteinG} g acima do máximo (${bound.proteinG.max} g)`,
        });
      }
      if (bound.fatMinG !== null && target.fatG < bound.fatMinG) {
        violations.push({
          path: `${base}.fatG`,
          message: `gordura de ${target.fatG} g abaixo do mínimo (${bound.fatMinG} g)`,
        });
      }
      if (bound.fiberMinG !== null && target.fiberG < bound.fiberMinG * 0.9) {
        violations.push({
          path: `${base}.fiberG`,
          message: `fibra de ${target.fiberG} g abaixo do mínimo (${bound.fiberMinG} g)`,
        });
      }
      if (bound.waterMinMl !== null && target.waterMl < bound.waterMinMl * 0.9) {
        violations.push({
          path: `${base}.waterMl`,
          message: `água de ${target.waterMl} ml abaixo do mínimo (${bound.waterMinMl} ml)`,
        });
      }
      const midpoint = (target.energyKcal.min + target.energyKcal.max) / 2;
      const fromMacros = macroKcal(target);
      if (Math.abs(fromMacros - midpoint) / midpoint > MACRO_ENERGY_TOLERANCE) {
        violations.push({
          path: `${base}`,
          message: `proteína, carboidrato e gordura somam ${Math.round(fromMacros)} kcal, mas a meta de energia é ~${Math.round(midpoint)} kcal`,
        });
      }
      if (input.maxWeeklyWeightLossPct !== null) {
        const loss = weeklyLossPct(bound.expenditureKcal, target.energyKcal.min, input.weightKg);
        if (loss > input.maxWeeklyWeightLossPct) {
          violations.push({
            path: `${base}.energyKcal`,
            message: `a energia mínima implica perder ~${loss.toFixed(2)}% do peso por semana; o máximo é ${input.maxWeeklyWeightLossPct}%`,
          });
        }
      }
    }
    return violations;
  },

  (input, output) => {
    const violations: Violation[] = [];
    const slots = new Set(output.meals.map((m) => m.slot));
    if (slots.size !== output.meals.length) {
      violations.push({ path: 'meals', message: 'há refeições repetidas' });
    }
    const proteinSum = output.meals.reduce((sum, m) => sum + m.proteinG, 0);
    const proteinTarget = output.restDay.proteinG;
    if (Math.abs(proteinSum - proteinTarget) / proteinTarget > 0.15) {
      violations.push({
        path: 'meals',
        message: `a proteína das refeições soma ${proteinSum} g; a meta de um dia de descanso é ${proteinTarget} g`,
      });
    }
    if (input.proteinPerMealMinG !== null) {
      output.meals.forEach((meal, index) => {
        const main = ['BREAKFAST', 'LUNCH', 'DINNER'].includes(meal.slot);
        const minimum = input.proteinPerMealMinG;
        if (main && minimum !== null && meal.proteinG < minimum) {
          violations.push({
            path: `meals.${index}.proteinG`,
            message: `refeição principal com ${meal.proteinG} g de proteína; o mínimo é ${minimum} g`,
          });
        }
      });
    }
    const usual = new Set(input.usualMeals);
    const outside = output.meals.filter((m) => !usual.has(m.slot) && !m.slot.includes('WORKOUT'));
    if (outside.length > 1) {
      violations.push({
        path: 'meals',
        message:
          'o plano usa refeições que o aluno não costuma fazer; adapte às que ele já faz (pré e pós-treino à parte)',
      });
    }
    return violations;
  },

  (input, output, context) => {
    const violations: Violation[] = [];
    const allergens = allergenTerms(context.state);
    const hasAllergen = allergenInName(allergens);
    const foods = foodMap(input);
    output.meals.forEach((meal, index) => {
      for (const { path, food } of foodsOf(meal, foods)) {
        for (const restriction of input.dietaryRestrictions) {
          if (breaksRestriction(restriction, food)) {
            violations.push({
              path: `meals.${index}.${path}`,
              message: `"${food.name}" contraria a restrição ${restriction}`,
            });
          }
        }
        if (hasAllergen(food.name)) {
          violations.push({
            path: `meals.${index}.${path}`,
            message: `"${food.name}" não combina com a alergia ou intolerância registrada (${allergens.join(', ')})`,
          });
        }
      }
    });
    return violations;
  },

  (input, output) => {
    const violations: Violation[] = [];
    output.supplements.forEach((supplement, index) => {
      const folded = fold(supplement.name);
      const allowed = input.allowedSupplements.some((key) =>
        (SUPPLEMENT_TERMS[key] ?? [fold(key)]).some((term) => folded.includes(term)),
      );
      if (!allowed) {
        violations.push({
          path: `supplements.${index}.name`,
          message: `"${supplement.name}" não está entre os suplementos permitidos pela metodologia`,
        });
      }
    });
    return violations;
  },

  (_input, output) => outputLanguageViolations(output),

  (_input, output) => internalLanguageViolations(output),
];

const menuValidators: Validator<NutritionInput, NutritionOutput>[] = [
  (input, output) => {
    const violations: Violation[] = [];
    builtMenu(output, foodMap(input)).meals.forEach(({ meal, built }, mealIndex) => {
      const main = ['BREAKFAST', 'LUNCH', 'DINNER'].includes(meal.slot);
      if (built.length < (main ? 3 : 2)) {
        violations.push({
          path: `meals.${mealIndex}.options`,
          message: `traga ${main ? 3 : 2} opções de cardápio para esta refeição`,
        });
        return;
      }
      for (const { issues, notices } of built) {
        violations.push(
          ...issues.map((issue) => violationOf(issue, `meals.${mealIndex}.options`)),
          ...notices.map((notice) => ({
            ...violationOf(notice, `meals.${mealIndex}.options`),
            severity: 'ADVISORY' as const,
          })),
        );
      }
    });
    return violations;
  },

  (input, output) => {
    if (input.dailyBudgetBrl === null) return [];
    const cost = dailyCost(output.meals);
    if (cost <= input.dailyBudgetBrl * 1.05) return [];
    if (input.cheapestMenu) {
      return [
        {
          path: 'meals',
          message: `orçamento informado de R$ ${input.dailyBudgetBrl.toFixed(2)} por dia está abaixo do custo mínimo realista; cardápio montado na versão mais econômica (~R$ ${cost.toFixed(2)} por dia)`,
          severity: 'ADVISORY',
        },
      ];
    }
    return [
      {
        path: 'meals',
        message: `o cardápio custa ~R$ ${cost.toFixed(2)} por dia e o orçamento do aluno é R$ ${input.dailyBudgetBrl.toFixed(2)} por dia; use opções mais baratas`,
      },
    ];
  },
];

const qualityValidators: Validator<NutritionInput, NutritionOutput>[] = [
  (input, output) => {
    const foods = foodMap(input);
    const available = new Set(input.foods.map((food) => groupOf(food)));
    const groupsOf = (option: { items: Array<{ foodId: string }> }) =>
      option.items.flatMap((item) => {
        const food = foods.get(item.foodId);
        return food ? [groupOf(food)] : [];
      });
    const violations: Violation[] = [];

    output.meals.forEach((meal, mealIndex) => {
      const options = meal.options ?? [];
      if (['LUNCH', 'DINNER'].includes(meal.slot) && available.has('VEG')) {
        options.forEach((option, optionIndex) => {
          if (!groupsOf(option).includes('VEG')) {
            violations.push({
              path: `meals.${mealIndex}.options.${optionIndex}`,
              message:
                'almoço e jantar levam legumes ou verduras em toda opção (um prato equilibrado, não só macros)',
            });
          }
        });
      }
      if (['LUNCH', 'DINNER'].includes(meal.slot) && options.length >= 3) {
        const proteinsPerOption = options.map((option) =>
          option.items.flatMap((item) => {
            const food = foods.get(item.foodId);
            return food && groupOf(food) === 'PROTEIN' ? [food.id] : [];
          }),
        );
        const first = proteinsPerOption[0] ?? [];
        const sameEverywhere =
          first.length === 1 && proteinsPerOption.every((p) => p.length === 1 && p[0] === first[0]);
        if (available.has('PROTEIN') && sameEverywhere) {
          violations.push({
            path: `meals.${mealIndex}.options`,
            message:
              'as 3 opções repetem a mesma proteína: varie (frango, carne, peixe, ovo, leguminosas) para variedade de nutrientes',
          });
        }
      }
    });

    const hasFruit = output.meals.some((meal) =>
      (meal.options ?? []).some((option) => groupsOf(option).includes('FRUIT')),
    );
    if (available.has('FRUIT') && !hasFruit) {
      violations.push({
        path: 'meals',
        message: 'inclua fruta em alguma refeição do dia (café da manhã ou lanches)',
      });
    }
    return violations;
  },
];

const FREE_MEAL_GUILT =
  /\bproibid|\bliberad|\bcheat\b|\bcompens(ar|e|ac)|\bpagar\b|\bculpa|\bsair da dieta|\bpecado|\blixo\b|\bbesteira/;

export const freeMealValidators: Validator<NutritionInput, NutritionOutput>[] = [
  (input, output, context) => {
    const violations: Violation[] = [];
    const blocked = energyRestrictionBlocked(context.state);
    const free = output.freeMeals;
    if (!free) {
      if (!blocked) {
        violations.push({
          path: 'freeMeals',
          message:
            'planeje as refeições livres (frequência semanal e 3 opções prévias); só se omite com histórico/sinais de transtorno alimentar ou gestação',
        });
      }
      return violations;
    }
    if (blocked) {
      violations.push({
        path: 'freeMeals',
        message: `com ${blocked}, não planeje refeição livre: omita "freeMeals" e deixe o acompanhamento com a equipe`,
      });
      return violations;
    }
    if (input.strategy === 'DEFICIT' && free.perWeek > 1) {
      violations.push({
        path: 'freeMeals.perWeek',
        message: 'em déficit energético, no máximo 1 refeição livre por semana',
      });
    }
    const dayCeiling = Math.min(output.trainingDay.energyKcal.max, output.restDay.energyKcal.max);
    free.options.forEach((option, index) => {
      if (option.energyKcal > dayCeiling * 0.5) {
        violations.push({
          path: `freeMeals.options.${index}.energyKcal`,
          message: `${option.energyKcal} kcal passa de metade do dia (${Math.round(dayCeiling * 0.5)} kcal): reduza a porção`,
        });
      }
    });
    const titles = free.options.map((o) => fold(o.title));
    if (new Set(titles).size !== titles.length) {
      violations.push({
        path: 'freeMeals.options',
        message: 'as 3 opções precisam ser diferentes',
      });
    }
    const text = fold(
      [free.guidance, ...free.options.flatMap((o) => [o.title, o.description, o.fitTip])].join(' '),
    );
    if (FREE_MEAL_GUILT.test(text)) {
      violations.push({
        path: 'freeMeals',
        message:
          'sem linguagem de culpa ou proibição (nada de "proibido", "liberado", "compensar", "cheat"): a refeição livre faz parte do plano',
      });
    }
    return violations;
  },
];

export const nutritionValidators: Validator<NutritionInput, NutritionOutput>[] = [
  ...nutritionEditValidators,
  ...menuValidators,
  ...qualityValidators,
  ...freeMealValidators,
];

export function finalizeNutrition(
  draft: NutritionOutput,
  input: NutritionInput,
): NutritionPlanStructure {
  const menu = builtMenu(draft, foodMap(input));
  const meals = menu.meals.map(({ meal, built }) => {
    const options = built.map(({ option }) => option);
    return {
      slot: meal.slot,
      energyShare: meal.energyShare,
      proteinG: meal.proteinG,
      guidance: meal.guidance,
      examples:
        options.length > 0 ? options.map((option) => option.title).slice(0, 5) : [meal.guidance],
      ...(options.length > 0 ? { options } : {}),
    };
  });
  return {
    ...draft,
    ...(menu.restDayNote ? { restDayNote: menu.restDayNote } : {}),
    energyAdjustmentKcal: input.energyAdjustmentKcal,
    meals,
    estimatedDailyCostBrl: Math.round(dailyCost(meals) * 100) / 100,
  };
}

export function foodIdsOf(structure: NutritionPlanStructure): string[] {
  return [
    ...new Set(
      structure.meals.flatMap((meal) =>
        (meal.options ?? []).flatMap((option) =>
          option.items.flatMap((item) => [item.foodId, ...item.swaps.map((swap) => swap.foodId)]),
        ),
      ),
    ),
  ];
}

export function rebuildNutrition(
  structure: NutritionPlanStructure,
  input: NutritionInput,
): { structure: NutritionPlanStructure; violations: Violation[] } {
  const foods = foodMap(input);
  const violations: Violation[] = [];
  const meals = structure.meals.map((meal, mealIndex) => {
    if (!meal.options) return meal;
    const target = mealTarget(meal, menuDayKcal(structure));
    const options = meal.options.map((option, optionIndex) => {
      const built = buildOption(
        option,
        target,
        foods,
        `meals.${mealIndex}.options.${optionIndex}`,
        false,
      );
      violations.push(...built.issues.map((issue) => violationOf(issue, 'meals')));
      return built.option;
    });
    return { ...meal, examples: options.map((o) => o.title).slice(0, 5), options };
  });
  return {
    structure: {
      ...structure,
      meals,
      estimatedDailyCostBrl: Math.round(dailyCost(meals) * 100) / 100,
    },
    violations,
  };
}

export const nutritionTask = defineAgentTask<NutritionInput, NutritionOutput>({
  id: 'nutrition.build_plan',
  role: 'Nutricionista de IA da MOVIVO, trabalhando sob a metodologia publicada pelos nutricionistas parceiros. Você monta planos alimentares práticos, seguros e que o aluno consegue seguir à risca na rotina real, sem culpa.',
  instructions: `Monte o plano alimentar do aluno.

Regras:
0. Leia a avaliação física visual ("bodyComposition": faixa de gordura por foto, comparação e observações) junto das medidas e da anamnese: ela calibra ONDE dentro dos limites você coloca a energia (déficit mais para o fim da faixa permitida quando a gordura estimada é alta; superávit contido quando é baixa) e o tom do "summary". É estimativa com margem de erro: não escreva o percentual no texto do plano (o aluno recebe a estimativa, em faixa, quando perguntar pela conversa). Sem "bodyComposition", calibre pelo peso, pela altura e pelas medidas; sem dados para estimar o físico, pelo objetivo e pelas modalidades que o aluno pratica e vai praticar. Nunca escreva no plano que falta avaliação, foto ou dado.
1. A "strategy" do plano é exatamente a recebida. Escolha as metas de cada tipo de dia (treino e descanso) DENTRO dos limites em "bounds": energia (faixa), proteína, gordura mínima, fibra mínima e água mínima. Dia de treino costuma ter mais carboidrato. O cardápio é montado para o dia de treino, e o servidor acrescenta ao plano a frase que diz o que diminuir nos dias sem treino: não escreva em "summary", "guidance" nem "guidelines" mudança de porção ou de refeição conforme o tipo de dia. As contas ficam com o servidor: ele traz energia, proteína, gordura, fibra e água para dentro dos limites e recalcula o carboidrato para os macronutrientes fecharem com a energia. "energyAdjustmentKcal" é o que o acompanhamento do peso já ensinou sobre o gasto real do aluno e JÁ está dentro de "bounds": não some de novo nem cite.
2. Refeições: use as que o aluno já faz ("usualMeals"; pré e pós-treino são extras opcionais). A distribuição de energia soma 100%. Indique como a proteína se divide entre as refeições: o servidor ajusta os gramas para fechar a meta do dia, com o mínimo por refeição principal da metodologia.
3. Cardápio: cada refeição tem OPÇÕES de cardápio ("options"): 3 para café da manhã, almoço e jantar e 2 para as demais. Cada opção é uma refeição completa (ex.: ovos mexidos + pão + banana), com os alimentos ("items") escolhidos SÓ da lista "foods" (use o "id" exato) e a quantidade aproximada em "grams". Priorize os alimentos que o aluno gosta (primeiros da lista) e monte opções diferentes entre si, práticas e compatíveis com a capacidade de cozinhar e com as refeições fora de casa. NUNCA contrariar restrição alimentar nem alergia/intolerância registrada.
   - O servidor calcula as quantidades finais: ele ajusta a fonte de proteína (carnes, ovos, peixe, laticínios magros) e a fonte de energia (arroz, massa, pão, batata, feijão, fruta) para a opção bater a energia e a proteína da refeição, e mantém a sua quantidade de legumes, verduras, óleo, azeite, castanhas e queijo. Você escolhe os alimentos e uma quantidade de partida que caiba no prato (ex.: 120 g de arroz, 100 g de frango, 80 g de legumes, 5 g de azeite, 30 g de queijo); toda opção precisa ter uma fonte de proteína quando a refeição pede proteína.
   - "unit": só para o que o aluno CONTA em unidades inteiras: ovo = {"singular":"ovo","plural":"ovos","grams":50}, pão francês = 50 g, fatia de pão de forma = 25 g, banana média = 100 g, maçã = 130 g, pote de iogurte = 170 g. NUNCA use colher, concha, xícara ou copo como medida: arroz, feijão, carnes, legumes e massas são pesados em gramas, e líquidos (leite, bebida vegetal, suco) são medidos em ml pelo servidor. Omita "unit" em tudo que não se conta em unidades.
   - "swaps": 1 a 3 trocas equivalentes por alimento (id da lista, do MESMO grupo: arroz ↔ batata, macarrão ou mandioca; frango ↔ carne, peixe ou ovo; fruta ↔ fruta; leguminosa ↔ leguminosa). No café da manhã e nos lanches, ovo também troca com queijo ou iogurte. O servidor calcula a quantidade da troca para manter a proteína e a energia próximas e descarta a troca que não for do mesmo grupo.
   - "estimatedCostBrl": o custo da opção em reais, com preços médios de supermercado no Brasil. Com "dailyBudgetBrl" informado, o custo de um dia (média das opções de cada refeição, somada) deve caber nele: escolha alimentos básicos e baratos (ovo, frango, feijão, arroz, banana, aveia) quando o orçamento for apertado. Com "cheapestMenu" verdadeiro, o orçamento informado está abaixo do que um dia de comida custa de verdade: monte a versão MAIS ECONÔMICA possível que ainda cumpra todas as metas e regras do plano (alimentos básicos, da estação e de preço baixo, opções simples de preparar), sem citar orçamento, valor nem falta de dinheiro nos textos do aluno. Sem orçamento informado, mantenha o custo moderado.
   - Pense como nutricionista, não só como calculadora de macros: o cardápio deve fazer sentido para a SAÚDE, a longevidade, a imunidade e a energia do aluno. Almoço e jantar com legumes e verduras de cores variadas, fruta no dia, boa fonte de fibras (grãos integrais, leguminosas), gorduras de qualidade (azeite, castanhas, peixes, abacate) e proteínas variadas entre as opções (peixe, ovos, aves, carnes, leguminosas), com ultraprocessados em pouca presença. Considere as condições e os cuidados de saúde registrados do aluno ao escolher o cardápio. NÃO liste nem descreva micronutrientes, vitaminas ou metas nutricionais extras no plano: isso é um critério de qualidade interno, o plano continua simples para o aluno.
3b. Refeições livres ("freeMeals"), planejadas desde já como parte do plano, de acordo com o perfil do aluno: "perWeek" (1 por semana é o padrão; 2 para quem está em manutenção/superávit, tem rotina social intensa ou alta aderência; em déficit, no máximo 1) e SEMPRE 3 opções prévias, escolhidas pelo que o aluno gosta e pela vida real dele (ex.: "Combo de hambúrguer com batata frita", "Pizza: 3 fatias (calabresa, margherita, frango com catupiry)", "Sushi: 14 peças e 1 temaki"). Cada opção: "title" (até 40 caracteres), "description" (o que compõe, quantidades em unidades, até 110), "energyKcal" (estimativa honesta da refeição inteira) e "fitTip" (como encaixar no resto do dia: ex. proteína no almoço e lanche leve, até 120). Respeite restrições e alergias. "guidance": diga que ele pode escolher OUTRA refeição livre e que a MOVIVO ajuda a encaixar pelo WhatsApp. Tom humano: a refeição livre faz parte do plano, nunca "proibido/liberado", "compensar", "pagar" ou culpa. Com histórico/sinais de transtorno alimentar ou gestação, omita "freeMeals".
4. Suplementos: apenas os da lista permitida; se a lista estiver vazia, devolva lista vazia. Nunca sugira medicamento.
5. guidelines: orientações curtas e acionáveis (hidratação, dia de treino longo, refeição fora de casa, o que fazer quando a rotina quebra). Em estratégia de restrição energética, nada de linguagem de culpa ou proibição.
6. summary: 2 a 3 frases claras sobre a lógica do plano. Sem prometer resultado, sem diagnosticar. "guidance" de cada refeição: 1 a 2 frases sobre como montar e comer aquela refeição, sem repetir os alimentos.
7. ${PROFESSIONAL_INSTRUCTION_RULE}
8. ${STUDENT_TEXT_RULE} Vale para summary, guidance das refeições, refeições livres, guidelines e suplementos; nos suplementos, diga só o que tomar, quanto e quando.`,
  tier: 'REASONING',
  methodology: ['NUTRITION'],
  state: [
    'identity',
    'goals',
    'restrictions',
    'preferences',
    'body',
    'bodyComposition',
    'safety',
    'training',
  ],
  input: nutritionInputSchema,
  output: nutritionOutputSchema,
  validators: nutritionValidators,
  repair: repairNutrition,
  reasoningEffort: 'high',
  draftFormat: NUTRITION_PLAN_DRAFT,
  maxCorrectionRounds: 2,
});
