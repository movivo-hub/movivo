import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { readTaskInput } from './task-input';

const task = {
  id: 'teste.entrada',
  input: z.object({
    message: z.string().max(40),
    weight: z.number().max(300),
    sessions: z
      .array(z.object({ title: z.string().max(12), tags: z.array(z.string().max(4)).max(2) }))
      .max(2),
  }),
};

const session = (title: string, tags: string[] = []) => ({ title, tags });

function read(input: z.infer<typeof task.input>) {
  const logger = { warn: vi.fn() };
  return { logger, read: () => readTaskInput(task as never, input, logger) };
}

describe('entrada da tarefa', () => {
  it('dentro do limite passa como veio, sem aviso', () => {
    const input = { message: 'treinei hoje', weight: 80, sessions: [session('Pernas')] };
    const { logger, read: run } = read(input);
    expect(run()).toEqual(input);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('texto e lista acima do limite são encurtados em vez de derrubar a tarefa', () => {
    const { logger, read: run } = read({
      message: 'Dormi pouco. Treinei mesmo assim e senti o joelho no agachamento.',
      weight: 80,
      sessions: [
        session('Corrida longa de domingo', ['zona', 'dois', 'a']),
        session('Pernas'),
        session('Costas'),
      ],
    });
    expect(run()).toEqual({
      message: 'Dormi pouco. Treinei mesmo assim',
      weight: 80,
      sessions: [session('Corrida', ['zona', 'dois']), session('Pernas')],
    });
    expect(logger.warn).toHaveBeenCalledOnce();
    expect(logger.warn).toHaveBeenCalledWith(
      {
        event: 'agent_input_trimmed',
        taskId: 'teste.entrada',
        paths: expect.arrayContaining(['message', 'sessions', 'sessions.0.title']),
      },
      expect.any(String),
    );
  });

  it('o aviso leva só o nome do campo, nunca o que o aluno escreveu', () => {
    const { logger, read: run } = read({
      message: 'segredo '.repeat(20),
      weight: 80,
      sessions: [],
    });
    run();
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('segredo');
  });

  it('número fora do limite e campo faltando continuam sendo erro', () => {
    expect(read({ message: 'ok', weight: 900, sessions: [] }).read).toThrow(z.ZodError);
    expect(read({ message: 'ok', weight: 80 } as never).read).toThrow(z.ZodError);
  });

  it('se encurtar não resolve, o erro aparece', () => {
    const picky = { id: 'teste.id', input: z.object({ id: z.uuid().max(8) }) };
    expect(() => readTaskInput(picky as never, { id: 'a'.repeat(20) }, null)).toThrow(z.ZodError);
    const never = {
      id: 'teste.sempre',
      input: z.custom<string>().superRefine((_value, context) => {
        context.addIssue({ code: 'too_big', origin: 'string', maximum: 3, message: 'grande' });
      }),
    };
    expect(() => readTaskInput(never as never, 'abcdef', null)).toThrow(z.ZodError);
  });
});
