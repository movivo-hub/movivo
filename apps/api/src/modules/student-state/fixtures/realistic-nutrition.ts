import type { DailyTargets, FreeMeals } from '@movivo/shared';

import type { WeightOutlook } from '../../planning/calc/energy';
import { nutritionToday, type TodayFoodLog } from '../nutrition-today';
import { REALISTIC_LOCAL_TODAY } from './realistic-conversation';

const TRAINING_DAY_TARGETS = {
  energyKcal: { min: 1_850, max: 1_950 },
  proteinG: 125,
  carbsG: 220,
  fatG: 55,
  fiberG: 28,
  waterMl: 2_500,
} satisfies DailyTargets;

const REST_DAY_TARGETS = {
  energyKcal: { min: 1_650, max: 1_750 },
  proteinG: 125,
  carbsG: 170,
  fatG: 58,
  fiberG: 28,
  waterMl: 2_300,
} satisfies DailyTargets;

const FREE_MEALS = {
  perWeek: 1,
  options: [
    {
      title: 'Pizza',
      description: 'Duas fatias de pizza de frango com queijo sem lactose e uma salada antes.',
      energyKcal: 700,
      fitTip: 'Comece pela salada e escolha massa fina.',
    },
    {
      title: 'Hambúrguer',
      description: 'Hambúrguer artesanal sem queijo, com batata assada pequena.',
      energyKcal: 850,
      fitTip: 'Troque a batata frita pela assada.',
    },
    {
      title: 'Japonês',
      description: 'Doze peças de sushi e sashimi, sem itens empanados.',
      energyKcal: 650,
      fitTip: 'Prefira sashimi e peças sem cream cheese.',
    },
  ],
  guidance: 'Uma refeição livre por semana, de preferência no sábado depois do longão.',
} satisfies FreeMeals;

const SLICE_UNIT = { singular: 'fatia', plural: 'fatias', grams: 25 };
const EGG_UNIT = { singular: 'ovo', plural: 'ovos', grams: 50 };

const NUTRITION_MEALS = [
  {
    slot: 'BREAKFAST',
    guidance: 'Carboidrato de fácil digestão e proteína; nos dias de treino cedo, coma 1h30 antes.',
    options: [
      {
        title: 'Tapioca com ovos e café com leite',
        totals: { energyKcal: 480, proteinG: 27, carbsG: 58, fatG: 15 },
        items: [
          { name: 'Goma de tapioca', grams: 60 },
          { name: 'Ovo mexido', grams: 100, units: 2, unit: EGG_UNIT },
          { name: 'Leite sem lactose', grams: 200 },
          { name: 'Café coado', grams: 100 },
          { name: 'Mamão papaia', grams: 150 },
        ],
      },
    ],
  },
  {
    slot: 'MORNING_SNACK',
    guidance: 'Lanche leve com proteína para chegar no almoço sem fome.',
    options: [
      {
        title: 'Iogurte com fruta',
        totals: { energyKcal: 220, proteinG: 15, carbsG: 30, fatG: 4 },
        items: [
          { name: 'Iogurte natural sem lactose', grams: 170 },
          { name: 'Banana prata', grams: 80 },
          { name: 'Aveia em flocos', grams: 15 },
        ],
      },
    ],
  },
  {
    slot: 'LUNCH',
    guidance: 'Prato com arroz, feijão, proteína magra e salada à vontade.',
    options: [
      {
        title: 'Arroz, feijão e frango',
        totals: { energyKcal: 540, proteinG: 46, carbsG: 62, fatG: 11 },
        items: [
          { name: 'Arroz branco cozido', grams: 100 },
          { name: 'Feijão carioca cozido', grams: 86 },
          { name: 'Peito de frango grelhado', grams: 150 },
          { name: 'Salada de folhas com tomate', grams: 120 },
          { name: 'Azeite de oliva', grams: 5 },
        ],
      },
      {
        title: 'Arroz, lentilha e patinho',
        totals: { energyKcal: 560, proteinG: 44, carbsG: 60, fatG: 14 },
        items: [
          { name: 'Arroz branco cozido', grams: 100 },
          { name: 'Lentilha cozida', grams: 90 },
          { name: 'Patinho moído refogado', grams: 130 },
          { name: 'Abobrinha refogada', grams: 100 },
        ],
      },
    ],
  },
  {
    slot: 'AFTERNOON_SNACK',
    guidance: 'Proteína para fechar a meta do dia.',
    options: [
      {
        title: 'Sanduíche e whey',
        totals: { energyKcal: 330, proteinG: 33, carbsG: 32, fatG: 7 },
        items: [
          { name: 'Pão de forma integral', grams: 50, units: 2, unit: SLICE_UNIT },
          { name: 'Queijo minas frescal sem lactose', grams: 30 },
          { name: 'Whey protein isolado', grams: 30 },
          { name: 'Leite sem lactose', grams: 200 },
        ],
      },
    ],
  },
  {
    slot: 'DINNER',
    guidance: 'Refeição completa; nos dias antes de tiros e longão, mantenha o carboidrato.',
    options: [
      {
        title: 'Peixe com batata e legumes',
        totals: { energyKcal: 550, proteinG: 38, carbsG: 55, fatG: 18 },
        items: [
          { name: 'Tilápia assada', grams: 160 },
          { name: 'Batata inglesa cozida', grams: 200 },
          { name: 'Brócolis cozido', grams: 100 },
          { name: 'Azeite de oliva', grams: 8 },
        ],
      },
    ],
  },
];

const NUTRITION_LAST_7_DAYS = [
  { day: '2026-12-10', energyKcal: 1_910, proteinG: 121, meals: 5 },
  { day: '2026-12-11', energyKcal: 1_870, proteinG: 128, meals: 5 },
  { day: '2026-12-12', energyKcal: 2_240, proteinG: 104, meals: 4 },
  { day: '2026-12-13', energyKcal: 1_690, proteinG: 117, meals: 5 },
  { day: '2026-12-14', energyKcal: 1_930, proteinG: 126, meals: 5 },
  { day: '2026-12-15', energyKcal: 1_880, proteinG: 119, meals: 5 },
  { day: '2026-12-16', energyKcal: 1_120, proteinG: 64, meals: 3 },
];

const TODAY_LOGS: TodayFoodLog[] = [
  {
    meal: 'BREAKFAST',
    items: [
      { label: 'Pão de forma integral', grams: 50 },
      { label: 'Ovo mexido', grams: 100 },
      { label: 'Café com leite sem lactose', grams: 200 },
    ],
    totals: { energyKcal: 380, proteinG: 22, carbsG: 45, fatG: 12, fiberG: 3 },
  },
  {
    meal: 'MORNING_SNACK',
    items: [
      { label: 'Iogurte natural sem lactose', grams: 170 },
      { label: 'Banana', grams: 90 },
    ],
    totals: { energyKcal: 190, proteinG: 12, carbsG: 22, fatG: 6, fiberG: 2 },
  },
  {
    meal: 'LUNCH',
    items: [
      { label: 'Arroz branco', grams: 120 },
      { label: 'Feijão carioca', grams: 80 },
      { label: 'Peito de frango grelhado', grams: 100 },
      { label: 'Salada de folhas com azeite', grams: 60 },
    ],
    totals: { energyKcal: 550, proteinG: 30, carbsG: 60, fatG: 18, fiberG: 9 },
  },
];

const RACE_FUELING = {
  race: 'Meia Maratona da Cidade',
  raceDate: '2027-04-11',
  stage: 'INITIAL',
  targetsPerHour: { carbGPerHour: 45, fluidMlPerHour: 500, sodiumMgPerHour: 400 },
  ergogenics: [{ kind: 'CAFFEINE', dose: '3 mg/kg', timing: '60 min antes da largada' }],
  steps: [
    {
      phase: 'DAYS_BEFORE',
      when: '2 dias antes',
      instruction: 'Aumentar o carboidrato para 6 g/kg e reduzir fibras.',
    },
    {
      phase: 'RACE_MORNING',
      when: '3 h antes da largada',
      instruction: 'Pão de forma com mel, banana e café com leite sem lactose.',
    },
    {
      phase: 'DURING',
      when: 'A partir do km 6',
      instruction: 'Um gel de 25 g a cada 40 min com 150 ml de água.',
    },
    {
      phase: 'AFTER',
      when: 'Até 1 h depois',
      instruction: 'Refeição com carboidrato e 30 g de proteína.',
    },
  ],
  today: null,
};

export const REALISTIC_NUTRITION = {
  activePlan: {
    planId: '5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c10',
    version: 3,
    strategy: 'RECOMPOSITION',
    targets: { trainingDay: TRAINING_DAY_TARGETS, restDay: REST_DAY_TARGETS },
    restDayNote:
      'Nos dias sem treino, coma metade da porção de arroz, massa, batata, mandioca ou pão no almoço e no jantar. O resto do cardápio continua igual.',
    guidelines: [
      'Beba água ao longo do dia e leve uma garrafa para os treinos.',
      'Quando comer fora, monte o prato com uma proteína, uma porção de arroz ou massa e salada.',
      'Se pular uma refeição, siga a próxima como está no cardápio.',
    ],
    supplements: [{ name: 'Creatina', guidance: '3 g por dia, em qualquer horário.' }],
    freeMeals: FREE_MEALS,
    meals: NUTRITION_MEALS,
  },
  last7Days: NUTRITION_LAST_7_DAYS,
  today: nutritionToday({
    date: REALISTIC_LOCAL_TODAY,
    trainingDay: false,
    raceDay: null,
    plan: { trainingDay: TRAINING_DAY_TARGETS, restDay: REST_DAY_TARGETS },
    logs: TODAY_LOGS,
  }),
  raceFueling: RACE_FUELING,
  outlook: { weeks: 12, direction: 'LOSS', kg: { min: 1, max: 3 } } satisfies WeightOutlook,
};
