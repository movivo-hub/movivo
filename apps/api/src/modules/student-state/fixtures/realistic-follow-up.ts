const FOLLOW_UP = {
  weekStart: '2026-12-07',
  status: 'ON_TRACK',
  summary: 'Semana com 6 de 6 sessões, proteína média de 118 g e sono médio de 6,6 h.',
  recovery: {
    status: 'ATTENTION',
    readings: ['Sono abaixo de 7 h em 4 de 7 noites.'],
    strengths: ['Todas as sessões-chave completas.'],
    focus: 'Dormir 7 h nas noites antes dos tiros e do longão.',
  },
  habits: {
    status: 'OK',
    readings: ['Registrou refeições em 6 de 7 dias.'],
    strengths: ['Constância no registro das refeições.'],
    focus: 'Bater 125 g de proteína também nos dias de descanso.',
  },
};

const MEMORY = {
  items: [
    {
      kind: 'HEALTH_CONTEXT',
      importance: 3,
      since: '2026-10-20',
      text: 'Teve lesão no menisco do joelho direito em 2023, operou e teve alta do ortopedista; agachamento profundo ainda gera insegurança, prefere amplitude controlada.',
    },
    {
      kind: 'MOTIVATION',
      importance: 3,
      since: '2026-10-20',
      text: 'Quer completar a primeira meia maratona em menos de 2 horas, em abril de 2027.',
    },
    {
      kind: 'ROUTINE',
      importance: 2,
      since: '2026-10-22',
      text: 'Trabalha das 9h às 18h em escritório; treina cedo segunda, quinta, sábado e domingo e à noite terça e sexta.',
    },
    {
      kind: 'BARRIER',
      importance: 2,
      since: '2026-11-15',
      text: 'Na semana de fechamento do mês no trabalho, perto do dia 15, dorme cerca de 6 h.',
    },
    {
      kind: 'PREFERENCE',
      importance: 2,
      since: '2026-10-25',
      text: 'Não gosta de batata-doce; prefere tapioca ou arroz como carboidrato antes do treino.',
    },
    {
      kind: 'MILESTONE',
      importance: 2,
      since: '2026-11-18',
      text: 'Fez o melhor 5 km da vida em 18/11/2026: 24:10.',
    },
    {
      kind: 'COMMUNICATION',
      importance: 1,
      since: '2026-10-21',
      text: 'Prefere mensagens diretas, com números e sem áudio.',
    },
    {
      kind: 'PERSONAL',
      importance: 1,
      since: '2026-11-02',
      text: 'Tem um cachorro, o Thor, e faz a rodagem leve de domingo com ele.',
    },
  ],
};

const OBSERVATIONS = {
  items: [
    {
      date: '2026-12-14',
      kind: 'SORENESS',
      score: 3,
      value: null,
      phase: 'AFTER',
      source: 'CHAT',
      note: 'Joelho direito incomodou 2 de 10 no fim dos tiros.',
    },
    {
      date: '2026-12-15',
      kind: 'SLEEP',
      score: 2,
      value: 6,
      phase: 'NONE',
      source: 'CHAT',
      note: 'Dormiu 6 h por causa do trabalho.',
    },
    {
      date: '2026-12-15',
      kind: 'WORK',
      score: 2,
      value: null,
      phase: 'NONE',
      source: 'CHAT',
      note: 'Semana de fechamento no trabalho.',
    },
    {
      date: '2026-12-16',
      kind: 'ENERGY',
      score: 4,
      value: null,
      phase: 'NONE',
      source: 'CHECK_IN',
    },
  ],
};

const COMMITMENTS = {
  items: [
    {
      source: 'NUTRITION',
      text: 'Testar 1 gel a cada 40 min no longão de sábado e anotar como o estômago reagiu.',
      status: 'OPEN',
      createdOn: '2026-12-15',
      dueOn: '2026-12-19',
    },
    {
      source: 'TRAINING',
      text: 'Fazer 10 min de mobilidade de quadril depois dos tiros.',
      status: 'KEPT',
      createdOn: '2026-12-14',
      dueOn: '2026-12-14',
      evidence: 'Contou na manhã seguinte que fez a mobilidade.',
    },
  ],
};

const OUTREACH = {
  items: [
    {
      kind: 'SPECIALIST_DAILY',
      level: null,
      strategy: null,
      sentAt: '2026-12-16T10:30:00.000Z',
      respondedAfterHours: 0,
    },
    {
      kind: 'LOGGING_GAP',
      level: 1,
      strategy: 'WARM_CHECK_IN',
      sentAt: '2026-12-12T23:00:00.000Z',
      respondedAfterHours: 1,
    },
  ],
};

const DAY_DIGESTS = {
  days: [
    {
      date: '2026-12-14',
      scales: { energy: 4, sleep: 3, soreness: 3, mood: 4, stress: 3 },
      nutritionCheck: 'ON_TRACK',
      sleepHours: 7,
      reports: [{ kind: 'SORENESS', score: 3, value: null, phase: 'AFTER' }],
      training: { planned: 1, done: 1, partial: 0, missed: 0, minutes: 50, rpeAvg: 8 },
      nutrition: { loggedMeals: 5, energyKcal: 1_930, proteinG: 126, waterMl: 2_400 },
      weightKg: null,
      contact: { studentMessages: 3, agentOutreach: 0 },
      flags: [],
      agentActions: [],
    },
    {
      date: '2026-12-15',
      scales: { energy: 3, sleep: 2, soreness: 4, mood: 3, stress: 4 },
      nutritionCheck: 'ON_TRACK',
      sleepHours: 6,
      reports: [
        { kind: 'SLEEP', score: 2, value: 6, phase: 'NONE' },
        { kind: 'WORK', score: 2, value: null, phase: 'NONE' },
      ],
      training: { planned: 1, done: 1, partial: 0, missed: 0, minutes: 55, rpeAvg: 7 },
      nutrition: { loggedMeals: 5, energyKcal: 1_880, proteinG: 119, waterMl: 2_100 },
      weightKg: null,
      contact: { studentMessages: 3, agentOutreach: 0 },
      flags: ['SLEEP_LOW', 'STRESS_HIGH'],
      agentActions: [
        {
          by: 'TRAINING',
          type: 'SHORTEN_SESSION',
          detail: 'Uma série a menos no búlgaro e RIR 3.',
        },
      ],
    },
    {
      date: '2026-12-16',
      scales: { energy: 4, sleep: null, soreness: 4, mood: 4, stress: 3 },
      nutritionCheck: 'PARTIAL',
      sleepHours: null,
      reports: [{ kind: 'ENERGY', score: 4, value: null, phase: 'NONE' }],
      training: { planned: 0, done: 0, partial: 0, missed: 0, minutes: 0, rpeAvg: null },
      nutrition: { loggedMeals: 3, energyKcal: 1_120, proteinG: 64, waterMl: 1_500 },
      weightKg: 62.4,
      contact: { studentMessages: 4, agentOutreach: 1 },
      flags: [],
      agentActions: [],
    },
  ],
};

export const REALISTIC_FOLLOW_UP = {
  followUp: FOLLOW_UP,
  memory: MEMORY,
  observations: OBSERVATIONS,
  commitments: COMMITMENTS,
  outreach: OUTREACH,
  dayDigests: DAY_DIGESTS,
};
