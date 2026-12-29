import { z } from 'zod';

import { mealSlotSchema, weekdaySchema, type EnduranceMetrics } from '@movivo/shared';

import {
  defineAgentTool,
  refused,
  type AgentTool,
  type ToolOutcome,
  type ToolResult,
} from '../../../core/agents/agent-tool';
import { numbersIn } from '../../../core/agents/tool-gate';
import { withoutAccessLinks } from '../../../core/ai/pii-scrubber';
import type { EvidenceChunk } from '../../../core/knowledge/knowledge-retrieval.service';
import { addDays, mondayOf } from '../../planning/calc/week-planner';
import { fold } from '../../planning/tasks/common';
import { minutesOf } from '../conversation-guards';
import { mentionsOlderDay } from '../meal-words';
import type { ShoppingRequest } from '../../nutrition/shopping-list';
import type { WorkoutReport } from '../../training/workout-log';
import type { RouteItem } from '../route-task';

export type FlowIntent = Omit<RouteItem, 'text' | 'question'>;

export interface FlowReply {
  status: string;
  reply: string | null;
  facts?: ToolResult['facts'];
  alert?: string;
  proposal?: boolean;
  forwarded?: boolean;
}

export interface AgentToolPorts {
  flow(intent: FlowIntent, text: string): Promise<FlowReply>;
  moveSession(from: string, to: string): Promise<FlowReply>;
  recordWeight(kg: number): Promise<FlowReply>;
  recordWorkout(report: WorkoutReport): Promise<FlowReply | null>;
  shoppingList(request: ShoppingRequest): Promise<FlowReply | null>;
  openCase(summary: string): Promise<FlowReply>;
  evidence(questions: readonly string[]): Promise<readonly EvidenceChunk[]>;
}

const EXCERPT_MAX_CHARS = 1_000;
const REPEAT_WINDOW_SECONDS = 10 * 60;
const WATER_MAX_ML = 5_000;
const LITER_ML = 1_000;
const SMALLEST_CUP_ML = 50;
const CASE_SUMMARY_MAX_CHARS = 400;
const CASES_PER_DAY = 3;
const SCHEDULE_CHANGES_PER_DAY = 5;
const WORKOUT_DAYS_BACK = 7;
const SHOPPING_MAX_DAYS = 31;
const EVIDENCE_QUESTIONS = 3;
const EVIDENCE_QUESTION_CHARS = 300;
const EVIDENCE_TEXT_CHARS = 1_800;
const EVIDENCE_RESULT_CHARS = 9_000;

const trecho = z.string().trim().min(1).max(EXCERPT_MAX_CHARS);
const words = (max: number) => z.string().trim().min(1).max(max).optional();
const exercise = words(80);
const onlyExcerpt = z.object({ trecho }).strict();

interface Reading {
  informed?: 'DONE' | 'INFO';
  verbatim?: boolean;
}

function outcomeOf({ status, proposal }: FlowReply, informed: 'DONE' | 'INFO'): ToolOutcome {
  if (proposal) return 'PENDING_CONFIRMATION';
  if (status === 'ASKED') return 'ASKED';
  if (status === 'ESCALATED') return 'FORWARDED';
  if (status === 'ANSWERED') return 'INFO';
  return status === 'INFORMED' ? informed : 'DONE';
}

export function toolResultOf(
  reply: FlowReply,
  { informed = 'DONE', verbatim = false }: Reading = {},
): ToolResult {
  const status = outcomeOf(reply, informed);
  const said = reply.reply ?? undefined;
  const facts = reply.facts ?? {};
  const forwarded = reply.forwarded ? { forwarded: true } : {};
  const hasAccessLink = said !== undefined && withoutAccessLinks(said) !== said;
  if (verbatim || hasAccessLink || (status !== 'DONE' && status !== 'INFO')) {
    return { status, facts, literal: said, ...forwarded };
  }
  return {
    status,
    ...forwarded,
    facts: { ...facts, ...(said ? { resultado: said } : {}) },
    literal: reply.alert,
    confirmation: said,
  };
}

const COUNT_WORDS: ReadonlyArray<readonly [RegExp, number]> = [
  [/\b(dois|duas)\b/, 2],
  [/\btres\b/, 3],
  [/\bquatro\b/, 4],
  [/\bcinco\b/, 5],
  [/\bseis\b/, 6],
];

const EFFORT_WORDS = [
  'zero',
  'um',
  'dois',
  'tres',
  'quatro',
  'cinco',
  'seis',
  'sete',
  'oito',
  'nove',
  'dez',
];
const WORKOUT_MODALITIES = {
  MUSCULACAO: 'STRENGTH',
  CORRIDA: 'RUNNING',
  HYROX: 'HYROX',
  OUTRO_ESPORTE: 'EXTERNAL_SPORT',
} as const;

function saidEffort(excerpt: string, effort: number | undefined): number | null {
  if (effort === undefined) return null;
  const words = fold(excerpt).split(/[^a-z]+/);
  return numbersIn(excerpt).includes(effort) || words.includes(EFFORT_WORDS[effort] ?? '')
    ? effort
    : null;
}

function saidMinutes(excerpt: string, minutes: number | undefined): number | null {
  if (minutes === undefined) return null;
  return minutesOf(excerpt) === minutes || numbersIn(excerpt).includes(minutes) ? minutes : null;
}

function saidDistance(excerpt: string, km: number | undefined): EnduranceMetrics | null {
  if (km === undefined) return null;
  const distanceMeters = Math.round(km * 1_000);
  const said = numbersIn(excerpt);
  return said.includes(km) || said.includes(distanceMeters) ? { distanceMeters } : null;
}

function countsIn(excerpt: string): number[] {
  const text = fold(excerpt);
  return COUNT_WORDS.flatMap(([word, count]) => (word.test(text) ? [count] : []));
}

function waterFits(excerpt: string, ml: number): boolean {
  const digits = numbersIn(excerpt);
  const said = digits.length > 0 ? [...digits, ...countsIn(excerpt)] : [];
  const together = said.reduce((total, n) => total * n, 1);
  return (
    said.length === 0 ||
    [...said, together].some((n) => {
      const unit = ml / n;
      return unit === 1 || (unit >= SMALLEST_CUP_ML && unit <= LITER_ML);
    })
  );
}

const water = (ports: AgentToolPorts) =>
  defineAgentTool({
    name: 'registrar_agua',
    description:
      'Soma à água de hoje a quantidade que o aluno disse que bebeu. "ml" em mililitros (um copo tem 200, uma garrafinha tem 500).',
    input: z.object({ trecho, ml: z.number().int().min(50).max(WATER_MAX_ML) }).strict(),
    effect: 'WRITE',
    repeatWindowSeconds: REPEAT_WINDOW_SECONDS,
    perform: async (_context, { trecho: said, ml }) =>
      waterFits(said, ml)
        ? toolResultOf(await ports.flow({ intent: 'WATER_LOG', waterMl: ml }, said))
        : refused('INVALIDO', 'a quantidade não bate com o trecho'),
  });

const meal = (ports: AgentToolPorts) =>
  defineAgentTool({
    name: 'registrar_refeicao',
    description:
      'Registra no diário o que o aluno conta que comeu ou bebeu, hoje ou ontem. Não serve para pergunta sobre comida nem para o que ele ainda vai comer. Várias refeições do mesmo dia vão numa chamada só: o "trecho" é a parte inteira em que ele conta, com o dia, as refeições, os alimentos e as quantidades. Chame de novo só para outro dia.',
    input: onlyExcerpt,
    effect: 'WRITE',
    asks: true,
    repeatWindowSeconds: REPEAT_WINDOW_SECONDS,
    perform: async ({ today }, { trecho: said }) =>
      mentionsOlderDay(said, today)
        ? refused('FORA_DO_PRAZO', 'o diário aceita hoje e ontem')
        : toolResultOf(await ports.flow({ intent: 'FOOD_LOG' }, said)),
  });

const correction = (ports: AgentToolPorts) =>
  defineAgentTool({
    name: 'corrigir_registro',
    description:
      'Corrige ou apaga o que já está registrado. "alvo" COMIDA: refeição do diário de hoje ou de ontem ("refeicao" e "ontem" quando ele disser); nome ou quantidade soltos logo depois de um registro parecido ("era integral", "150 g") corrigem esse registro, sem criar outro. "alvo" CADASTRO: série, esforço ou duração de treino, treino contado aqui e anotado por engano, check-in, peso antigo, gostos, aversões e o que ele costuma comer ou beber, restrição, alergia ou intolerância alimentar, altura, rotina de cozinha e o contato com ele (menos mensagens, parar ou voltar a acompanhar a alimentação). Se ele está respondendo a uma pergunta sua sobre isso, o "trecho" é a resposta dele.',
    input: z
      .object({
        trecho,
        alvo: z.enum(['COMIDA', 'CADASTRO']),
        refeicao: mealSlotSchema.optional(),
        ontem: z.boolean().optional(),
      })
      .strict(),
    effect: 'WRITE',
    asks: true,
    perform: async (_context, { trecho: said, alvo, refeicao, ontem }) =>
      alvo === 'COMIDA'
        ? toolResultOf(
            await ports.flow(
              {
                intent: 'FOOD_CORRECTION',
                mealSlot: refeicao,
                mealDay: ontem ? 'YESTERDAY' : undefined,
              },
              said,
            ),
          )
        : toolResultOf(await ports.flow({ intent: 'RECORD_UPDATE' }, said), { informed: 'INFO' }),
  });

const weight = (ports: AgentToolPorts) =>
  defineAgentTool({
    name: 'registrar_peso',
    description: 'Registra o peso de hoje que o aluno contou, em quilos.',
    input: z.object({ trecho, kg: z.number().min(30).max(300) }).strict(),
    effect: 'WRITE',
    quotedNumbers: ({ kg }) => [kg],
    perform: async (_context, { kg }) => toolResultOf(await ports.recordWeight(kg)),
  });

const workout = (ports: AgentToolPorts) =>
  defineAgentTool({
    name: 'registrar_treino',
    description: `Registra um treino que o aluno conta que fez, de hoje ou dos últimos ${WORKOUT_DAYS_BACK} dias: o que ele conta vale como treino feito, sem precisar de link. Serve também para completar ou corrigir a duração, a distância ou o esforço de um treino que ele já contou. Um treino por chamada.
- "dia": a data em que ele treinou, em AAAA-MM-DD. Sem dia na mensagem, é hoje.
- "treino": DO_PLANO quando fez o treino que estava marcado, mesmo com alguma troca; POR_CONTA quando fez outro treino, ou treinou num dia sem treino marcado.
- "marcado_para": só para DO_PLANO feito em outro dia: a data em que aquele treino está na agenda da ficha.
- "parcial": true quando ele fez só uma parte.
- "minutos", "distancia_km" e "esforco" (0 a 10): só com os números que ele disser.`,
    input: z
      .object({
        trecho,
        dia: z.iso.date(),
        treino: z.enum(['DO_PLANO', 'POR_CONTA']),
        marcado_para: z.iso.date().optional(),
        modalidade: z.enum(
          Object.keys(WORKOUT_MODALITIES) as [
            keyof typeof WORKOUT_MODALITIES,
            ...(keyof typeof WORKOUT_MODALITIES)[],
          ],
        ),
        parcial: z.boolean().optional(),
        minutos: z.number().int().min(5).max(600).optional(),
        distancia_km: z.number().min(0.1).max(300).optional(),
        esforco: z.number().int().min(0).max(10).optional(),
      })
      .strict(),
    effect: 'WRITE',
    repeatWindowSeconds: REPEAT_WINDOW_SECONDS,
    perform: async ({ today }, input) => {
      const { trecho: said, dia, treino, marcado_para: marked, modalidade, parcial } = input;
      if (dia > today || dia < addDays(today, -WORKOUT_DAYS_BACK)) {
        return refused(
          'FORA_DO_PRAZO',
          `só treinos de hoje e dos últimos ${WORKOUT_DAYS_BACK} dias`,
        );
      }
      const logged = await ports.recordWorkout({
        performedOn: dia,
        plannedOn: treino === 'DO_PLANO' ? (marked ?? dia) : null,
        modality: WORKOUT_MODALITIES[modalidade],
        partial: parcial === true,
        minutes: saidMinutes(said, input.minutos),
        rpe: saidEffort(said, input.esforco),
        metrics: saidDistance(said, input.distancia_km),
        said,
      });
      return logged
        ? toolResultOf(logged)
        : refused(
            'NAO_ENCONTRADO',
            'não há treino do plano dessa modalidade nessa data: confira a agenda da ficha ou registre como POR_CONTA',
          );
    },
  });

const calories = (ports: AgentToolPorts) =>
  defineAgentTool({
    name: 'consultar_calorias',
    description:
      'Calcula calorias e nutrientes de um alimento ou refeição que o aluno quer conhecer, sem registrar nada.',
    input: onlyExcerpt,
    effect: 'READ',
    asks: true,
    perform: async (_context, { trecho: said }) =>
      toolResultOf(await ports.flow({ intent: 'FOOD_QUERY' }, said)),
  });

const swap = (ports: AgentToolPorts) =>
  defineAgentTool({
    name: 'trocar_exercicio',
    description:
      'Troca um exercício do plano. "sai": o exercício que ele não quer ou não pode fazer; "entra": o nome do exercício que ele pediu no lugar, só quando ele disse qual. O alcance (só hoje ou no plano) sai das palavras do "trecho"; sem isso, o aluno recebe a pergunta.',
    input: z
      .object({
        trecho,
        sai: exercise,
        entra: exercise,
        motivo: z.enum(['EQUIPMENT', 'DISCOMFORT', 'PREFERENCE', 'DIFFICULTY', 'OTHER']).optional(),
      })
      .strict(),
    effect: 'WRITE',
    asks: true,
    perform: async (_context, { trecho: said, sai, entra, motivo }) =>
      toolResultOf(
        await ports.flow(
          {
            intent: 'EXERCISE_SWAP',
            exerciseMention: sai,
            swapTarget: entra,
            swapReason: motivo,
          },
          said,
        ),
      ),
  });

const move = (ports: AgentToolPorts) =>
  defineAgentTool({
    name: 'mover_sessao',
    description:
      'Passa um treino para outro dia desta semana, inclusive para adiantar um que está marcado para a semana que vem ("quero adiantar o treino de amanhã"). "de" é a data em que o treino está marcado hoje e "para" é a data nova, as duas em AAAA-MM-DD, pela agenda da ficha. Se o dia novo já tem treino, o outro também muda de dia, e o resultado diz para qual.',
    input: z.object({ trecho, de: z.iso.date(), para: z.iso.date() }).strict(),
    effect: 'WRITE',
    perform: async ({ today }, { de, para }) => {
      const monday = mondayOf(today);
      const sunday = addDays(monday, 6);
      if (de < monday || de > addDays(sunday, 7) || para < today || para > sunday) {
        return refused(
          'FORA_DO_PRAZO',
          'só treinos desta semana e da próxima, para um dia de hoje até domingo',
        );
      }
      if (de === para) return refused('INVALIDO', 'os dois dias são o mesmo');
      const moved = await ports.moveSession(de, para);
      return toolResultOf(moved, { verbatim: moved.status === 'EXECUTED' });
    },
  });

const shorten = (ports: AgentToolPorts) =>
  defineAgentTool({
    name: 'encurtar_treino',
    description: 'Encurta o treino de hoje para caber nos minutos que o aluno disse que tem.',
    input: z.object({ trecho, minutos: z.number().int().min(5).max(240) }).strict(),
    effect: 'WRITE',
    perform: async (_context, { trecho: said, minutos }) =>
      (minutesOf(said) ?? minutos) === minutos
        ? toolResultOf(
            await ports.flow({ intent: 'SHORT_ON_TIME', minutesAvailable: minutos }, said),
            { informed: 'INFO' },
          )
        : refused('INVALIDO', 'os minutos não batem com o trecho'),
  });

const scheduleTool = (
  ports: AgentToolPorts,
  name: string,
  intent: 'SESSION_ADD' | 'ROUTINE_CHANGE',
  description: string,
) =>
  defineAgentTool({
    name,
    description: `${description} Nada muda até o aluno confirmar a pergunta que ele recebe.`,
    input: onlyExcerpt,
    effect: 'CONFIRM',
    dailyLimit: SCHEDULE_CHANGES_PER_DAY,
    perform: async (_context, { trecho: said }) => toolResultOf(await ports.flow({ intent }, said)),
  });

const teamCase = (ports: AgentToolPorts) =>
  defineAgentTool({
    name: 'abrir_caso_para_equipe',
    description:
      'Passa para a equipe da MOVIVO um pedido que nenhuma outra ferramenta resolve e que depende de uma pessoa. Dúvida que você sabe responder não vai para a equipe. "resumo": o que ele precisa, em uma ou duas frases.',
    input: z
      .object({ trecho, resumo: z.string().trim().min(10).max(CASE_SUMMARY_MAX_CHARS) })
      .strict(),
    effect: 'WRITE',
    dailyLimit: CASES_PER_DAY,
    perform: async (_context, { resumo }) => toolResultOf(await ports.openCase(resumo)),
  });

const FLOWS = {
  INDISPONIBILIDADE: 'UNAVAILABILITY',
  DATA_DE_INICIO: 'START_DATE',
  SUGESTAO_DE_REFEICAO: 'MEAL_SUGGESTION',
  RECEITA: 'RECIPE_REQUEST',
  PROVA: 'RACE_PLANNING',
  ABASTECIMENTO_DE_PROVA: 'FUELING_FEEDBACK',
  LINK: 'LINK_REQUEST',
  REVISAO_HUMANA: 'HUMAN_REVIEW',
} as const satisfies Record<string, FlowIntent['intent']>;

const flow = (ports: AgentToolPorts) =>
  defineAgentTool({
    name: 'usar_fluxo',
    description: `Aciona um atendimento pronto, que responde ao aluno num balão próprio. "fluxo":
- INDISPONIBILIDADE: nesta semana ele só pode treinar em alguns dias; "dias" são os dias em que PODE.
- DATA_DE_INICIO: contou quando começa a treinar; "dia" nas palavras dele.
- SUGESTAO_DE_REFEICAO: quer opção ou troca de refeição ou de alimento do cardápio; "refeicao", "evitar" e "disponivel" quando ele disser.
- RECEITA: quer a receita de um prato ou com o que tem em casa; "prato", "refeicao" e "disponivel" quando ele disser.
- PROVA: quer se preparar para uma prova, mudar ou desistir dela, ou contou o resultado.
- ABASTECIMENTO_DE_PROVA: contou como foi o teste de gel, cafeína ou hidratação no treino.
- LINK: pediu o link do treino, do plano, do dia, do check-in ou da reavaliação, mesmo em dia sem treino. O link abre o treino de hoje: se ele quer adiantar o de outro dia, chame "mover_sessao" antes. "Me manda o treino de pernas" pede o conteúdo daquele treino, não o link: conte você.
- REVISAO_HUMANA: pediu para falar com uma pessoa da equipe.`,
    input: z
      .object({
        fluxo: z.enum(Object.keys(FLOWS) as [keyof typeof FLOWS, ...(keyof typeof FLOWS)[]]),
        trecho,
        dias: z.array(weekdaySchema).min(1).max(7).optional(),
        dia: words(40),
        refeicao: mealSlotSchema.optional(),
        evitar: words(80),
        disponivel: words(300),
        prato: words(120),
      })
      .strict(),
    effect: 'WRITE',
    asks: true,
    perform: async (_context, { fluxo, trecho: said, ...slots }) =>
      toolResultOf(
        await ports.flow(
          {
            intent: FLOWS[fluxo],
            availableWeekdays: slots.dias,
            moveTo: slots.dia,
            mealSlot: slots.refeicao,
            mealAvoid: slots.evitar,
            mealAvailable: slots.disponivel,
            recipeDish: slots.prato,
          },
          said,
        ),
        { informed: 'INFO', verbatim: true },
      ),
  });

const shopping = (ports: AgentToolPorts) =>
  defineAgentTool({
    name: 'lista_de_compras',
    description:
      'Manda ao aluno a lista de compras do cardápio dele, com as quantidades já calculadas. "dias": para quantos dias ele quer a lista (sem prazo, 7). "opcoes": TODAS só quando ele quiser variar entre as opções do plano; senão, A.',
    input: z
      .object({
        dias: z.number().int().min(1).max(SHOPPING_MAX_DAYS),
        opcoes: z.enum(['A', 'TODAS']),
      })
      .strict(),
    effect: 'READ',
    perform: async (_context, { dias, opcoes }) => {
      const list = await ports.shoppingList({ days: dias, everyOption: opcoes === 'TODAS' });
      return list
        ? toolResultOf(list, { informed: 'INFO', verbatim: true })
        : refused('NAO_ENCONTRADO', 'o plano dele não tem cardápio com quantidades');
    },
  });

const evidence = (ports: AgentToolPorts) =>
  defineAgentTool({
    name: 'buscar_evidencia',
    description:
      'Busca trechos científicos curados pelos profissionais para embasar uma dúvida técnica. "perguntas" são frases completas, que se entendem sozinhas.',
    input: z
      .object({
        perguntas: z
          .array(z.string().trim().min(3).max(EVIDENCE_QUESTION_CHARS))
          .min(1)
          .max(EVIDENCE_QUESTIONS),
      })
      .strict(),
    effect: 'READ',
    taints: true,
    resultChars: EVIDENCE_RESULT_CHARS,
    perform: async (_context, { perguntas }) => {
      const chunks = await ports.evidence(perguntas);
      if (chunks.length === 0) return refused('NAO_ENCONTRADO');
      return {
        status: 'DONE',
        facts: Object.fromEntries(
          chunks.map((chunk, index) => [
            `evidencia${index + 1}`,
            `${chunk.title}: ${chunk.text}`.slice(0, EVIDENCE_TEXT_CHARS),
          ]),
        ),
      };
    },
  });

export function agentTools(ports: AgentToolPorts): AgentTool[] {
  return [
    meal(ports),
    correction(ports),
    water(ports),
    weight(ports),
    workout(ports),
    calories(ports),
    swap(ports),
    move(ports),
    shorten(ports),
    scheduleTool(
      ports,
      'adicionar_sessao',
      'SESSION_ADD',
      'Inclui um treino a mais nesta semana, além do que está marcado.',
    ),
    scheduleTool(
      ports,
      'mudar_rotina',
      'ROUTINE_CHANGE',
      'Muda de vez o objetivo dele, a rotina ou o treino em si: dias fixos, quantos dias, tempo por treino, período do dia, lugar onde treina, modalidade, divisão, grupo em foco, periodização ou volume. A hora em que ele vai fazer um treino ("amanhã vou à tarde, lá pelas 14h") não é rotina: só converse.',
    ),
    teamCase(ports),
    flow(ports),
    shopping(ports),
    evidence(ports),
  ];
}
