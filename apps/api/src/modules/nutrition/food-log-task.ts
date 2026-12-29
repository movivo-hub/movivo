import { z } from 'zod';

import { mealSlotSchema } from '@movivo/shared';

import { defineAgentTask, type Validator, type Violation } from '../../core/agents/agent-task';
import type { Assertion, EvalCase, NamedCheck } from '../../core/agents/eval-case';
import { outputLanguageViolations } from '../planning/tasks/common';
import { shareDishWeight } from './dish-weight';

const portionSchema = z.object({ label: z.string().max(80), grams: z.number() });

export const foodLogInputSchema = z.object({
  text: z.string().trim().min(2).max(1_000),
  mealHint: mealSlotSchema.nullable(),
  plan: z
    .array(
      z.object({
        slot: mealSlotSchema,
        options: z
          .array(
            z.object({
              title: z.string().max(80),
              items: z.array(portionSchema).max(10),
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
      items: z.array(portionSchema).max(20),
    })
    .nullish(),
  queried: z
    .array(z.object({ label: z.string().max(120), grams: z.number() }))
    .max(20)
    .nullish(),
  usual: z.array(portionSchema).max(40).nullish(),
  recent: z
    .array(
      z.object({
        day: z.enum(['HOJE', 'ONTEM']),
        meal: mealSlotSchema,
        items: z.array(portionSchema).max(20),
      }),
    )
    .max(12)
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
  repeated: z.boolean().nullish(),
});
export type FoodLogOutput = z.infer<typeof foodLogOutputSchema>;

const validators: Validator<FoodLogInput, FoodLogOutput>[] = [
  (input, output) => {
    const violations: Violation[] = [];
    if (output.discard && !input.previous) {
      violations.push({ path: 'discard', message: 'só se apaga um registro que já existe' });
    }
    if (output.repeated && !input.previous) {
      violations.push({ path: 'repeated', message: 'só numa correção do que já foi registrado' });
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
2. Porção em gramas. Medida declarada ("200 g") → DECLARED. Medida caseira → HOUSEHOLD_MEASURE e converta (referências: colher de sopa de arroz cozido ≈ 25 g; concha de feijão ≈ 90 g; fatia de pão de forma ≈ 25 g; pão francês ≈ 50 g; ovo ≈ 50 g; copo de leite ≈ 200 g; banana média ≈ 100 g; filé de frango médio ≈ 120 g; bife médio ≈ 100 g; colher de chá de azeite ≈ 4 g; bisnaguinha ≈ 20 g; pão de queijo pequeno ≈ 20 g; fatia de queijo ≈ 30 g; fatia de bolo ≈ 100 g). Sem medida nenhuma → ESTIMATED com uma porção típica de adulto. Peso declarado de um prato com mais de um alimento ("230 g de macarrão com carne", "300 g de arroz com feijão", "180 g de frango com batata e molho") é o peso do prato TODO: reparta entre os itens sem passar do total declarado.
3. "meal" de cada entrada: use "mealHint" se vier (ele vale para relato de uma refeição só); senão, SÓ a refeição que o aluno disser com palavras: o nome dela ("almocei", "no café", "jantei", "lanche da tarde", "ceia") ou o momento ligado ao treino ou ao sono ("antes do treino" = pré-treino, "depois do treino" = pós-treino, "antes de dormir" = ceia). NUNCA deduza a refeição pela hora ("às 17h", "agora") nem pelo tipo de comida (pão com ovo não é café da manhã por si só; muita gente almoça às 17h): se ele não disser qual refeição foi, "meal": null, e o sistema pergunta a ele. Nome da refeição com erro de digitação vale ("cadê da manhã" é café da manhã). Período do dia sem o nome da refeição ("de tarde", "à noite", "de manhã") também é null: o sistema pergunta. O aluno pode registrar QUALQUER coisa que comeu ou bebeu, a qualquer hora, mesmo fora das refeições do plano (uma fruta, um doce, um café com leite, um beliscado): registre do mesmo jeito, sem exigir que esteja no cardápio. Sobremesa faz parte de uma refeição: "sobremesa do almoço" vai no almoço; "Sobremesa:" logo depois de uma refeição que o relato nomeia ("Almoço: arroz e frango. Sobremesa: bolo") entra na MESMA entrada dessa refeição, nunca numa entrada à parte. Sobremesa sem nenhuma refeição nomeada no relato → null. Comparar com outra refeição ("igual ao do almoço", "o mesmo de ontem", "sobrou do jantar") diz O QUE ele comeu, e não em qual refeição: copie os alimentos daquele registro em "recent" (com as gramas de lá, se ele não disser outras) e tire "meal" só das outras palavras dele.
4. Se o relato for vago demais para qualquer item ("comi bem"), "entries" vazio e uma pergunta curta em "needsClarification". Não invente alimentos.
5. Não comente se a refeição é boa ou ruim, não diga calorias (o sistema mostra os números). Em "needsClarification" nunca diga que não informa calorias: pergunte só o que falta para registrar.
6. "Comi o que estava no plano" / "segui o cardápio" / "a opção B": use "plan" na refeição que ele disser (passo 3) e copie os itens e gramas daquela opção (a primeira, se ele não disser qual opção). Se ele não disser de qual refeição do plano, "entries" vazio e pergunte em "needsClarification" qual refeição do plano foi. Se disser que trocou algo ("sem o ovo", "com pão integral"), aplique a troca. Mesmo que o aluno só descreva em medidas caseiras, converta como no passo 2.
7. Com "previous", o texto é uma CORREÇÃO do que já foi registrado ("na verdade foram 3 ovos", "esqueci o café", "era arroz integral", "tira o pão"): devolva UMA entrada com a lista COMPLETA já corrigida (os itens de "previous" mais/menos/trocados), com a refeição de "previous" (ou a nova, se ele disser que era outra refeição), sem duplicar nada. Um alimento dito sozinho e parecido com os da lista é o nome certo dele: troque, sem somar ("iogurte de morango" com iogurte natural e morango na lista = um item só, iogurte de morango). Se ele disser que o peso já inclui o molho, os acompanhamentos ou o preparo todo, reparta esse peso entre os itens daquele preparo. Se ele disser que a mesma refeição foi contada mais de uma vez ("você contou dois lanches, foi um só"), devolva a lista certa e "repeated": true. Citar uma refeição para dizer que NÃO comeu nela ("não comi nada no lanche da tarde") não troca a refeição: mantenha a de "previous". Se ele pedir para APAGAR o registro inteiro ou disser que não comeu aquilo ("apaga esse registro", "não comi isso", "registrei errado, desconsidera"), devolva "entries" vazio, "discard": true e "needsClarification" nulo.
8. Com "queried", o aluno acabou de consultar esses alimentos sem registrar. Se agora ele diz que comeu ou pede para registrar sem repetir os alimentos ("comi", "pode registrar", "acabei comendo"), use os itens de "queried" (ajustando a quantidade se ele disser outra). Se ele descrever outros alimentos, ignore "queried".
9. Alimento dito sem variedade nem marca ("banana", "arroz", "iogurte") é o que ele costuma comer: use o mais recente de "usual". Sem ele em "usual", use a variedade mais comum no Brasil (banana prata, arroz branco, feijão carioca, leite integral, pão francês). Variedade incomum ("banana figo"), mesmo que apareça em "usual" ou em "plan", só entra quando ele disser o nome dela. Sem medida nenhuma, a porção é a de "usual" (ESTIMATED).`,
  tier: 'STANDARD',
  methodology: [],
  state: [],
  input: foodLogInputSchema,
  output: foodLogOutputSchema,
  repair: ({ text }, output) => ({
    ...output,
    entries: output.entries.map((entry) => ({
      ...entry,
      items: shareDishWeight(text, entry.items),
    })),
  }),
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
  sobremesaNoAlmoco: (output) => {
    const entries = (output as FoodLogOutput).entries ?? [];
    const cake = (entry: FoodLogEntry) =>
      entry.items.some((item) => /bolo/.test(item.label.toLowerCase()));
    const lunch = entries.find((entry) => entry.meal === 'LUNCH');
    const pass =
      lunch !== undefined && cake(lunch) && entries.every((e) => e === lunch || !cake(e));
    return {
      pass,
      detail: entries
        .map((entry) => `${entry.meal}: ${entry.items.map((item) => item.label).join(', ')}`)
        .join(' | '),
    };
  },
  duasBisnaguinhasCercaDe40g: (output) => {
    const bread = itemMatching(output, /bisnaguinha/);
    const pass = bread !== undefined && bread.grams >= 30 && bread.grams <= 60;
    return { pass, detail: bread ? `${bread.label}: ${bread.grams} g` : 'sem bisnaguinha' };
  },
  pratoNaoPassaDoPesoDeclarado: (output) => {
    const total = itemsOf(output)
      .filter((item) => /macarr|carne/.test(item.label.toLowerCase()))
      .reduce((sum, item) => sum + item.grams, 0);
    return { pass: total >= 200 && total <= 250, detail: `macarrão com carne: ${total} g` };
  },
  bananaDeVariedadeComum: (output) => {
    const banana = itemMatching(output, /banana/);
    return {
      pass: banana !== undefined && !/figo|ouro|maçã|maca/.test(banana.label.toLowerCase()),
      detail: banana?.label ?? 'sem banana',
    };
  },
  leiteQueEleCostumaTomar: (output) => {
    const milk = itemMatching(output, /leite/);
    const pass = milk !== undefined && /desnatado/.test(milk.label.toLowerCase());
    return { pass, detail: milk ? `${milk.label}: ${milk.grams} g` : 'sem leite' };
  },
  soPaoDeQueijo: (output) => {
    const [only, ...others] = itemsOf(output);
    const pass = others.length === 0 && /p[ãa]o de queijo/.test(only?.label.toLowerCase() ?? '');
    return {
      pass,
      detail: itemsOf(output)
        .map((item) => item.label)
        .join(', '),
    };
  },
  molhoDentroDosCentoECinquenta: (output) => {
    const grams = (pattern: RegExp) => itemMatching(output, pattern)?.grams ?? 0;
    const dish = grams(/alm[ôo]ndega/) + grams(/molho/);
    const pass = dish >= 140 && dish <= 160 && grams(/arroz/) === 100;
    return { pass, detail: `almôndega com molho: ${dish} g; arroz: ${grams(/arroz/)} g` };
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
    id: 'dia-inteiro-com-erro-de-digitacao',
    title: 'Dia inteiro numa mensagem, com o nome da refeição digitado errado',
    input: {
      text: 'Cadê da manhã\n200g bolo de cenoura\nAlmoço\n150g de arroz branco\n90g de frango grelhado\nLanche da tarde\n1 iogurte natural',
      mealHint: null,
    },
    assertions: [
      path('entries', 'lengthGte', 3, 'uma entrada por refeição'),
      path('entries.*.meal', 'contains', 'BREAKFAST', 'o erro de digitação não muda a refeição'),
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
  {
    ...baseCase,
    id: 'sobremesa-entra-no-almoco',
    title: 'Sobremesa depois do almoço entra no almoço, sem virar refeição sem nome',
    input: {
      text: 'Café da manhã: 2 bisnaguinhas com margarina e uma fatia de queijo branco.\n\nAlmoço: aproximadamente 230g de macarrão com carne, duas coxas de frango com pele.\n\nSobremesa: duas fatias de bolo de 150g cada, uma de brigadeiro e uma de prestígio.',
      mealHint: null,
    },
    assertions: [
      path('entries', 'lengthGte', 2, 'café e almoço'),
      path('entries', 'lengthLte', 2, 'a sobremesa não vira uma terceira refeição'),
      path('entries.*.meal', 'neq', null, 'nenhuma refeição fica sem nome'),
      { kind: 'check', name: 'sobremesaNoAlmoco', description: 'os bolos vão no almoço' },
      { kind: 'check', name: 'duasBisnaguinhasCercaDe40g', description: '2 bisnaguinhas ≈ 40 g' },
      {
        kind: 'check',
        name: 'pratoNaoPassaDoPesoDeclarado',
        description: '230 g de macarrão com carne é o prato todo',
      },
    ],
  },
  {
    ...baseCase,
    id: 'correcao-com-refeicao-negada',
    title: 'Dizer que não comeu no lanche não leva o almoço para o lanche',
    input: {
      text: 'esqueci a sobremesa: uma fatia de bolo de 150 g. Não comi nada no lanche da tarde',
      mealHint: null,
      previous: {
        meal: 'LUNCH',
        items: [
          { label: 'macarrão cozido', grams: 180 },
          { label: 'coxa de frango com pele', grams: 200 },
        ],
      },
    },
    assertions: [
      path('entries.0.meal', 'eq', 'LUNCH', 'continua no almoço'),
      path('entries.0.items', 'lengthGte', 3, 'macarrão, frango e bolo'),
      path('entries', 'lengthLte', 1, 'uma entrada só'),
    ],
  },
  {
    ...baseCase,
    id: 'comparacao-nao-diz-a-refeicao',
    title: '"Igual do almoço" diz o preparo, não a refeição',
    input: {
      text: '110 g de peixe igual do almoço e 90 g de mandioca cozida',
      mealHint: null,
      recent: [{ day: 'HOJE', meal: 'LUNCH', items: [{ label: 'tilápia grelhada', grams: 140 }] }],
    },
    assertions: [
      path('entries.0.meal', 'eq', null, 'a refeição fica para o aluno dizer'),
      path('entries.0.items', 'lengthGte', 2, 'peixe e mandioca'),
    ],
  },
  {
    ...baseCase,
    id: 'jantar-igual-ao-almoco',
    title: 'Jantou o mesmo do almoço: copia os alimentos para o jantar',
    input: {
      text: 'jantei o mesmo do almoço',
      mealHint: null,
      recent: [
        {
          day: 'HOJE',
          meal: 'LUNCH',
          items: [
            { label: 'arroz integral cozido', grams: 120 },
            { label: 'lentilha cozida', grams: 100 },
            { label: 'tilápia grelhada', grams: 140 },
          ],
        },
      ],
    },
    assertions: [
      path('entries.0.meal', 'eq', 'DINNER', 'vai para o jantar'),
      path('entries.0.items', 'lengthGte', 3, 'os três alimentos do almoço'),
    ],
  },
  {
    ...baseCase,
    id: 'banana-sem-variedade',
    title: 'Banana sem variedade é a mais comum, mesmo que o plano traga outra',
    input: {
      text: 'lanche da manhã: 1 banana',
      mealHint: null,
      plan: [
        {
          slot: 'MORNING_SNACK',
          options: [
            { title: 'Fruta com aveia', items: [{ label: 'Banana figo crua', grams: 100 }] },
          ],
        },
      ],
    },
    assertions: [
      path('entries.0.meal', 'eq', 'MORNING_SNACK', 'lanche da manhã'),
      { kind: 'check', name: 'bananaDeVariedadeComum', description: 'não assume variedade rara' },
    ],
  },
  {
    ...baseCase,
    id: 'leite-de-costume',
    title: 'Alimento sem tipo é o que ele costuma tomar',
    input: {
      text: 'café da manhã: 1 copo de leite e 1 pão francês',
      mealHint: null,
      usual: [
        { label: 'Leite desnatado', grams: 250 },
        { label: 'Pão francês', grams: 50 },
      ],
    },
    assertions: [
      { kind: 'check', name: 'leiteQueEleCostumaTomar', description: 'usa o leite de costume' },
    ],
  },
  {
    ...baseCase,
    id: 'nome-solto-corrige-o-item',
    title: 'Nome de alimento solto troca os itens parecidos, sem somar',
    input: {
      text: 'pão de queijo',
      mealHint: null,
      previous: {
        meal: 'AFTERNOON_SNACK',
        items: [
          { label: 'pão francês', grams: 50 },
          { label: 'queijo minas', grams: 30 },
        ],
      },
    },
    assertions: [{ kind: 'check', name: 'soPaoDeQueijo', description: 'um item só' }],
  },
  {
    ...baseCase,
    id: 'peso-ja-inclui-o-molho',
    title: 'O peso já incluía o molho: reparte entre os itens do preparo',
    input: {
      text: 'os 150 g já são da almôndega com o molho',
      mealHint: null,
      previous: {
        meal: 'LUNCH',
        items: [
          { label: 'almôndega de carne', grams: 150 },
          { label: 'molho de tomate', grams: 60 },
          { label: 'arroz branco cozido', grams: 100 },
        ],
      },
    },
    assertions: [
      {
        kind: 'check',
        name: 'molhoDentroDosCentoECinquenta',
        description: 'almôndega e molho somam 150 g; o arroz não muda',
      },
    ],
  },
  {
    ...baseCase,
    id: 'refeicao-contada-duas-vezes',
    title: 'Reclamou de refeição duplicada: mantém a lista e marca a repetição',
    input: {
      text: 'você contou dois cafés da manhã, eu tomei um só',
      mealHint: null,
      previous: { meal: 'BREAKFAST', items: [{ label: 'ovo mexido', grams: 100 }] },
    },
    assertions: [
      path('repeated', 'eq', true, 'marca que foi contada duas vezes'),
      path('entries.0.items', 'lengthLte', 1, 'não soma nada'),
    ],
  },
];

export const foodLogChecks = checks;
