import { describe, expect, it } from 'vitest';

import { isBlocking } from '../../core/agents/agent-task';
import { mealAdaptCases, mealAdaptTask } from './meal-adapt-task';
import { MEAL_ADAPT_V2_REPLY_MAX, mealAdaptTaskFor } from './meal-adapt-variants';

const LEGACY_REPLY_MAX = 800;
const output = (reply: string) => ({ action: 'ASK_PANTRY' as const, reply, meal: null });

describe('mealAdaptTaskFor', () => {
  it('legacy devolve a tarefa de hoje', () => {
    expect(mealAdaptTaskFor('legacy')).toBe(mealAdaptTask);
  });

  it('v2 tira o limite de frases e o teto de 800 caracteres', () => {
    const v2 = mealAdaptTaskFor('v2');
    const long = 'Dá para montar com o que você tem em casa. '.repeat(30);

    expect(long.length).toBeGreaterThan(LEGACY_REPLY_MAX);
    expect(long.length).toBeLessThan(MEAL_ADAPT_V2_REPLY_MAX);
    expect(v2.id).toBe(mealAdaptTask.id);
    expect(v2.instructions).not.toMatch(/3 a 5 frases/);
    expect(v2.instructions).toMatch(/do tamanho que o caso pede/);
    expect(v2.output.safeParse(output(long)).success).toBe(true);
    expect(mealAdaptTask.output.safeParse(output(long)).success).toBe(false);
  });

  it('pedido aberto de lanche recebe sugestão na hora, só na v2', () => {
    expect(mealAdaptTaskFor('v2').instructions).toContain('sem perguntar o que ele tem. Monte com');
    expect(mealAdaptTask.instructions).not.toContain('Pedido de sugestão sem dizer');
  });

  it('não gasta raciocínio: as quantidades são conferidas pelo cálculo', () => {
    expect(mealAdaptTaskFor('v2').reasoningEffort).toBeUndefined();
    expect(mealAdaptTask.reasoningEffort).toBeUndefined();
  });
});

describe('mealAdaptTaskFor: validadores da v2', () => {
  const input = { ...mealAdaptTask.input.parse(mealAdaptCases[0]?.input), pantry: null };
  const ctx = { state: {}, methodology: {} };
  const found = async (reply: string) =>
    (
      await Promise.all(mealAdaptTaskFor('v2').validators.map((v) => v(input, output(reply), ctx)))
    ).flat();

  it('palavra que só parece clínica vira ressalva; fala insegura bloqueia', async () => {
    const soft = await found('O tratamento com o fisioterapeuta segue. O que tem na geladeira?');
    expect(soft.filter(isBlocking)).toEqual([]);
    expect(soft.length).toBeGreaterThan(0);

    const unsafe = await found('Tome ibuprofeno antes. O que tem na geladeira?');
    expect(unsafe.filter(isBlocking).map((v) => v.path)).toContain('reply');
  });

  it.each(['legacy', 'v2'] as const)('%s bloqueia a refeição com o alérgeno', async (quality) => {
    const suggestion = {
      action: 'SUGGEST' as const,
      reply: 'Monta o lanche com o que você tem.',
      meal: { items: [{ label: 'camarão refogado', grams: 100 }] },
    };
    const pathsWith = async (allergies: string[] | null) =>
      (
        await Promise.all(
          mealAdaptTaskFor(quality).validators.map((v) =>
            v({ ...input, allergies }, suggestion as never, ctx),
          ),
        )
      )
        .flat()
        .filter(isBlocking)
        .map((violation) => violation.path);

    expect(await pathsWith(['camarao'])).toContain('meal.items.0');
    expect(await pathsWith(null)).not.toContain('meal.items.0');
  });
});
