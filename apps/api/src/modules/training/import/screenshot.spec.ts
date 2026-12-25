import { describe, expect, it, vi } from 'vitest';

import type { AgentRunner } from '../../../core/agents/agent-runner';
import { readPrintedWorkout } from './screenshot';

const IMAGE = { mediaType: 'image/jpeg' as const, base64: 'AAAA' };
const METRICS = { distanceMeters: 5_020 };

const read = (output: object, about: Parameters<typeof readPrintedWorkout>[3] = {}) => {
  const run = vi.fn().mockResolvedValue({
    output: { kind: 'RUNNING', metrics: METRICS, confidence: 'HIGH', date: null, ...output },
  });
  const runner = { run } as unknown as AgentRunner;
  return { run, workout: readPrintedWorkout(runner, 'u1', IMAGE, about) };
};

describe('leitura do print de treino', () => {
  it('manda a imagem com a modalidade esperada e o dia de hoje, sem contexto do aluno', async () => {
    const { run, workout } = read({}, { expectedModality: 'RUNNING', today: '2026-12-23' });
    expect(await workout).toEqual({
      modality: 'RUNNING',
      metrics: METRICS,
      confidence: 'HIGH',
      date: null,
    });
    const [, input, context] = run.mock.calls[0] ?? [];
    expect(input).toEqual({ expectedModality: 'RUNNING', today: '2026-12-23' });
    expect(context.images).toEqual([{ type: 'image', ...IMAGE }]);
    expect(await context.sources.methodology()).toEqual({ text: '', versions: {} });
    expect(await context.sources.state()).toEqual({ slices: {}, version: 0 });
  });

  it.each([
    ['STRENGTH', 'STRENGTH'],
    ['CYCLING', 'EXTERNAL_SPORT'],
    ['OTHER', 'EXTERNAL_SPORT'],
  ])('%s conta como %s', async (kind, modality) => {
    expect(await read({ kind }).workout).toMatchObject({ modality });
  });

  it('tela que não é de treino ou sem números não vira treino', async () => {
    expect(await read({ kind: 'NOT_A_WORKOUT' }).workout).toBeNull();
    expect(await read({ metrics: {} }).workout).toBeNull();
  });
});
