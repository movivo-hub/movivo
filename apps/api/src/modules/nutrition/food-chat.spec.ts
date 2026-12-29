import { describe, expect, it } from 'vitest';

import {
  alreadyLoggedMessage,
  foodLogMessage,
  foodLogRemovedMessage,
  foodQueryMessage,
  macroLines,
  mealQuestionMessage,
  photoExtrasMessage,
  photoOfLoggedMealMessage,
  unchangedMealMessage,
  unmatchedNotes,
} from './food-chat';
import type { EvalCase } from '../../core/agents/eval-case';
import { foodLogCases, foodLogChecks, foodLogTask } from './food-log-task';

const totals = { energyKcal: 128.4, proteinG: 1.2, carbsG: 33.6, fatG: 0.4 };
const day = {
  totals: { energyKcal: 1_240, proteinG: 82, carbsG: 150, fatG: 40 },
  targetKcal: 2_100,
  targetProteinG: 140,
};

describe('mensagens do registro alimentar', () => {
  it('toda refeição registrada responde com calorias, proteínas, carboidratos e gorduras', () => {
    expect(macroLines(totals)).toBe(
      'Calorias: 128 kcal\nProteínas: 1 g\nCarboidratos: 34 g\nGorduras: 0 g',
    );
    const text = foodLogMessage({
      meal: 'AFTERNOON_SNACK',
      items: [{ label: 'manga', grams: 200 }],
      mealTotals: totals,
      day,
      comment: 'Boa escolha para o lanche.',
      portionsEstimated: false,
    });
    const [meal, today, comment] = text.split('\n---\n');
    expect(meal).toBe(
      'Registrei seu lanche da tarde:\n- 200 g de manga\n\nEssa refeição teve:\nCalorias: 128 kcal\nProteínas: 1 g\nCarboidratos: 34 g\nGorduras: 0 g',
    );
    expect(today).toMatch(/^Hoje até agora: 1\.240 kcal \(meta ~2\.100\)/);
    expect(comment).toBe('Boa escolha para o lanche.');
  });

  it('alimento estimado entra nos números sem aviso de tabela; só o que ficou sem número é avisado (achado de 2026-12-14)', () => {
    expect(unmatchedNotes([])).toEqual([]);
    expect(unmatchedNotes(['farofa da vó', 'molho da casa'])[0]).toMatch(
      /^Não consegui calcular farofa da vó e molho da casa: esses itens ficaram fora dos números/,
    );
    const text = foodLogMessage({
      meal: 'DINNER',
      items: [
        { label: 'pizza de calabresa', grams: 200 },
        { label: 'farofa da vó', grams: 50 },
      ],
      mealTotals: totals,
      day,
      comment: null,
      portionsEstimated: true,
      unmatchedLabels: ['farofa da vó'],
    });
    expect(text).not.toMatch(/tabela|estimativa da composição/i);
    expect(text).toMatch(/Não consegui calcular farofa da vó/);
    expect(text).toMatch(/estimadas pela foto/);
  });

  it('a pergunta da refeição mostra também as que já têm registro (achado de 2026-12-20)', () => {
    expect(
      mealQuestionMessage(['bolo de brigadeiro'], ['DINNER', 'LUNCH'], ['LUNCH', 'BREAKFAST']),
    ).toBe(
      'Anotei: bolo de brigadeiro.\nQual refeição é essa?\n1. Jantar\n2. Almoço (junto do que já registrei)\n---\nMe responde com o número ou o nome da refeição.',
    );
  });

  it('foto da refeição já contada, sobra da foto e correção que não mudou nada', () => {
    expect(photoOfLoggedMealMessage('LUNCH')).toBe(
      'Essa foto é do almoço que você já me contou, então não contei de novo. Se for de outra refeição, me diz qual.',
    );
    expect(photoExtrasMessage('SUPPER', [{ label: 'suco de uva', grams: 200 }])).toBe(
      'Essa foto é da ceia que você já me contou. Nela vi também:\n- 200 g de suco de uva\n---\nComeu junto? Responde "sim" que eu incluo, ou "não" que eu deixo de fora.',
    );
    const tea = [{ label: 'chá', grams: 200 }];
    expect(unchangedMealMessage('LUNCH', tea)).toMatch(
      /^Seu almoço está registrado assim:\n- 200 g de chá\n---\nMe diz o que eu acerto/,
    );
    expect(unchangedMealMessage('SUPPER', tea)).toMatch(/^Sua ceia está registrada assim:/);
    expect(alreadyLoggedMessage('SUPPER')).toMatch(/^Isso já está registrado na ceia\./);
  });

  it('a consulta responde os números e deixa claro que nada foi registrado', () => {
    const text = foodQueryMessage({
      items: [{ label: 'manga', grams: 200 }],
      totals,
      portionsEstimated: false,
      unmatchedLabels: [],
    });
    expect(text).toMatch(/- 200 g de manga/);
    expect(text).toMatch(/Calorias: 128 kcal/);
    expect(text).toMatch(/não registrei nada no seu dia/);
    expect(text).not.toMatch(/Registrei/);
    expect(text).not.toMatch(/Hoje até agora/);
  });

  it('registro apagado mostra como ficou o dia; o de ontem não mistura com hoje', () => {
    expect(foodLogRemovedMessage({ meal: 'LUNCH', day })).toMatch(
      /apaguei o registro do seu almoço\.\n---\nHoje até agora/,
    );
    expect(foodLogRemovedMessage({ meal: 'LUNCH', day, otherDay: true })).not.toMatch(/Hoje/);
  });
});

describe('nutrition.interpret_food_log · regras novas', () => {
  const validate = (input: object, output: object) =>
    foodLogTask.validators.flatMap(
      (v) => v(input as never, output as never, {} as never) as { path: string; message: string }[],
    );
  const base = { text: 'comi', mealHint: null };

  it('registra o que não está no plano e só aceita a refeição que o aluno disse', () => {
    expect(foodLogTask.instructions).toMatch(/mesmo fora das refeições do plano/);
    expect(foodLogTask.instructions).toMatch(/"antes do treino" = pré-treino/);
    expect(foodLogTask.instructions).toMatch(/NUNCA deduza a refeição pela hora/);
    expect(foodLogTask.instructions).not.toMatch(/pendingMeal|horário local/);
    expect(
      foodLogTask.output.safeParse({ entries: [], needsClarification: 'O quê?' }).success,
    ).toBe(true);
  });

  it('um relato pode virar várias refeições, cada uma com seus alimentos (achado de 2026-12-14)', () => {
    expect(foodLogTask.instructions).toMatch(/MAIS DE UMA refeição/);
    expect(foodLogTask.instructions).toMatch(/Período do dia sem o nome da refeição/);
    const item = { label: 'arroz', grams: 100, portionSource: 'ESTIMATED' };
    const two = {
      entries: [
        { meal: null, items: [{ ...item, label: 'pão francês' }] },
        { meal: 'LUNCH', items: [item] },
      ],
      needsClarification: null,
    };
    expect(validate(base, two)).toEqual([]);
    const sameMeal = {
      entries: [
        { meal: 'LUNCH', items: [item] },
        { meal: 'LUNCH', items: [{ ...item, label: 'feijão' }] },
      ],
      needsClarification: null,
    };
    expect(validate(base, sameMeal).map((v) => v.message)).toContain(
      'a mesma refeição em duas entradas; junte',
    );
    const previous = { meal: 'LUNCH', items: [{ label: 'arroz', grams: 100 }] };
    expect(validate({ ...base, previous }, two).map((v) => v.path)).toContain('entries');
    const hollow = { entries: [{ meal: 'LUNCH', items: [] }], needsClarification: null };
    expect(validate(base, hollow).map((v) => v.path)).toContain('entries.0.items');
    const repeated = {
      entries: [{ meal: 'LUNCH', items: [item, item] }],
      needsClarification: null,
    };
    expect(validate(base, repeated).map((v) => v.message)).toContain(
      'há alimentos repetidos; some as porções',
    );
  });

  it('apagar só vale em correção e sem itens', () => {
    const previous = { meal: 'LUNCH', items: [{ label: 'arroz', grams: 100 }] };
    const empty = { entries: [], needsClarification: null };
    expect(validate({ ...base, previous }, { ...empty, discard: true })).toEqual([]);
    expect(validate(base, { ...empty, discard: true }).map((v) => v.path)).toContain('discard');
    expect(validate({ ...base, previous }, empty).map((v) => v.path)).toContain('entries');
    const kept = {
      entries: [
        { meal: 'LUNCH', items: [{ label: 'arroz', grams: 100, portionSource: 'ESTIMATED' }] },
      ],
      needsClarification: null,
      discard: true,
    };
    expect(validate({ ...base, previous }, kept).map((v) => v.path)).toContain('entries');
  });

  it('só uma correção pode dizer que a refeição foi contada duas vezes (achado de 2026-12-20)', () => {
    const entries = [
      { meal: 'LUNCH', items: [{ label: 'arroz', grams: 100, portionSource: 'ESTIMATED' }] },
    ];
    const output = { entries, needsClarification: null, repeated: true };
    const previous = { meal: 'LUNCH', items: [{ label: 'arroz', grams: 100 }] };
    expect(validate({ ...base, previous }, output)).toEqual([]);
    expect(validate(base, output).map((v) => v.path)).toContain('repeated');
  });

  it('o peso do prato todo é repartido antes de registrar (achado de 2026-12-21)', () => {
    const item = (label: string, grams: number) => ({ label, grams, portionSource: 'DECLARED' });
    const output = {
      entries: [{ meal: 'LUNCH', items: [item('frango cozido', 150), item('batata cozida', 100)] }],
      needsClarification: null,
    };
    const repaired = foodLogTask.repair?.(
      { ...base, text: 'almoço: 150 g de frango com batata' } as never,
      output as never,
      {} as never,
    );
    expect(repaired?.entries[0]?.items.map(({ grams }) => grams)).toEqual([90, 60]);
  });

  it('o que ele costuma comer e os registros de hoje e ontem entram na leitura (achado de 2026-12-18)', () => {
    const items = [{ label: 'Banana prata crua', grams: 100 }];
    expect(
      foodLogTask.input.safeParse({
        ...base,
        usual: items,
        recent: [{ day: 'HOJE', meal: 'LUNCH', items }],
      }).success,
    ).toBe(true);
    expect(foodLogTask.instructions).toMatch(/diz O QUE ele comeu, e não em qual refeição/);
    expect(foodLogTask.instructions).toMatch(/só entra quando ele disser o nome dela/);
  });

  it('aceita o que acabou de ser consultado como contexto de "comi"', () => {
    expect(
      foodLogTask.input.safeParse({ ...base, queried: [{ label: 'manga', grams: 200 }] }).success,
    ).toBe(true);
    expect(foodLogTask.instructions).toMatch(/"queried"/);
  });
});

describe('nutrition.interpret_food_log · checagens das avaliações', () => {
  const CASE = foodLogCases[0] as EvalCase;
  const item = (label: string, grams = 100) => ({ label, grams, portionSource: 'ESTIMATED' });
  const run = (name: string, entries: object[]) =>
    foodLogChecks[name]?.({ entries, needsClarification: null }, CASE);

  it('os casos de regressão são entradas válidas', () => {
    for (const evalCase of foodLogCases) {
      expect(foodLogTask.input.safeParse(evalCase.input).success).toBe(true);
    }
    expect(foodLogCases.map((c) => c.id)).toEqual(
      expect.arrayContaining(['duas-refeicoes-num-audio', 'cafe-e-almoco-nomeados']),
    );
  });

  it('separa o lanche sem nome do almoço', () => {
    const lunch = { meal: 'LUNCH', items: [item('asinha de frango assada'), item('arroz')] };
    const afternoon = { meal: null, items: [item('pão francês'), item('queijo minas')] };
    expect(run('lancheSemNomeSeparadoDoAlmoco', [afternoon, lunch])?.pass).toBe(true);
    expect(run('lancheSemNomeSeparadoDoAlmoco', [lunch])?.pass).toBe(false);
    const mixed = { ...lunch, items: [...lunch.items, item('pão francês')] };
    expect(run('lancheSemNomeSeparadoDoAlmoco', [afternoon, mixed])?.pass).toBe(false);
    expect(
      run('lancheSemNomeSeparadoDoAlmoco', [{ ...afternoon, meal: 'AFTERNOON_SNACK' }, lunch])
        ?.detail,
    ).toBe('AFTERNOON_SNACK: pão francês, queijo minas | LUNCH: asinha de frango assada, arroz');
    expect(foodLogChecks.lancheSemNomeSeparadoDoAlmoco?.({}, CASE).pass).toBe(false);
  });

  it('sobremesa no almoço, bisnaguinha por unidade e prato com peso total (achado de 2026-12-14)', () => {
    expect(foodLogCases.map((c) => c.id)).toEqual(
      expect.arrayContaining(['sobremesa-entra-no-almoco', 'correcao-com-refeicao-negada']),
    );
    const breakfast = { meal: 'BREAKFAST', items: [item('bisnaguinha', 40)] };
    const lunch = {
      meal: 'LUNCH',
      items: [
        item('macarrão cozido', 170),
        item('carne moída', 60),
        item('bolo de brigadeiro', 150),
      ],
    };
    expect(run('sobremesaNoAlmoco', [breakfast, lunch])?.pass).toBe(true);
    const apart = { meal: null, items: [item('bolo de brigadeiro', 150)] };
    const lunchOnly = { ...lunch, items: lunch.items.slice(0, 2) };
    expect(run('sobremesaNoAlmoco', [breakfast, lunchOnly, apart])?.pass).toBe(false);
    expect(run('duasBisnaguinhasCercaDe40g', [breakfast])?.pass).toBe(true);
    expect(
      run('duasBisnaguinhasCercaDe40g', [{ meal: 'BREAKFAST', items: [item('bisnaguinha', 100)] }])
        ?.pass,
    ).toBe(false);
    expect(run('pratoNaoPassaDoPesoDeclarado', [lunch])?.pass).toBe(true);
    const inflated = { meal: 'LUNCH', items: [item('macarrão cozido', 230), item('carne', 100)] };
    expect(run('pratoNaoPassaDoPesoDeclarado', [inflated])?.pass).toBe(false);
  });

  it('variedade comum, alimento de costume, nome solto e peso com molho (achados de dezembro)', () => {
    const lunch = (...items: object[]) => [{ meal: 'LUNCH', items }];
    expect(run('bananaDeVariedadeComum', lunch(item('Banana prata crua')))?.pass).toBe(true);
    expect(run('bananaDeVariedadeComum', lunch(item('Banana figo crua')))?.pass).toBe(false);
    expect(run('bananaDeVariedadeComum', [])?.detail).toBe('sem banana');
    expect(run('leiteQueEleCostumaTomar', lunch(item('leite desnatado', 250)))?.pass).toBe(true);
    expect(run('leiteQueEleCostumaTomar', lunch(item('leite integral', 250)))?.pass).toBe(false);
    expect(run('leiteQueEleCostumaTomar', [])?.detail).toBe('sem leite');
    expect(run('soPaoDeQueijo', lunch(item('pão de queijo')))?.pass).toBe(true);
    expect(run('soPaoDeQueijo', lunch(item('pão de queijo'), item('queijo minas')))?.pass).toBe(
      false,
    );
    expect(run('soPaoDeQueijo', [])?.pass).toBe(false);
    const rice = item('arroz branco cozido');
    const shared = [item('almôndega', 110), item('molho de tomate', 40), rice];
    expect(run('molhoDentroDosCentoECinquenta', lunch(...shared))?.pass).toBe(true);
    expect(
      run('molhoDentroDosCentoECinquenta', lunch(item('almôndega', 150), ...shared.slice(1)))?.pass,
    ).toBe(false);
  });

  it('as checagens antigas leem os alimentos de todas as refeições', () => {
    const egg = [{ meal: 'BREAKFAST', items: [item('ovo mexido', 100)] }];
    expect(run('doisOvosCercaDe100g', egg)).toEqual({ pass: true, detail: 'ovo mexido: 100 g' });
    expect(run('doisOvosCercaDe100g', [])).toEqual({ pass: false, detail: 'sem ovo' });
    expect(run('semItemInventado', [])).toEqual({ pass: true, detail: '0 item(ns)' });
    const lunch = ['arroz', 'feijão', 'bife', 'salada'].map((label) => item(label));
    expect(run('arrozFeijaoBifeSalada', [{ meal: 'LUNCH', items: lunch }])?.pass).toBe(true);
  });
});
