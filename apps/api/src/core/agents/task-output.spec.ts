import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { defineAgentTask } from './agent-task';
import { readTaskOutput } from './task-output';

const task = defineAgentTask({
  id: 'teste.saida',
  role: 'x',
  instructions: 'x',
  tier: 'FAST',
  methodology: [],
  state: [],
  input: z.object({}),
  output: z.object({ days: z.array(z.number()) }),
  validators: [],
  maxCorrectionRounds: 0,
});
const read = (text: string) => readTaskOutput(task, {}, text, { state: {}, methodology: {} });

describe('leitura da saída de uma tarefa', () => {
  it('diz onde está cada campo fora do schema', async () => {
    expect((await read('{"days":[1,"dois"]}')).found).toMatchObject([{ path: 'days.1' }]);
    expect((await read('[1]')).found).toMatchObject([{ path: '(raiz)' }]);
  });

  it('texto sem JSON vira uma violação só', async () => {
    expect((await read('não sei')).found).toEqual([
      { path: '(raiz)', message: 'a resposta não é um JSON válido' },
    ]);
  });
});
