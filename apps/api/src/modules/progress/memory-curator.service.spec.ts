import { describe, expect, it, vi } from 'vitest';

import { AgentTaskError } from '../../core/agents/agent-runner';
import { MEMORY_KINDS } from '../../core/database/schema';
import type { ActiveMemory } from '../student-state/student-memory';
import { MemoryCuratorService } from './memory-curator.service';
import {
  CURATION_MEMORY_LIMIT,
  CURATION_MEMORY_TEXT_MAX,
  memoryCurationInputSchema,
  type MemoryCurationInput,
} from './memory-tasks';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PER_KIND = 10;
const LONG_TEXT_LENGTH = 900;

const memoryId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function eightyMemories(): ActiveMemory[] {
  return MEMORY_KINDS.flatMap((kind, k) =>
    Array.from({ length: PER_KIND }, (_, i): ActiveMemory => {
      const n = k * PER_KIND + i;
      return {
        id: memoryId(n),
        kind,
        importance: n === 0 ? 3 : (n % 3) + 1,
        text: n === 0 ? `Rotina de plantão. ${'Detalhe da escala. '.repeat(48)}` : `Fato ${n}`,
      };
    }),
  );
}

function build(options: { turns?: unknown[]; run?: ReturnType<typeof vi.fn> } = {}) {
  const run =
    options.run ?? vi.fn(async () => ({ output: { add: [], retire: [] }, modelRunIds: [] }));
  const state = {
    read: vi.fn(async () => ({
      slices: {
        conversation: {
          turns: options.turns ?? [{ from: 'student', text: 'Agora treino de manhã.' }],
        },
      },
      version: 1,
    })),
  };
  const memory = {
    active: vi.fn(async () => eightyMemories()),
    apply: vi.fn(async () => ({ inserted: 0, bumped: 0, retired: 0 })),
  };
  const logger = { setContext: vi.fn(), warn: vi.fn(), info: vi.fn() };
  const summaries = { refresh: vi.fn(async () => ({ status: 'SKIPPED', reason: 'LEGACY' })) };
  const service = new MemoryCuratorService(
    { run } as never,
    state as never,
    { render: vi.fn() } as never,
    memory as never,
    summaries as never,
    logger as never,
  );
  return { service, run, memory, summaries, logger };
}

describe('MemoryCuratorService', () => {
  it('falha do resumo da conversa não derruba a curadoria', async () => {
    const { service, summaries, logger, run } = build();
    summaries.refresh.mockRejectedValueOnce(new Error('fornecedor fora do ar'));

    await expect(service.handle(USER_ID)).resolves.toMatchObject({ status: 'CURATED' });
    expect(run).toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'conversation_summary_failed' }),
      expect.any(String),
    );
  });

  it('cura aluno com 80 memórias: manda as 60 mais importantes e recentes, com texto longo cortado no limite', async () => {
    const { service, run, memory, summaries } = build();

    await expect(service.handle(USER_ID)).resolves.toEqual({
      status: 'CURATED',
      inserted: 0,
      bumped: 0,
      retired: 0,
    });

    expect(summaries.refresh).toHaveBeenCalledWith(USER_ID, expect.any(Date));
    const input = run.mock.calls[0]?.[1] as MemoryCurationInput;
    expect(memoryCurationInputSchema.safeParse(input).success).toBe(true);
    expect(input.existing).toHaveLength(CURATION_MEMORY_LIMIT);
    const all = eightyMemories();
    const importance = new Map(all.map((m) => [m.id, m.importance]));
    const sent = input.existing.map((e) => importance.get(e.id) ?? 0);
    expect(sent).toEqual([...sent].sort((a, b) => b - a));
    const minorSent = CURATION_MEMORY_LIMIT - all.filter((m) => m.importance > 1).length;
    const mostRecentMinor = all.filter((m) => m.importance === 1).slice(0, minorSent);
    expect(input.existing.slice(-minorSent).map((e) => e.id)).toEqual(
      mostRecentMinor.map((m) => m.id),
    );
    const long = input.existing.find((e) => e.id === memoryId(0));
    expect(all[0]?.text.length).toBeGreaterThan(LONG_TEXT_LENGTH);
    expect(long?.text.length).toBeLessThanOrEqual(CURATION_MEMORY_TEXT_MAX);
    expect(long?.text.startsWith('Rotina de plantão.')).toBe(true);
    expect(memory.apply).toHaveBeenCalledWith(USER_ID, [], []);
  });

  it('sem fala do aluno na conversa, não chama o curador', async () => {
    const { service, run } = build({ turns: [{ from: 'coach', text: 'Bom dia!' }] });

    await expect(service.handle(USER_ID)).resolves.toEqual({
      status: 'SKIPPED',
      reason: 'NO_STUDENT_TURN',
    });
    expect(run).not.toHaveBeenCalled();
  });

  it('curadoria inválida não derruba o trabalho', async () => {
    const run = vi.fn(async () => {
      throw new AgentTaskError('memory.curate', [], []);
    });
    const { service, memory } = build({ run });

    await expect(service.handle(USER_ID)).resolves.toEqual({
      status: 'SKIPPED',
      reason: 'NO_VALID_CURATION',
    });
    expect(memory.apply).not.toHaveBeenCalled();
  });
});
