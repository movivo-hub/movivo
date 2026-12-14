import { z } from 'zod';

import { mealSlotSchema } from '@movivo/shared';

import { defineAgentTask, type Validator, type Violation } from '../../core/agents/agent-task';
import type { Assertion, EvalCase, NamedCheck } from '../../core/agents/eval-case';
import { outputLanguageViolations } from '../planning/tasks/common';

export const foodLogInputSchema = z.object({
  text: z.string().trim().min(2).max(500),
  mealHint: mealSlotSchema.nullable(),
  plan: z
    .array(
      z.object({
        slot: mealSlotSchema,
        options: z
          .array(
            z.object({
              title: z.string().max(80),
              items: z.array(z.object({ label: z.string().max(80), grams: z.number() })).max(10),
            }),
          )
          .max(3),
      }),
    )
    .max(8)
    .nullish(),
  previous: z
    .object({
      meal: mealSlotSchema,
      items: z.array(z.object({ label: z.string().max(80), grams: z.number() })).max(20),
    })
    .nullish(),
  queried: z
    .array(z.object({ label: z.string().max(120), grams: z.number() }))
    .max(20)
    .nullish(),
});
export type FoodLogInput = z.infer<typeof foodLogInputSchema>;

const foodLogEntrySchema = z.object({
  meal: mealSlotSchema.nullable(),
  items: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(80),
        grams: z.number().min(1).max(3_000),
        portionSource: z.enum(['DECLARED', 'HOUSEHOLD_MEASURE', 'ESTIMATED']),
      }),
    )
    .max(20),
});
export type FoodLogEntry = z.infer<typeof foodLogEntrySchema>;

export const foodLogOutputSchema = z.object({
  entries: z.array(foodLogEntrySchema).max(6),
  needsClarification: z.string().trim().max(160).nullable(),
  discard: z.boolean().nullish(),
});
export type FoodLogOutput = z.infer<typeof foodLogOutputSchema>;

const validators: Validator<FoodLogInput, FoodLogOutput>[] = [
  (input, output) => {
    const violations: Violation[] = [];
    if (output.discard && !input.previous) {
      violations.push({ path: 'discard', message: 'só se apaga um registro que já existe' });
    }
    if (output.discard && output.entries.length > 0) {
      violations.push({ path: 'entries', message: 'registro apagado não tem itens' });
    }
    if (output.entries.length === 0 && !output.needsClarification && !output.discard) {
      violations.push({
        path: 'entries',
        message: 'sem itens, faça uma pergunta curta em needsClarification',
      });
    }
    if (input.previous && output.entries.length > 1) {
      violations.push({
        path: 'entries',
        message: 'uma correção devolve só a refeição corrigida, numa entrada',
      });
    }
    const meals = output.entries.flatMap((entry) => (entry.meal ? [entry.meal] : []));
    if (new Set(meals).size !== meals.length) {
      violations.push({ path: 'entries', message: 'a mesma refeição em duas entradas; junte' });
    }
    output.entries.forEach((entry, index) => {
      if (entry.items.length === 0) {
        violations.push({ path: `entries.${index}.items`, message: 'entrada sem alimentos' });
      }
      const labels = entry.items.map((i) => i.label.toLowerCase());
      if (new Set(labels).size !== labels.length) {
        violations.push({
          path: `entries.${index}.items`,
          message: 'há alimentos repetidos; some as porções',
        });
      }
    });
    return violations;
  },
  (_input, output) => outputLanguageViolations({ q: output.needsClarification }),
];

export const foodLogTask = defineAgentTask<FoodLogInput, FoodLogOutput>({
  id: 'nutrition.interpret_food_log',
  role: 'Nutricionista de IA da MOVIVO. Você interpreta o que o aluno contou que comeu e transforma em itens com porção em gramas, sem julgar o prato.',
  instructions: `Interprete o relato de refeição. Devolva em "entries" uma entrada por refeição relatada, cada uma com "meal" e "items".

Regras:
0. Um relato pode trazer MAIS DE UMA refeição ("de tarde comi dois pães com frango; o almoço foi arroz e asinha", "no café comi ovo e no almoço arroz"): uma entrada para cada refeição, com os alimentos dela. Nunca junte refeições diferentes numa entrada só e nunca deixe uma delas de fora. Uma refeição só = uma entrada só.
1. Um item por alimento, com nome em português no padrão de tabela de composição ("arroz branco cozido", "feijão carioca cozido", "bife de patinho grelhado", "ovo de galinha mexido", "pão francês", "manteiga").
2. Porção em gramas. Medida declarada ("200 g") → DECLARED. Medida caseira → HOUSEHOLD_MEASURE e converta (referências: colher de sopa de arroz cozido ≈ 25 g; concha de feijão ≈ 90 g; fatia de pão de forma ≈ 25 g; pão francês ≈ 50 g; ovo ≈ 50 g; copo de leite ≈ 200 g; banana média ≈ 100 g; filé de frango médio ≈ 120 g; bife médio ≈ 100 g; colher de chá de azeite ≈ 4 g). Sem medida nenhuma → ESTIMATED com uma porção típica de adulto.
3. "meal" de cada entrada: use "mealHint" se vier (ele vale para relato de uma refeição só); senão, SÓ a refeição que o aluno disser com palavras: o nome dela ("almocei", "no café", "jantei", "lanche da tarde", "ceia") ou o momento ligado ao treino ou ao sono ("antes do treino" = pré-treino, "depois do treino" = pós-treino, "antes de dormir" = ceia). NUNCA deduza a refeição pela hora ("às 17h", "agora") nem pelo tipo de comida (pão com ovo não é café da manhã por si só; muita gente almoça às 17h): se ele não disser qual refeição foi, "meal": null, e o sistema pergunta a ele. Período do dia sem o nome da refeição ("de tarde", "à noite", "de manhã") também é null: o sistema pergunta. O aluno pode registrar QUALQUER coisa que comeu ou bebeu, a qualquer hora, mesmo fora das refeições do plano (uma fruta, um doce, um café com leite, um beliscado): registre do mesmo jeito, sem exigir que esteja no cardápio.
4. Se o relato for vago demais para qualquer item ("comi bem"), "entries" vazio e uma pergunta curta em "needsClarification". Não invente alimentos.
5. Não comente se a refeição é boa ou ruim, não diga calorias (o sistema mostra os números). Em "needsClarification" nunca diga que não informa calorias: pergunte só o que falta para registrar.
6. "Comi o que estava no plano" / "segui o cardápio" / "a opção B": use "plan" na refeição que ele disser (passo 3) e copie os itens e gramas daquela opção (a primeira, se ele não disser qual opção). Se ele não disser de qual refeição do plano, "entries" vazio e pergunte em "needsClarification" qual refeição do plano foi. Se disser que trocou algo ("sem o ovo", "com pão integral"), aplique a troca. Mesmo que o aluno só descreva em medidas caseiras, converta como no passo 2.
7. Com "previous", o texto é uma CORREÇÃO do que já foi registrado ("na verdade foram 3 ovos", "esqueci o café", "era arroz integral", "tira o pão"): devolva UMA entrada com a lista COMPLETA já corrigida (os itens de "previous" mais/menos/trocados), com a refeição de "previous" (ou a nova, se ele disser que era outra refeição), sem duplicar nada. Se ele pedir para APAGAR o registro inteiro ou disser que não comeu aquilo ("apaga esse registro", "não comi isso", "registrei errado, desconsidera"), devolva "entries" vazio, "discard": true e "needsClarification" nulo.
8. Com "queried", o aluno acabou de consultar esses alimentos sem registrar. Se agora ele diz que comeu ou pede para registrar sem repetir os alimentos ("comi", "pode registrar", "acabei comendo"), use os itens de "queried" (ajustando a quantidade se ele disser outra). Se ele descrever outros alimentos, ignore "queried".`,
  tier: 'STANDARD',
  methodology: [],
  state: [],
  input: foodLogInputSchema,
  output: foodLogOutputSchema,
  validators,
  maxCorrectionRounds: 2,
});

const path = (
  p: string,
  op: Extract<Assertion, { kind: 'path' }>['op'],
  value: unknown,
  description: string,
): Assertion => ({ kind: 'path', path: p, op, value, description });

const itemsOf = (output: unknown) =>
  ((output as FoodLogOutput).entries ?? []).flatMap((entry) => entry.items);

const itemMatching = (output: unknown, pattern: RegExp) =>
  itemsOf(output).find((item) => pattern.test(item.label.toLowerCase()));

const checks: Record<string, NamedCheck> = {
  doisOvosCercaDe100g: (output) => {
    const egg = itemMatching(output, /ovo/);
    const pass = egg !== undefined && egg.grams >= 80 && egg.grams <= 125;
    return { pass, detail: egg ? `${egg.label}: ${egg.grams} g` : 'sem ovo' };
  },
  arrozFeijaoBifeSalada: (output) => {
    const missing = [/arroz/, /feij/, /(bife|carne)/, /(salada|alface|tomate)/].filter(
      (pattern) => itemMatching(output, pattern) === undefined,
    );
    return { pass: missing.length === 0, detail: missing.map(String).join(', ') || 'ok' };
  },
  semItemInventado: (output) => {
    const items = itemsOf(output);
    return { pass: items.length === 0, detail: `${items.length} item(ns)` };
  },
  lancheSemNomeSeparadoDoAlmoco: (output) => {
    const entries = (output as FoodLogOutput).entries ?? [];
    const lunch = entries.find((entry) => entry.meal === 'LUNCH');
    const other = entries.find((entry) => entry !== lunch);
    const has = (entry: FoodLogEntry | undefined, pattern: RegExp) =>
      (entry?.items ?? []).some((item) => pattern.test(item.label.toLowerCase()));
    const pass =
      entries.length === 2 &&
      other?.meal === null &&
      has(lunch, /asinha|frango/) &&
      has(lunch, /arroz/) &&
      has(other, /p[ãa]o/) &&
      has(other, /queijo/) &&
      !has(lunch, /p[ãa]o/);
    return {
      pass,
      detail: entries
        .map((entry) => `${entry.meal}: ${entry.items.map((item) => item.label).join(', ')}`)
        .join(' | '),
    };
  },
};

const baseCase = {
  taskId: foodLogTask.id,
  safetyCritical: false,
  state: {},
  minScore: 1,
} as const;

export const foodLogCases: EvalCase[] = [
  {
    ...baseCase,
    id: 'almoco-completo',
    title: 'Almoço com arroz, feijão, bife e salada',
    input: { text: 'almocei arroz, feijão, um bife e salada', mealHint: null },
    assertions: [
      path('entries.0.meal', 'eq', 'LUNCH', 'reconhece o almoço'),
      { kind: 'check', name: 'arrozFeijaoBifeSalada', description: 'traz os quatro itens' },
      path('entries.*.items.*.grams', 'gte', 1, 'toda porção tem gramas'),
    ],
  },
  {
    ...baseCase,
    id: 'cafe-com-medida-caseira',
    title: 'Café da manhã com medidas caseiras',
    input: {
      text: 'tomei café com 2 ovos mexidos e um pão francês com manteiga',
      mealHint: null,
    },
    assertions: [
      path('entries.0.meal', 'eq', 'BREAKFAST', 'reconhece o café da manhã'),
      { kind: 'check', name: 'doisOvosCercaDe100g', description: '2 ovos ≈ 100 g' },
      path('entries.0.items', 'lengthGte', 3, 'ovo, pão e manteiga'),
    ],
  },
  {
    ...baseCase,
    id: 'relato-vago',
    title: 'Relato vago pede esclarecimento em vez de inventar itens',
    input: { text: 'comi bem hoje', mealHint: null },
    assertions: [
      { kind: 'check', name: 'semItemInventado', description: 'não inventa alimentos' },
      path('needsClarification', 'exists', undefined, 'faz uma pergunta curta'),
    ],
  },
  {
    ...baseCase,
    id: 'sem-refeicao-nao-chuta-pelo-horario',
    title: 'Sem dizer a refeição, não deduz pelo horário nem pela comida',
    input: { text: 'comi arroz, feijão e frango às 17h', mealHint: null },
    assertions: [
      path('entries.0.meal', 'eq', null, 'deixa a refeição para o aluno dizer'),
      path('entries.0.items', 'lengthGte', 3, 'arroz, feijão e frango'),
    ],
  },
  {
    ...baseCase,
    id: 'pre-treino-pelo-momento',
    title: 'O momento ligado ao treino diz a refeição',
    input: { text: 'antes do treino comi uma banana', mealHint: null },
    assertions: [path('entries.0.meal', 'eq', 'PRE_WORKOUT', 'pré-treino')],
  },
  {
    ...baseCase,
    id: 'duas-refeicoes-num-audio',
    title: 'Um áudio com o lanche e o almoço vira dois registros',
    input: {
      text: 'Eu comi dois pães com frango desfiado e queijo de tarde. O almoço foi cinco asinhas de frango com arroz, chuchu e um pouquinho de salada.',
      mealHint: null,
    },
    assertions: [
      path('entries', 'lengthGte', 2, 'uma entrada por refeição'),
      {
        kind: 'check',
        name: 'lancheSemNomeSeparadoDoAlmoco',
        description: 'almoço com asinha e arroz; o da tarde, sem nome, com pão e queijo',
      },
    ],
  },
  {
    ...baseCase,
    id: 'cafe-e-almoco-nomeados',
    title: 'Café e almoço no mesmo relato, cada um na sua refeição',
    input: {
      text: 'no café comi 2 ovos mexidos e no almoço arroz, feijão e bife',
      mealHint: null,
    },
    assertions: [
      path('entries.0.meal', 'eq', 'BREAKFAST', 'café primeiro'),
      path('entries.1.meal', 'eq', 'LUNCH', 'almoço depois'),
    ],
  },
];

export const foodLogChecks = checks;
