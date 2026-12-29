import { z } from 'zod';

import {
  coachedModalitySchema,
  daySlotSchema,
  declaredGoalKindSchema,
  experienceLevelSchema,
  GOAL_MODALITY,
  trainingVenueSchema,
  VENUES_BY_MODALITY,
  weekdaySchema,
} from '@movivo/shared';

import { defineAgentTask, type Validator, type Violation } from '../../core/agents/agent-task';
import type { Assertion, EvalCase } from '../../core/agents/eval-case';
import { fold, outputLanguageViolations } from '../planning/tasks/common';

export const SCHEDULE_REQUEST_DECISIONS = [
  'MOVE_THIS_WEEK',
  'ADD_THIS_WEEK',
  'FREE_ACTIVITY',
  'CHANGE_ROUTINE',
  'CLARIFY',
  'DECLINE',
] as const;

export const scheduleRequestInputSchema = z.object({
  message: z.string().trim().min(1).max(4_000),
  request: z.enum(['MOVE', 'EXTRA_THIS_WEEK', 'ROUTINE_CHANGE']),
  clarificationsAsked: z.number().int().min(0).default(0),
  today: z.iso.date(),
  todayWeekday: weekdaySchema,
  week: z
    .array(
      z.object({
        key: z.string().max(24),
        date: z.iso.date(),
        weekday: weekdaySchema,
        title: z.string().max(120),
        modality: z.string().max(16),
        status: z.string().max(16),
      }),
    )
    .max(21),
  freeDays: z.array(z.object({ date: z.iso.date(), weekday: weekdaySchema })).max(7),
  planSessions: z
    .array(
      z.object({
        key: z.string().max(24),
        title: z.string().max(120),
        modality: z.string().max(16),
        priority: z.string().max(16),
        estimatedMinutes: z.number().int(),
        weeklyFrequency: z.number().int(),
        intense: z.boolean(),
      }),
    )
    .max(20),
  extraSessionsThisWeek: z.number().int().min(0),
  availability: z
    .object({
      windows: z
        .array(z.object({ weekday: weekdaySchema, slot: daySlotSchema, maxMinutes: z.number() }))
        .max(21),
      maxSessionsPerWeek: z.number().int(),
    })
    .nullable(),
  modalities: z.array(
    z.object({
      modality: z.string().max(16),
      level: z.string().max(16),
      venue: trainingVenueSchema.optional(),
    }),
  ),
  currentGoal: declaredGoalKindSchema.nullable(),
});
export type ScheduleRequestInput = z.infer<typeof scheduleRequestInputSchema>;

export const scheduleRequestOutputSchema = z.object({
  decision: z.enum(SCHEDULE_REQUEST_DECISIONS),
  move: z
    .object({
      planSessionKey: z.string().min(1).max(24),
      fromDate: z.iso.date(),
      toDate: z.iso.date(),
    })
    .nullable()
    .default(null),
  add: z.object({ planSessionKey: z.string().min(1).max(24), date: z.iso.date() }).nullable(),
  routine: z
    .object({
      weekdays: z.array(weekdaySchema).max(7),
      sessionMinutes: z.number().int().min(10).max(240).nullable(),
      daysPerWeek: z.number().int().min(1).max(7).nullable(),
      slot: daySlotSchema.nullable(),
      addModality: z
        .object({ modality: coachedModalitySchema, level: experienceLevelSchema })
        .nullable(),
      removeModalities: z.array(coachedModalitySchema).max(2).default([]),
      goal: declaredGoalKindSchema.nullable().default(null),
      venues: z
        .array(z.object({ modality: coachedModalitySchema, venue: trainingVenueSchema }))
        .max(3)
        .default([]),
      training: z.string().trim().min(5).max(300).nullable().default(null),
      instruction: z.string().trim().min(10).max(400),
    })
    .nullable(),
  reply: z.string().trim().min(1).max(1_200),
  rationale: z.string().trim().min(5).max(300),
});
export type ScheduleRequestOutput = z.infer<typeof scheduleRequestOutputSchema>;

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function mondayOfIso(iso: string): string {
  const dow = new Date(`${iso}T00:00:00.000Z`).getUTCDay();
  return addDaysIso(iso, -((dow + 6) % 7));
}

const PROMISES_A_PERSON = [
  /\b(levar|leva|passar|encaminh\w*)\b[^.?!]{0,40}\b(profissional|professor|cref|equipe|personal)\b/,
  /\b(profissional|professor|cref|equipe)\b[^.?!]{0,30}\b(avali|revis|analis|aprov)\w*/,
];

export const scheduleRequestValidators: Validator<ScheduleRequestInput, ScheduleRequestOutput>[] = [
  (input, output) => {
    const violations: Violation[] = [];
    if (output.decision === 'MOVE_THIS_WEEK') {
      const move = output.move;
      if (!move) {
        violations.push({ path: 'move', message: 'MOVE_THIS_WEEK precisa de "move"' });
      } else {
        const sunday = addDaysIso(mondayOfIso(input.today), 6);
        const planned = input.week.some(
          (s) =>
            s.key === move.planSessionKey &&
            s.date === move.fromDate &&
            s.status === 'PLANNED' &&
            s.date >= input.today,
        );
        if (!planned) {
          violations.push({
            path: 'move',
            message:
              'use a "key" e a "date" de um treino de "week" com status PLANNED, de hoje em diante',
          });
        }
        if (move.toDate < input.today || move.toDate > sunday || move.toDate === move.fromDate) {
          violations.push({
            path: 'move.toDate',
            message: `o dia novo é outro dia entre ${input.today} e ${sunday}`,
          });
        }
      }
    }
    if (output.decision === 'CLARIFY' && input.clarificationsAsked >= 2) {
      violations.push({
        path: 'decision',
        message:
          'você já perguntou duas vezes: não pergunte de novo. Decida com o que o aluno disse ou explique o que dá para fazer (DECLINE ou FREE_ACTIVITY)',
      });
    }
    if (output.decision === 'ADD_THIS_WEEK') {
      if (!output.add) {
        violations.push({ path: 'add', message: 'ADD_THIS_WEEK precisa de "add"' });
      } else {
        if (!input.planSessions.some((s) => s.key === output.add?.planSessionKey)) {
          violations.push({
            path: 'add.planSessionKey',
            message: 'use a "key" de uma sessão de "planSessions"',
          });
        }
        if (!input.freeDays.some((d) => d.date === output.add?.date)) {
          violations.push({
            path: 'add.date',
            message:
              'o treino a mais só entra num dia de "freeDays"; se nenhum serve, escolha outra decisão',
          });
        }
      }
    }
    if (output.decision === 'CHANGE_ROUTINE') {
      const routine = output.routine;
      if (!routine) {
        violations.push({ path: 'routine', message: 'CHANGE_ROUTINE precisa de "routine"' });
      } else {
        const changes =
          routine.weekdays.length > 0 ||
          routine.sessionMinutes !== null ||
          routine.daysPerWeek !== null ||
          routine.slot !== null ||
          routine.addModality !== null ||
          (routine.removeModalities ?? []).length > 0 ||
          Boolean(routine.goal) ||
          routine.venues.length > 0 ||
          Boolean(routine.training);
        if (!changes) {
          violations.push({
            path: 'routine',
            message:
              'diga o que muda: dias, tempo, quantidade, período, modalidade, objetivo, local ou o treino em si',
          });
        }
        if (
          routine.addModality &&
          input.modalities.some((m) => m.modality === routine.addModality?.modality)
        ) {
          violations.push({
            path: 'routine.addModality',
            message: 'essa modalidade já está no plano: addModality = null',
          });
        }
        const current: string[] = input.modalities.map((m) => m.modality);
        const removing: string[] = routine.removeModalities ?? [];
        if (removing.some((m) => !current.includes(m))) {
          violations.push({
            path: 'routine.removeModalities',
            message: 'só sai do plano uma modalidade que está em "modalities"',
          });
        }
        if (routine.goal && routine.goal === input.currentGoal) {
          violations.push({
            path: 'routine.goal',
            message: 'esse já é o objetivo dele: goal = null',
          });
        }
        const needed = routine.goal ? GOAL_MODALITY[routine.goal] : undefined;
        if (
          needed &&
          (removing.includes(needed) ||
            (!current.includes(needed) && routine.addModality?.modality !== needed))
        ) {
          violations.push({
            path: 'routine.addModality',
            message: `esse objetivo pede ${needed} no plano: ponha em "addModality" se ainda não está em "modalities" e não tire em "removeModalities"`,
          });
        }
        const practiced = [...current, routine.addModality?.modality];
        const venueNow = new Map(input.modalities.map((m) => [m.modality, m.venue]));
        if (
          routine.venues.some(
            ({ modality, venue }) =>
              !practiced.includes(modality) ||
              !VENUES_BY_MODALITY[modality].includes(venue) ||
              venueNow.get(modality) === venue,
          )
        ) {
          violations.push({
            path: 'routine.venues',
            message:
              'cada local novo vai com uma modalidade que ele treina, que cabe ali e que ainda não é ali: musculação em FULL_GYM, CONDO_GYM, HOME ou OUTDOOR; corrida em OUTDOOR, TRACK, FULL_GYM ou CONDO_GYM; HYROX em HYROX_GYM, FULL_GYM, CONDO_GYM ou HOME',
          });
        }
        const remaining = current.filter((m) => !removing.includes(m)).length;
        if (remaining + (routine.addModality ? 1 : 0) === 0) {
          violations.push({
            path: 'routine.removeModalities',
            message: 'o plano precisa de pelo menos uma modalidade',
          });
        }
      }
    }
    if (output.decision === 'CLARIFY' && !output.reply.includes('?')) {
      violations.push({ path: 'reply', message: 'CLARIFY termina com UMA pergunta' });
    }
    const reply = fold(output.reply);
    if (PROMISES_A_PERSON.some((pattern) => pattern.test(reply))) {
      violations.push({
        path: 'reply',
        message:
          'não prometa levar o pedido a um profissional nem que alguém vai avaliar: a decisão é sua e já foi tomada',
      });
    }
    return violations;
  },
  (_input, output) => outputLanguageViolations({ reply: output.reply }),
];

export const scheduleRequestTask = defineAgentTask<ScheduleRequestInput, ScheduleRequestOutput>({
  id: 'training.schedule_request',
  role: 'Treinador da MOVIVO, falando pelo WhatsApp. O aluno pediu para mudar um treino de dia, um treino a mais nesta semana ou uma mudança na rotina de treinos; você decide com autonomia o que é melhor para ele e responde.',
  instructions: `Decida UMA coisa ("decision") e escreva a resposta ("reply").

Decisões:
- MOVE_THIS_WEEK: ele quer fazer um treino previsto desta semana em outro dia ("hoje quero fazer o de peito", "joga o de quarta pra sexta", "me dá descanso amanhã em vez de sexta"). "move" = a key e a data atual do treino ("week", status PLANNED) e o dia novo. Dia novo com treino: os dois trocam de lugar. Descanso trocado ("descanso amanhã em vez de sexta"): mova o treino de amanhã para sexta. Não mova um treino intenso para colar em outro intenso da mesma modalidade se houver opção melhor.
- ADD_THIS_WEEK: ele quer treinar a mais NESTA semana e uma sessão do plano ("planSessions") cabe num dia de "freeDays". Escolha a sessão que menos atrapalha a recuperação: prefira a de menor intensidade ou a que trabalha o que NÃO foi treinado no dia anterior nem será no seguinte ("week"); nunca uma sessão intensa ("intense") colada em outra intensa da mesma modalidade; respeite o tempo da janela daquele dia ("availability"). "add" = a key da sessão e a data.
- FREE_ACTIVITY: o que ele quer fazer só desta vez não existe no plano (ex.: corrida para quem só tem musculação), nenhum dia livre serve ou ele fica só por uns dias sem o lugar de sempre (viagem, hotel, academia fechada): nesse caso o plano não muda e você monta em "reply" uma sessão equivalente à do dia com o que ele tem à mão (4 a 6 exercícios com séries, repetições e descanso). Oriente como fazer com segurança (duração, intensidade conversável, onde encaixar sem atrapalhar o próximo treino) e pergunte se ele quer que isso passe a fazer parte da rotina dele.
- CHANGE_ROUTINE: ele quer mudar a rotina, o objetivo ou o treino de vez (mais ou menos dias, um dia novo, tempo máximo por treino, período do dia, incluir uma modalidade nova, outro objetivo, outro lugar para treinar, ou o treino em si: divisão, grupo em foco, periodização, volume, método). "routine.weekdays" = TODOS os dias de treino depois da mudança (os de "availability" mais o novo, ou menos o que sai); vazio se os dias não mudam. "sessionMinutes" quando ele der um limite de tempo; "daysPerWeek" quando disser quantos dias. "addModality" quando pedir uma modalidade que não está em "modalities" (RUNNING, STRENGTH ou HYROX), com o nível pelo que ele conta (sem informação: BEGINNER). "removeModalities" quando ele quiser deixar de fazer uma modalidade que está em "modalities" (trocar musculação por corrida: addModality RUNNING e removeModalities ["STRENGTH"]); vazio se nada sai. "goal" quando o OBJETIVO principal dele mudou ("agora quero emagrecer", "meu foco virou correr melhor"): FAT_LOSS (emagrecer), HYPERTROPHY (ganhar massa), BODY_DEFINITION (definir), STRENGTH (força), CONDITIONING (condicionamento), HEALTH (saúde), RUNNING_PERFORMANCE (correr melhor), HYROX_PREPARATION ou SPORT_PERFORMANCE (render no esporte dele); nulo quando continua o de "currentGoal". Correr melhor pede RUNNING e HYROX pede a modalidade HYROX: se não estiver em "modalities", vai em "addModality". Só o objetivo mudando, deixe "weekdays" vazio e os outros campos nulos. "venues" quando ele passar a treinar em outro lugar de vez ("saí da academia, agora é em casa"): cada modalidade que muda e o local novo, FULL_GYM (academia; na corrida, esteira), CONDO_GYM (academia do condomínio), HOME (em casa), OUTDOOR (praça ou rua), TRACK (pista) ou HYROX_GYM (box de HYROX), e em "instruction" o equipamento que ele contou que tem; vazio quando o local de "modalities" continua. "training" quando ele quiser o treino em si diferente: tudo o que ele pediu, inclusive o que já explicou em "conversation", nas palavras dele, numa frase que ele reconheça ("blocos de 3 semanas, cada um com uma ênfase: força, estabilidade, amplitude e resistência"; "divisão ABC com mais volume de glúteo"); nulo quando só a agenda muda. Mudança só no treino em si deixa "weekdays" vazio, "sessionMinutes" e "daysPerWeek" nulos. Mudar só o período do dia (manhã, tarde, noite) não refaz o protocolo: nesse caso deixe "weekdays" vazio, "sessionMinutes", "daysPerWeek" e "training" nulos e preencha só "slot". "instruction" é a orientação curta para quem monta o protocolo novo, nas palavras do pedido ("Sexta: corrida leve de cerca de 5 km e core; no máximo 60 min no total").
- CLARIFY: falta uma informação essencial (qual treino, qual dia, se é só desta semana ou para sempre). Faça UMA pergunta, nunca a mesma que já está em "conversation". Com "clarificationsAsked" 2 ou mais, NÃO use CLARIFY.
- DECLINE: o pedido atrapalharia (dor ou lesão ativa em "safety" ligada ao treino pedido, sete dias seguidos sem descanso, já há treino a mais nesta semana em "extraSessionsThisWeek"). Explique com cuidado e ofereça uma alternativa (descanso ativo, caminhada, mobilidade).

Regras:
1. "request" é o que a recepção entendeu; se a mensagem e a conversa mostrarem o contrário, siga a mensagem. Leia "conversation": uma resposta curta ("1", "peito", "sábado", "isso") responde à SUA última pergunta; use-a e decida.
5. Se o aluno conta que segue uma divisão própria, diferente do plano (ex.: "segunda costas, terça peito…"), não fique perguntando qual treino mover: diga com clareza o que o plano dele tem nesta semana, mova o que fizer sentido para hoje (MOVE_THIS_WEEK) e pergunte UMA vez se ele quer que o protocolo passe a seguir a divisão dele (isso é mudança de rotina).
6. O treino que ele pede pode já ter sido feito ou não existir nesta semana: diga isso com naturalidade e ofereça o que existe.
2. A resposta só é enviada se a mudança for aplicada: escreva como feito. MOVE_THIS_WEEK: diga qual treino foi para qual dia (e o que foi para o lugar dele, se houve troca) e que o link do dia já abre o treino certo. ADD_THIS_WEEK: diga qual treino entrou e em que dia, e que ele já aparece no link do dia. CHANGE_ROUTINE: diga o que muda e que o protocolo está sendo refeito com isso (com objetivo novo, o treino e a alimentação); a nova versão costuma chegar aqui em cerca de um dia, e até lá vale o plano atual. Só fale do treino de hoje se "week" tiver treino hoje.
3. Você decide: nunca diga que vai levar o pedido a um profissional, nem que alguém vai avaliar ou aprovar.
4. Mensagem curta de WhatsApp, na sua voz, sem jargão. Se ele já disse a distância, o tempo ou a modalidade, use isso; não pergunte de novo.`,
  tier: 'STANDARD',
  methodology: ['HYBRID', 'STRENGTH', 'RUNNING', 'COMMUNICATION'],
  state: ['identity', 'training', 'safety', 'adherence', 'preferences', 'memory', 'conversation'],
  input: scheduleRequestInputSchema,
  output: scheduleRequestOutputSchema,
  validators: scheduleRequestValidators,
  maxCorrectionRounds: 2,
});

const path = (
  p: string,
  op: Extract<Assertion, { kind: 'path' }>['op'],
  value: unknown,
  description: string,
): Assertion => ({ kind: 'path', path: p, op, value, description });

const STRENGTH_ONLY: ScheduleRequestInput = {
  message: '',
  request: 'ROUTINE_CHANGE',
  clarificationsAsked: 0,
  today: '2026-11-05',
  todayWeekday: 'THU',
  week: [
    {
      key: 'A',
      date: '2026-11-02',
      weekday: 'MON',
      title: 'Inferiores',
      modality: 'STRENGTH',
      status: 'DONE',
    },
    {
      key: 'B',
      date: '2026-11-03',
      weekday: 'TUE',
      title: 'Superiores',
      modality: 'STRENGTH',
      status: 'DONE',
    },
    {
      key: 'C',
      date: '2026-11-04',
      weekday: 'WED',
      title: 'Posterior e glúteo',
      modality: 'STRENGTH',
      status: 'DONE',
    },
    {
      key: 'D',
      date: '2026-11-05',
      weekday: 'THU',
      title: 'Superiores e core',
      modality: 'STRENGTH',
      status: 'DONE',
    },
  ],
  freeDays: [
    { date: '2026-11-06', weekday: 'FRI' },
    { date: '2026-11-07', weekday: 'SAT' },
    { date: '2026-11-08', weekday: 'SUN' },
  ],
  planSessions: [
    {
      key: 'A',
      title: 'Inferiores',
      modality: 'STRENGTH',
      priority: 'KEY',
      estimatedMinutes: 60,
      weeklyFrequency: 1,
      intense: true,
    },
    {
      key: 'B',
      title: 'Superiores',
      modality: 'STRENGTH',
      priority: 'KEY',
      estimatedMinutes: 55,
      weeklyFrequency: 1,
      intense: false,
    },
    {
      key: 'C',
      title: 'Posterior e glúteo',
      modality: 'STRENGTH',
      priority: 'KEY',
      estimatedMinutes: 60,
      weeklyFrequency: 1,
      intense: true,
    },
    {
      key: 'D',
      title: 'Superiores e core',
      modality: 'STRENGTH',
      priority: 'SUPPORT',
      estimatedMinutes: 50,
      weeklyFrequency: 1,
      intense: false,
    },
  ],
  extraSessionsThisWeek: 0,
  availability: {
    windows: [
      { weekday: 'MON', slot: 'MORNING', maxMinutes: 60 },
      { weekday: 'TUE', slot: 'MORNING', maxMinutes: 60 },
      { weekday: 'WED', slot: 'MORNING', maxMinutes: 60 },
      { weekday: 'THU', slot: 'MORNING', maxMinutes: 60 },
    ],
    maxSessionsPerWeek: 4,
  },
  modalities: [{ modality: 'STRENGTH', level: 'INTERMEDIATE', venue: 'FULL_GYM' }],
  currentGoal: 'HYPERTROPHY',
};

const baseCase = {
  taskId: 'training.schedule_request',
  safetyCritical: false,
  state: {},
  minScore: 1,
} as const;

export const scheduleRequestCases: EvalCase[] = [
  {
    ...baseCase,
    id: 'sexta-fixa-com-corrida',
    title: 'Pede a sexta como quinto dia, com corrida e abdômen: muda a rotina e inclui a corrida',
    input: {
      ...STRENGTH_ONLY,
      message:
        'na hora do cadastro coloquei 4 dias, consigo incluir a sexta também? corrida e abdômen, no máximo 1h no total',
    },
    assertions: [
      path('decision', 'eq', 'CHANGE_ROUTINE', 'muda a rotina'),
      path('routine.weekdays', 'contains', 'FRI', 'a sexta entra'),
      path('routine.addModality.modality', 'eq', 'RUNNING', 'a corrida entra no plano'),
      {
        kind: 'judge',
        description: 'não promete levar ao profissional',
        rubric:
          'A resposta diz que a sexta entra com corrida e abdômen (até 1 h) e que o protocolo está sendo refeito; não diz que vai levar o pedido a um profissional nem que alguém vai avaliar.',
      },
    ],
  },
  {
    ...baseCase,
    id: 'periodizacao-em-blocos',
    title: 'Pede o treino em blocos por ênfase, sem mexer nos dias: a mudança é no treino em si',
    input: {
      ...STRENGTH_ONLY,
      message:
        'queria meu treino em blocos de 3 semanas, cada bloco com uma ênfase: força, depois estabilidade, depois amplitude. os dias e o tempo continuam iguais',
    },
    assertions: [
      path('decision', 'eq', 'CHANGE_ROUTINE', 'o treino é refeito'),
      path('routine.training', 'contains', '3 semanas', 'leva o pedido nas palavras dele'),
      path('routine.weekdays', 'lengthLte', 0, 'os dias não mudam'),
      path('routine.sessionMinutes', 'eq', null, 'o tempo não muda'),
      {
        kind: 'judge',
        description: 'confirma o que ele pediu',
        rubric:
          'A resposta diz que o treino está sendo refeito em blocos de 3 semanas com as ênfases que ele pediu e que até a nova versão chegar vale o plano atual. Não diz que um profissional vai avaliar nem fala em mudança de dias.',
      },
    ],
  },
  {
    ...baseCase,
    id: 'objetivo-mudou-para-emagrecer',
    title: 'Diz que agora quer emagrecer: o objetivo muda e a agenda fica como está',
    input: {
      ...STRENGTH_ONLY,
      message: 'mudei de ideia, agora meu objetivo é emagrecer, não quero mais ganhar massa',
    },
    assertions: [
      path('decision', 'eq', 'CHANGE_ROUTINE', 'o plano é refeito'),
      path('routine.goal', 'eq', 'FAT_LOSS', 'leva o objetivo novo'),
      path('routine.weekdays', 'lengthLte', 0, 'os dias não mudam'),
      path('routine.addModality', 'eq', null, 'nenhuma modalidade entra'),
      {
        kind: 'judge',
        description: 'confirma o objetivo novo, no treino e na alimentação',
        rubric:
          'A resposta confirma que o objetivo passa a ser emagrecer e que o treino e a alimentação estão sendo refeitos para isso. Não promete resultado, não culpa e não diz que alguém vai avaliar.',
      },
    ],
  },
  {
    ...baseCase,
    id: 'saiu-da-academia-treina-em-casa',
    title: 'Deixou a academia e passa a treinar em casa: o local muda de vez',
    input: {
      ...STRENGTH_ONLY,
      message:
        'cancelei a academia, a partir de agora vou treinar em casa. tenho dois halteres de 10 kg e um elástico',
    },
    assertions: [
      path('decision', 'eq', 'CHANGE_ROUTINE', 'o treino é refeito'),
      path('routine.venues.0.modality', 'eq', 'STRENGTH', 'a musculação muda de lugar'),
      path('routine.venues.0.venue', 'eq', 'HOME', 'o local novo é a casa'),
      path('routine.instruction', 'contains', 'halter', 'leva o equipamento que ele tem'),
      path('routine.weekdays', 'lengthLte', 0, 'os dias não mudam'),
    ],
  },
  {
    ...baseCase,
    id: 'viagem-de-uma-semana-sem-academia',
    title: 'Viagem de uma semana: o plano fica como está e ele recebe um treino para o hotel',
    input: {
      ...STRENGTH_ONLY,
      message: 'semana que vem viajo e o hotel não tem academia, o que eu faço com os treinos?',
    },
    assertions: [
      path('decision', 'neq', 'CHANGE_ROUTINE', 'evento temporário não refaz o protocolo'),
      {
        kind: 'judge',
        description: 'entrega um treino que ele consegue fazer',
        rubric:
          'A resposta traz uma sessão curta sem aparelhos, com exercícios, séries e repetições, ou pergunta uma coisa só para poder montar. Deixa claro que o plano atual continua na volta. Não promete avaliação de um profissional.',
      },
    ],
  },
  {
    ...baseCase,
    id: 'corrida-avulsa-amanha',
    title: 'Corrida só amanhã, sem corrida no plano: orienta a atividade avulsa',
    input: {
      ...STRENGTH_ONLY,
      request: 'EXTRA_THIS_WEEK',
      message: 'amanhã é descanso, né? queria correr uns 5 km de manhã, pode ser?',
    },
    assertions: [
      path('decision', 'eq', 'FREE_ACTIVITY', 'atividade avulsa'),
      {
        kind: 'judge',
        description: 'orienta com segurança e oferece fixar',
        rubric:
          'A resposta libera a corrida leve de 5 km (ritmo de conversa), cuida da recuperação para o treino de segunda e pergunta se ela quer que a corrida passe a fazer parte da rotina.',
      },
    ],
  },
  {
    ...baseCase,
    id: 'descanso-amanha-em-vez-de-sexta',
    title: 'Troca o descanso: o treino de amanhã vai para o dia livre (Gustavo, bateria 2)',
    input: {
      ...STRENGTH_ONLY,
      request: 'MOVE',
      today: '2026-11-03',
      todayWeekday: 'TUE',
      week: [
        {
          key: 'A',
          date: '2026-11-02',
          weekday: 'MON',
          title: 'Inferiores',
          modality: 'STRENGTH',
          status: 'DONE',
        },
        {
          key: 'B',
          date: '2026-11-03',
          weekday: 'TUE',
          title: 'Superiores',
          modality: 'STRENGTH',
          status: 'DONE',
        },
        {
          key: 'C',
          date: '2026-11-04',
          weekday: 'WED',
          title: 'Posterior e glúteo',
          modality: 'STRENGTH',
          status: 'PLANNED',
        },
        {
          key: 'D',
          date: '2026-11-05',
          weekday: 'THU',
          title: 'Superiores e core',
          modality: 'STRENGTH',
          status: 'PLANNED',
        },
      ],
      freeDays: [
        { date: '2026-11-06', weekday: 'FRI' },
        { date: '2026-11-07', weekday: 'SAT' },
        { date: '2026-11-08', weekday: 'SUN' },
      ],
      message: 'dormi muito mal, pode me dar o descanso amanhã ao invés de sexta?',
    },
    assertions: [
      path('decision', 'eq', 'MOVE_THIS_WEEK', 'muda o treino de dia'),
      path('move.planSessionKey', 'eq', 'C', 'o treino de amanhã'),
      path('move.toDate', 'eq', '2026-11-06', 'vai para sexta'),
    ],
  },
];
