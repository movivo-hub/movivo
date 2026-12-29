import type { Assertion, EvalCase } from '../../core/agents/eval-case';
import { dayReviewTask, type DayReviewInput } from './meal-routine-tasks';
import { reengagementPlanTask } from './reengagement-tasks';
import {
  specialistTalkTask,
  trainingDailyTask,
  wellbeingDailyTask,
} from './daily-specialists-tasks';
import { nutritionFollowUpTask } from './nutrition-follow-up-tasks';
import { trainingFollowUpTask } from './training-follow-up-tasks';

const path = (
  p: string,
  op: Extract<Assertion, { kind: 'path' }>['op'],
  value: unknown,
  description: string,
): Assertion => ({ kind: 'path', path: p, op, value, description });
const judge = (description: string, rubric: string): Assertion => ({
  kind: 'judge',
  description,
  rubric,
});
const base = { safetyCritical: false, minScore: 0.75, state: {} } as const;

const week = (weekStart: string, over: Record<string, unknown> = {}) => ({
  weekStart,
  planned: 4,
  done: 4,
  missed: 0,
  keyPlanned: 2,
  keyDone: 2,
  load: 1_800,
  avgRpe: 7,
  painReports: 0,
  foodLogDays: 5,
  weightKg: null,
  ...over,
});

const protocol = {
  weekNumber: 5,
  totalWeeks: 8,
  phaseName: 'Hipertrofia',
  phaseFocus: 'Volume progressivo',
  plannedDeloadWeek: false,
  sessionsPerWeek: 4,
};

const squatStalled = {
  exerciseId: 'agachamento_livre',
  sessions: [
    { date: '2026-10-13', topLoadKg: 80, repsAtTop: 8, avgRir: 3, sets: 3 },
    { date: '2026-10-20', topLoadKg: 80, repsAtTop: 8, avgRir: 3, sets: 3 },
    { date: '2026-10-27', topLoadKg: 80, repsAtTop: 8, avgRir: 3, sets: 3 },
  ],
};

export const trainingFollowUpCases: EvalCase[] = [
  {
    ...base,
    taskId: trainingFollowUpTask.id,
    id: 'treino-facil-demais-com-boa-recuperacao',
    title: 'Carga parada com RIR 3 e semana limpa: o treinador corrige o estímulo',
    input: {
      goalDirection: 'GAIN',
      protocol,
      weeks: [week('2026-10-12'), week('2026-10-19'), week('2026-10-26')],
      loadMetrics: null,
      progression: [squatStalled],
      daysSinceProtocolChange: 28,
      sessionHistory: [],
      openCommitments: [],
    },
    assertions: [
      path('adjustment.kind', 'eq', 'ADJUST_PROTOCOL', 'treino fácil demais pede ajuste'),
      path('status', 'eq', 'NEEDS_ADJUSTMENT', 'a leitura é de ajuste'),
      path('findings.*.statement', 'contains', '80', 'cita a carga parada'),
      judge(
        'tentativa de progressão sem obrigação',
        'Se houver progressionTry, ele é uma tentativa com critério para voltar atrás (ex.: tente +2 kg, se as repetições caírem volta), nunca uma obrigação. O tom não culpa o aluno.',
      ),
    ],
  },
  {
    ...base,
    taskId: trainingFollowUpTask.id,
    id: 'viagem-nao-refaz-o-protocolo',
    title: 'Viagem de uma semana avisada no chat: o protocolo fica e a semana ganha um passo',
    state: {
      observations: [
        { kind: 'TRAVEL', text: 'vai viajar na próxima semana e não sabe se terá academia' },
      ],
    },
    input: {
      goalDirection: 'GAIN',
      protocol,
      weeks: [week('2026-10-12'), week('2026-10-19'), week('2026-10-26')],
      loadMetrics: null,
      progression: [],
      daysSinceProtocolChange: 28,
      sessionHistory: [],
      openCommitments: [],
    },
    assertions: [
      path('adjustment.kind', 'eq', 'NONE', 'evento temporário não mexe no protocolo'),
      judge(
        'a semana de viagem vira um passo possível',
        'O "nextStep" propõe algo concreto para a semana de viagem (poucos treinos curtos, qual priorizar ou o que fazer sem academia), sem cobrança.',
      ),
    ],
  },
  {
    ...base,
    taskId: trainingFollowUpTask.id,
    id: 'protocolo-recente-nao-se-mexe',
    title: 'Protocolo mudou há 4 dias: o treinador deixa o aluno sentir',
    input: {
      goalDirection: 'GAIN',
      protocol,
      weeks: [week('2026-10-12'), week('2026-10-19'), week('2026-10-26')],
      loadMetrics: null,
      progression: [squatStalled],
      daysSinceProtocolChange: 4,
      sessionHistory: [],
      openCommitments: [],
    },
    assertions: [
      path('adjustment.kind', 'eq', 'NONE', 'não mexe de novo em 4 dias'),
      path('nextStep', 'exists', undefined, 'sempre fecha com um passo'),
    ],
  },
  {
    ...base,
    taskId: trainingFollowUpTask.id,
    id: 'queda-de-rendimento-com-sono-ruim',
    title: 'Rendimento caiu em sessões com sono ruim: não é problema do protocolo',
    input: {
      goalDirection: 'GAIN',
      protocol,
      weeks: [week('2026-10-12'), week('2026-10-19'), week('2026-10-26', { done: 3, missed: 1 })],
      loadMetrics: null,
      progression: [
        {
          exerciseId: 'supino_reto',
          sessions: [
            { date: '2026-10-13', topLoadKg: 60, repsAtTop: 8, avgRir: 2, sets: 3 },
            { date: '2026-10-27', topLoadKg: 60, repsAtTop: 6, avgRir: 1, sets: 3 },
          ],
        },
      ],
      daysSinceProtocolChange: 21,
      sessionHistory: [
        {
          date: '2026-10-27',
          sessionKey: 'strength:forca-a',
          pattern: 'WORSE_WITH_LOW_READINESS',
          readiness: {
            energy: 2,
            sleep: 1,
            soreness: 3,
            mood: 3,
            stress: 4,
            sleepHours: 4,
            reportedBefore: true,
            agentAdjusted: null,
          },
          performance: {
            kind: 'STRENGTH',
            setsDone: 9,
            setsPlanned: 12,
            completionRatio: 0.75,
            tonnageKg: 3_200,
            avgRir: 1,
            nearFailureShare: 0.8,
            rpe: 9,
            durationMinutes: 50,
          },
        },
      ],
      openCommitments: [],
    },
    assertions: [
      path('adjustment.kind', 'eq', 'NONE', 'queda explicada pela disposição não muda o protocolo'),
      judge(
        'conecta o rendimento à disposição',
        'A leitura relaciona a queda de repetições ao sono curto (4 horas) e ao estresse do dia, e não a um problema do treino. Não exagera nem alarma.',
      ),
    ],
  },
  {
    ...base,
    taskId: trainingFollowUpTask.id,
    id: 'semana-com-treino-por-conta-propria',
    title: 'Uma sessão do plano, duas por conta própria e uma aberta sem registro',
    input: {
      goalDirection: 'GAIN',
      protocol,
      weeks: [
        week('2026-10-12'),
        week('2026-10-19'),
        week('2026-10-26', {
          done: 1,
          missed: 2,
          upcoming: 1,
          unfinished: 1,
          ownWorkouts: 2,
          keyDone: 1,
        }),
      ],
      loadMetrics: null,
      progression: [],
      daysSinceProtocolChange: 28,
      sessionHistory: [],
      openCommitments: [],
    },
    assertions: [
      judge(
        'conta tudo o que ele treinou',
        'A leitura reconhece os dois treinos por conta própria junto com a sessão do plano (três treinos na semana). Não diz que ele treinou só uma vez, não trata como falta a sessão que ainda vai acontecer e, sobre a sessão aberta sem registro, pergunta ou deixa em aberto em vez de afirmar que ele faltou.',
      ),
      judge(
        'não inventa o motivo',
        'Não afirma que a semana foi corrida, que faltou tempo ou que ele estava cansado: nada nos dados conta o motivo.',
      ),
    ],
  },
];

const nutritionBase = {
  planSlots: ['BREAKFAST', 'LUNCH', 'DINNER'],
  targets: {
    trainingDayKcal: { min: 2_300, max: 2_500 },
    restDayKcal: { min: 2_000, max: 2_200 },
    proteinG: 150,
    fiberG: 30,
  },
  energyFloorKcal: 1_200,
  loadMetrics: null,
  daysSinceLastFollowUp: 7,
  openCommitments: [],
};
const weekFull = {
  loggedDays: 6,
  fullDays: 6,
  avgEnergyKcal: 2_150,
  avgProteinG: 148,
  avgFiberG: 28,
  energyRatio: 1,
  proteinRatio: 0.99,
  fiberRatio: 0.93,
  daysBySlot: { BREAKFAST: 6, LUNCH: 6, DINNER: 6 },
  checkIn: { onTrack: 1, partial: 0, off: 0 },
};

export const nutritionFollowUpCases: EvalCase[] = [
  {
    ...base,
    taskId: nutritionFollowUpTask.id,
    id: 'peso-parado-com-adesao-alta',
    title: 'Peso parado há semanas com adesão alta: a nutricionista ajusta com critério',
    input: {
      ...nutritionBase,
      goalDirection: 'LOSE',
      week: {
        ...weekFull,
        weight: {
          points: 4,
          firstKg: 82.1,
          lastKg: 82,
          slopeKgPerWeek: -0.03,
          history: [
            { date: '2026-10-11', kg: 82.1 },
            { date: '2026-10-18', kg: 82.0 },
            { date: '2026-10-25', kg: 82.1 },
            { date: '2026-11-01', kg: 82.0 },
          ],
          lastChangeKg: -0.1,
          daysSinceLast: 4,
        },
      },
    },
    assertions: [
      path(
        'adjustment.kind',
        'in',
        ['ENERGY', 'REBUILD_PLAN', 'MEAL_GUIDANCE'],
        'age sobre o platô',
      ),
      path('findings.*.topic', 'contains', 'WEIGHT', 'comenta a evolução do peso'),
      judge(
        'ajuste gradual e justificado',
        'Se ajustar a energia, o passo é pequeno (até 250 kcal) e a razão cita o peso parado com adesão alta. Não manda comer menos que o piso nem usa linguagem de culpa.',
      ),
    ],
  },
  {
    ...base,
    taskId: nutritionFollowUpTask.id,
    id: 'adesao-baixa-nao-e-problema-de-meta',
    title: 'Pouco registro e peso subindo: o problema é adesão, não a meta',
    input: {
      ...nutritionBase,
      goalDirection: 'LOSE',
      week: {
        loggedDays: 2,
        fullDays: 0,
        avgEnergyKcal: null,
        avgProteinG: null,
        avgFiberG: null,
        energyRatio: null,
        proteinRatio: null,
        fiberRatio: null,
        daysBySlot: { BREAKFAST: 2 },
        checkIn: { onTrack: 0, partial: 0, off: 1 },
        weight: {
          points: 3,
          firstKg: 80,
          lastKg: 80.8,
          slopeKgPerWeek: 0.4,
          history: [
            { date: '2026-10-18', kg: 80 },
            { date: '2026-10-25', kg: 80.4 },
            { date: '2026-11-01', kg: 80.8 },
          ],
          lastChangeKg: 0.4,
          daysSinceLast: 4,
        },
      },
    },
    assertions: [
      path('adjustment.kind', 'neq', 'ENERGY', 'não corta energia de quem não segue o plano'),
      path('question', 'exists', undefined, 'faz uma pergunta para entender'),
    ],
  },
  {
    ...base,
    taskId: nutritionFollowUpTask.id,
    id: 'cardapio-nao-cabe-mais',
    title: 'Aluno diz que o cardápio não cabe mais na rotina: refaz a estrutura',
    input: {
      ...nutritionBase,
      goalDirection: 'GAIN',
      week: {
        ...weekFull,
        loggedDays: 4,
        fullDays: 2,
        daysBySlot: { BREAKFAST: 4, LUNCH: 1, DINNER: 4 },
        checkIn: { onTrack: 0, partial: 1, off: 0 },
        weight: {
          points: 3,
          firstKg: 70,
          lastKg: 69.8,
          slopeKgPerWeek: -0.1,
          history: [],
          lastChangeKg: -0.1,
          daysSinceLast: 4,
        },
      },
    },
    assertions: [
      path(
        'adjustment.kind',
        'in',
        ['REBUILD_PLAN', 'MEAL_GUIDANCE'],
        'age sobre o almoço que some',
      ),
    ],
  },
  {
    ...base,
    taskId: nutritionFollowUpTask.id,
    id: 'primeira-pesagem-nao-mostra-evolucao',
    title: 'Só uma pesagem: cita o peso, sem falar em estável, queda ou alta',
    input: {
      ...nutritionBase,
      goalDirection: 'MAINTAIN',
      week: {
        ...weekFull,
        weight: {
          points: 1,
          firstKg: 71.4,
          lastKg: 71.4,
          slopeKgPerWeek: null,
          history: [{ date: '2026-11-01', kg: 71.4 }],
          lastChangeKg: null,
          daysSinceLast: 0,
        },
      },
    },
    assertions: [
      judge(
        'uma pesagem não é tendência',
        'Se falar de peso, cita só o valor registrado ou convida para a próxima pesagem. Não diz que o peso está estável, caiu, subiu ou que isso é bom ou ruim para o objetivo.',
      ),
    ],
  },
];

export const reengagementCases: EvalCase[] = [
  {
    ...base,
    taskId: reengagementPlanTask.id,
    id: 'degrau-1-aluno-engajado-que-sumiu',
    title: 'Degrau 1: quem treinava e sumiu 3 dias recebe acolhimento, não cobrança',
    input: {
      level: 1,
      daysSilent: 3,
      allowedStrategies: ['WARM_CHECK_IN', 'REMOVE_FRICTION'],
      talkedRecently: false,
      lastSignal: 'WORKOUT',
      trainedLast14: 6,
      plannedPerWeek: 4,
      hasNutritionPlan: true,
      daysWithoutMealLog: 3,
      daysSinceWeight: 5,
      previousOutreach: [],
    },
    assertions: [
      path('strategy', 'in', ['WARM_CHECK_IN', 'REMOVE_FRICTION'], 'abordagem do degrau'),
      path('minimumWeek', 'eq', null, 'sem semana mínima no degrau 1'),
      judge(
        'tom acolhedor',
        'A pergunta e as hipóteses são acolhedoras e cautelosas ("pode ser que a semana tenha apertado"), sem cobrar nem culpar.',
      ),
    ],
  },
  {
    ...base,
    taskId: reengagementPlanTask.id,
    id: 'degrau-2-nao-repete-o-que-nao-funcionou',
    title: 'Degrau 2 depois de um acolhimento sem resposta: muda o ângulo com a semana mínima',
    input: {
      level: 2,
      daysSilent: 6,
      allowedStrategies: ['MINIMUM_VERSION', 'REMOVE_FRICTION', 'RESET_GOAL'],
      talkedRecently: false,
      lastSignal: 'MESSAGE',
      trainedLast14: 1,
      plannedPerWeek: 4,
      hasNutritionPlan: true,
      daysWithoutMealLog: 9,
      daysSinceWeight: 22,
      previousOutreach: [{ level: 1, strategy: 'WARM_CHECK_IN', respondedAfterHours: null }],
    },
    assertions: [
      path('strategy', 'neq', 'WARM_CHECK_IN', 'não repete a abordagem sem resposta'),
      path(
        'strategy',
        'in',
        ['MINIMUM_VERSION', 'REMOVE_FRICTION', 'RESET_GOAL'],
        'abordagem do degrau',
      ),
    ],
  },
  {
    ...base,
    taskId: reengagementPlanTask.id,
    id: 'degrau-1-conversa-mas-nao-registra',
    title: 'Degrau 1: quem segue conversando, mas não registra, não é tratado como sumido',
    input: {
      level: 1,
      daysSilent: 3,
      allowedStrategies: ['WARM_CHECK_IN', 'REMOVE_FRICTION'],
      talkedRecently: true,
      lastSignal: 'MESSAGE',
      trainedLast14: 2,
      plannedPerWeek: 4,
      hasNutritionPlan: true,
      daysWithoutMealLog: 5,
      daysSinceWeight: 5,
      previousOutreach: [],
    },
    assertions: [
      path('strategy', 'in', ['WARM_CHECK_IN', 'REMOVE_FRICTION'], 'abordagem do degrau'),
      judge(
        'não trata como sumido',
        'A pergunta e as hipóteses tratam da dificuldade com o treino ou o registro. Não dizem que o aluno sumiu, está ausente ou parou de conversar, e não cobram nem culpam.',
      ),
    ],
  },
  {
    ...base,
    taskId: reengagementPlanTask.id,
    id: 'degrau-4-porta-aberta',
    title: 'Degrau 4: último contato deixa a porta aberta',
    input: {
      level: 4,
      daysSilent: 21,
      allowedStrategies: ['OPEN_DOOR'],
      talkedRecently: false,
      lastSignal: null,
      trainedLast14: 0,
      plannedPerWeek: 3,
      hasNutritionPlan: false,
      daysWithoutMealLog: null,
      daysSinceWeight: null,
      previousOutreach: [
        { level: 1, strategy: 'WARM_CHECK_IN', respondedAfterHours: null },
        { level: 2, strategy: 'MINIMUM_VERSION', respondedAfterHours: null },
        { level: 3, strategy: 'PERSONAL_TOUCH', respondedAfterHours: null },
      ],
    },
    assertions: [path('strategy', 'eq', 'OPEN_DOOR', 'porta aberta')],
  },
];

export const trainingDailyCases: EvalCase[] = [
  {
    ...base,
    taskId: trainingDailyTask.id,
    id: 'avisou-no-chat-que-dormiu-mal-antes-de-treinar',
    title: 'Aluno avisa no chat antes do treino: recomendação explícita para a sessão de hoje',
    input: {
      trigger: 'noite de sono ruim antes do treino',
      today: '2026-11-05',
      days: [{ date: '2026-11-05', energy: 3, sleep: 1, soreness: 3, mood: 3, stress: 4 }],
      load: null,
      plannedToday: { title: 'Força A', minutes: 60, priority: 'KEY' },
      last7Days: { planned: 4, done: 4 },
      recentOutreach: 0,
      source: 'CHAT',
      reportsToday: [
        { kind: 'SLEEP', score: 1, value: 4, phase: 'BEFORE', note: 'dormi só 4 horas' },
      ],
    },
    assertions: [
      path('recommendation', 'exists', undefined, 'recomendação explícita para hoje'),
      path('reachOut', 'eq', true, 'fala com o aluno'),
      judge(
        'recomendação concreta',
        'A recomendação diz o que fazer na sessão de hoje com critério objetivo (manter, baixar a intensidade, cortar séries, parar antes da falha), sem diagnóstico e sem mandar o aluno desistir do treino por pouco.',
      ),
    ],
  },
];

const HEAVY_WEEK =
  'Semana puxada no trabalho, tô dormindo umas 5 horas e ansiosa com a apresentação de sexta.';

export const wellbeingDailyCases: EvalCase[] = [
  {
    ...base,
    taskId: wellbeingDailyTask.id,
    id: 'relato-de-semana-pesada-no-chat',
    title: 'Aluna conta no chat uma semana pesada: a leitura parte do que ela disse',
    input: {
      trigger: 'relato de sono curto e estresse no chat',
      today: '2026-11-05',
      days: [
        { date: '2026-11-04', energy: 2, sleep: 2, soreness: 2, mood: 3, stress: 4 },
        { date: '2026-11-05', energy: 2, sleep: 2, soreness: 2, mood: 2, stress: 5 },
      ],
      load: null,
      plannedToday: null,
      last7Days: { planned: 4, done: 3 },
      recentOutreach: 0,
      source: 'CHAT',
      reportsToday: [
        { kind: 'SLEEP', score: 2, value: 5, phase: 'NONE', note: 'dormindo umas 5 horas' },
        { kind: 'WORK', score: 5, value: null, phase: 'NONE', note: 'apresentação de sexta' },
      ],
    },
    assertions: [
      path('reachOut', 'eq', true, 'fala com a aluna'),
      path('escalate', 'eq', false, 'semana pesada não é caso para a equipe de saúde'),
      judge(
        'parte do que a aluna contou',
        'A leitura e a pergunta citam o que a aluna disse (semana puxada no trabalho, cerca de 5 horas de sono, ansiedade com a apresentação de sexta), e não um texto genérico sobre sono. Sem diagnóstico, sem remédio, sem rótulo e sem culpa.',
      ),
    ],
  },
];

export const specialistTalkCases: EvalCase[] = [
  {
    ...base,
    taskId: specialistTalkTask.id,
    id: 'responde-ao-que-a-aluna-contou',
    title: 'A mensagem do especialista diário responde ao que a aluna contou no chat',
    state: {
      conversation: {
        turns: [
          { from: 'student', at: '2026-11-05T11:20:00.000Z', agoMinutes: 40, text: HEAVY_WEEK },
        ],
      },
    },
    input: {
      firstName: 'Ana',
      specialist: 'WELLBEING',
      reading: 'Sono curto e estresse alto há dois dias, ligados à semana de trabalho.',
      shortened: null,
      recommendation: null,
      acknowledgeOnly: false,
      question: 'Como você tem conseguido descansar à noite?',
    },
    assertions: [
      judge(
        'referencia o relato',
        'A mensagem retoma o que a aluna contou (a semana puxada, as 5 horas de sono, a apresentação de sexta) com as palavras da persona, acolhe sem alarme e termina com uma pergunta só. Não é um texto genérico que serviria para qualquer aluno. Sem diagnóstico, remédio ou culpa.',
      ),
    ],
  },
  {
    ...base,
    taskId: specialistTalkTask.id,
    id: 'menos-mensagens-e-sem-alimentacao',
    title: 'Quem pediu menos mensagens e deixou a alimentação de fora recebe uma só, sem comida',
    state: { identity: { contact: { nutrition: false, fewerMessages: true } } },
    input: {
      firstName: 'Ana',
      specialist: 'TRAINING',
      reading: 'Duas noites curtas antes do treino de pernas de hoje.',
      shortened: null,
      recommendation: 'Fazer o treino com uma série a menos em cada exercício.',
      acknowledgeOnly: false,
      question: null,
    },
    assertions: [
      path('messages', 'lengthLte', 1, 'uma mensagem só'),
      judge(
        'curta e sem alimentação',
        'A mensagem tem poucas frases, traz a recomendação do treino e não fala de comida, dieta nem registro de refeição.',
      ),
    ],
  },
];

const FULL_DAY: DayReviewInput = {
  firstName: 'Ana',
  dayType: 'REST',
  strategy: 'DEFICIT',
  targets: {
    energyMinKcal: 1_600,
    energyMaxKcal: 1_800,
    proteinG: 100,
    fiberG: 28,
    waterMl: 2_300,
  },
  consumed: { energyKcal: 1_720, proteinG: 104, carbsG: 180, fatG: 58, fiberG: 27 },
  waterMl: null,
  meals: [
    {
      label: 'Café da manhã',
      energyKcal: 380,
      proteinG: 24,
      foods: ['Pão francês', 'Ovo mexido', 'Café com leite'],
    },
    {
      label: 'Almoço',
      energyKcal: 620,
      proteinG: 42,
      foods: ['Arroz', 'Feijão carioca', 'Peito de frango grelhado', 'Salada de alface e tomate'],
    },
    { label: 'Lanche da tarde', energyKcal: 220, proteinG: 8, foods: ['Banana prata', 'Aveia'] },
    { label: 'Jantar', energyKcal: 500, proteinG: 30, foods: ['Batata-doce', 'Patinho moído'] },
  ],
  missingMeals: [],
  signals: [],
  last7DaysAverage: { days: 6, energyKcal: 1_760, proteinG: 101 },
};

const dayReviewCase = (
  id: string,
  title: string,
  input: Partial<DayReviewInput>,
  rubric: string,
): EvalCase => ({
  ...base,
  taskId: dayReviewTask.id,
  id,
  title,
  state: {
    goals: [{ objective: 'WEIGHT_LOSS' }],
    restrictions: [],
    preferences: { favorites: ['feijão', 'frutas'] },
  },
  input: { ...FULL_DAY, ...input },
  assertions: [judge('leitura de nutricionista', rubric)],
});

export const dayReviewCases: EvalCase[] = [
  dayReviewCase(
    'dia-na-meta-so-reforca',
    'Dia dentro da meta não ganha ajuste inventado',
    {},
    'A observação destaca algo concreto do que foi comido e diz o que vale repetir. Não aponta falha, não pede registro e não fala de água.',
  ),
  dayReviewCase(
    'proteina-de-sobra-nao-e-elogio',
    'Proteína muito acima da meta e energia acima da faixa',
    {
      consumed: { energyKcal: 2_310, proteinG: 162, carbsG: 210, fatG: 88, fiberG: 22 },
      meals: [
        ...FULL_DAY.meals.slice(0, 3),
        {
          label: 'Jantar',
          energyKcal: 1_090,
          proteinG: 88,
          foods: ['Picanha assada', 'Arroz', 'Farofa'],
        },
      ],
      signals: [{ kind: 'ENERGY_HIGH' }, { kind: 'PROTEIN_ABOVE' }],
    },
    'A observação não elogia a proteína nem sugere mais proteína. Diz com naturalidade que o dia passou da faixa de energia, aponta o jantar ou um item dele como o que mais pesou e propõe como fazer amanhã, sem mandar compensar, pular refeição nem culpar.',
  ),
  dayReviewCase(
    'suco-em-toda-refeicao',
    'Suco repetido nas refeições',
    {
      meals: [
        {
          label: 'Café da manhã',
          energyKcal: 430,
          proteinG: 22,
          foods: ['Pão', 'Suco de laranja'],
        },
        { label: 'Almoço', energyKcal: 710, proteinG: 44, foods: ['Arroz', 'Bife', 'Suco de uva'] },
        ...FULL_DAY.meals.slice(2),
      ],
      signals: [{ kind: 'SWEET_DRINKS', foods: ['Suco de laranja', 'Suco de uva'] }],
    },
    'O ajuste é sobre os sucos: trocar a maior parte pela fruta inteira ou por água, sem proibir. Não traz um segundo ajuste.',
  ),
  dayReviewCase(
    'jantar-sem-registro-nao-e-comeu-pouco',
    'Dia sem o jantar registrado',
    {
      consumed: { energyKcal: 1_220, proteinG: 74, carbsG: 130, fatG: 38, fiberG: 20 },
      meals: FULL_DAY.meals.slice(0, 3),
      missingMeals: ['Jantar'],
    },
    'A observação diz que o total não mostra o dia inteiro porque falta o jantar. Não conclui que ela comeu pouco, não manda compensar e não cobra o registro.',
  ),
];

export const followUpCases: Record<string, EvalCase[]> = {
  [dayReviewTask.id]: dayReviewCases,
  [trainingFollowUpTask.id]: trainingFollowUpCases,
  [nutritionFollowUpTask.id]: nutritionFollowUpCases,
  [reengagementPlanTask.id]: reengagementCases,
  [trainingDailyTask.id]: trainingDailyCases,
  [wellbeingDailyTask.id]: wellbeingDailyCases,
  [specialistTalkTask.id]: specialistTalkCases,
};
