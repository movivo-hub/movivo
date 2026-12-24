import { describe, expect, it, vi } from 'vitest';

import { AgentTaskError } from '../../core/agents/agent-runner';
import { ConversationSummaryService } from './conversation-summary.service';
import { conversationSummaryInputSchema } from './conversation-summary-task';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-12-18T12:00:00.000Z');
const UNTIL = new Date('2026-12-14T09:00:00.000Z');
const STORED = {
  content: Buffer.from('cifrado'),
  coveredUntil: new Date('2026-12-10T00:00:00.000Z'),
};

interface Options {
  context?: 'legacy' | 'turns';
  consent?: boolean;
  stored?: typeof STORED | null;
  rows?: { direction: string; content: string; at: Date }[];
  run?: ReturnType<typeof vi.fn>;
}

function txFor(stored: typeof STORED | null, rows: unknown[]) {
  const queue: unknown[][] = [
    [{ timezone: 'America/Sao_Paulo' }],
    stored ? [stored] : [],
    [],
    rows,
  ];
  const onConflictDoUpdate = vi.fn(async () => undefined);
  const values = vi.fn(() => ({ onConflictDoUpdate }));
  const tx = {
    select: vi.fn(() => {
      const result = queue.shift() ?? [];
      const query = {
        from: () => query,
        where: () => query,
        orderBy: () => query,
        limit: async () => result,
        then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(result).then(resolve),
      };
      return query;
    }),
    insert: vi.fn(() => ({ values })),
  };
  return { tx, values, onConflictDoUpdate };
}

function build(options: Options = {}) {
  const oldestFirst = [
    { direction: 'INBOUND', content: 'Treino às 6h.', at: new Date('2026-12-14T08:00:00.000Z') },
    { direction: 'OUTBOUND', content: 'Combinado.', at: UNTIL },
  ];
  const rows = options.rows ?? (options.stored ? oldestFirst : [...oldestFirst].reverse());
  const { tx, values, onConflictDoUpdate } = txFor(options.stored ?? null, rows);
  const db = {
    runAsUser: vi.fn(async (_u: string, _r: string, fn: (t: unknown) => unknown) => fn(tx)),
  };
  const cipher = {
    decryptText: vi.fn(async (c: string) => c),
    decryptHealth: vi.fn(async () => 'resumo anterior'),
    encryptHealth: vi.fn(async (s: string) => Buffer.from(`enc:${s}`)),
  };
  const consent = { hasActiveForUser: vi.fn(async () => options.consent ?? true) };
  const run =
    options.run ?? vi.fn(async () => ({ output: { summary: 'Treina às 6h.' }, modelRunIds: [] }));
  const flags = {
    current: vi.fn(async () => ({ conversationContext: options.context ?? 'turns' })),
  };
  const state = { read: vi.fn(async () => ({ slices: {}, version: 1 })) };
  const logger = { setContext: vi.fn(), warn: vi.fn(), info: vi.fn() };
  const service = new ConversationSummaryService(
    db as never,
    cipher as never,
    consent as never,
    { run } as never,
    flags as never,
    state as never,
    logger as never,
  );
  return { service, run, values, onConflictDoUpdate, cipher, state, logger, db };
}

describe('ConversationSummaryService', () => {
  it('com a conversa legada, não resume', async () => {
    const { service, db } = build({ context: 'legacy' });

    expect(await service.refresh(USER_ID, NOW)).toEqual({ status: 'SKIPPED', reason: 'LEGACY' });
    expect(db.runAsUser).not.toHaveBeenCalled();
  });

  it('sem consentimento de saúde, não resume', async () => {
    const { service, db } = build({ consent: false });

    expect(await service.refresh(USER_ID, NOW)).toEqual({
      status: 'SKIPPED',
      reason: 'NO_CONSENT',
    });
    expect(db.runAsUser).not.toHaveBeenCalled();
  });

  it('sem mensagens novas fora da janela, não chama o modelo', async () => {
    const { service, run } = build({ rows: [] });

    expect(await service.refresh(USER_ID, NOW)).toEqual({
      status: 'SKIPPED',
      reason: 'NOTHING_NEW',
    });
    expect(run).not.toHaveBeenCalled();
  });

  it('primeiro resumo: manda as mensagens no horário local do aluno, cifra e grava até a última coberta', async () => {
    const { service, run, values, onConflictDoUpdate, cipher, state, logger } = build();

    expect(await service.refresh(USER_ID, NOW)).toEqual({ status: 'SUMMARIZED', turns: 2 });

    const input = run.mock.calls[0]?.[1];
    expect(conversationSummaryInputSchema.parse(input)).toEqual({
      previous: null,
      turns: [
        { from: 'student', at: '2026-12-14 05:00', text: 'Treino às 6h.' },
        { from: 'coach', at: '2026-12-14 06:00', text: 'Combinado.' },
      ],
    });
    const sources = run.mock.calls[0]?.[2].sources;
    expect(await sources.methodology()).toEqual({ text: '', versions: {} });
    await sources.state(['profile']);
    expect(state.read).toHaveBeenCalledWith(USER_ID, ['profile'], NOW);
    expect(cipher.decryptHealth).not.toHaveBeenCalled();
    const content = Buffer.from('enc:Treina às 6h.');
    expect(values).toHaveBeenCalledWith({ userId: USER_ID, content, coveredUntil: UNTIL });
    expect(onConflictDoUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ set: { content, coveredUntil: UNTIL, updatedAt: NOW } }),
    );
    expect(logger.info).toHaveBeenCalledWith(
      { event: 'conversation_summarized', userId: USER_ID, turns: 2 },
      expect.any(String),
    );
  });

  it('com resumo guardado, parte dele decifrado', async () => {
    const { service, run, cipher } = build({ stored: STORED });

    await service.refresh(USER_ID, NOW);

    expect(cipher.decryptHealth).toHaveBeenCalledWith(STORED.content);
    expect(run.mock.calls[0]?.[1].previous).toBe('resumo anterior');
  });

  it('sem saída válida do modelo, não grava e avisa', async () => {
    const run = vi.fn(async () => {
      throw new AgentTaskError('memory.summarize_conversation', [], []);
    });
    const { service, values, logger } = build({ run });

    expect(await service.refresh(USER_ID, NOW)).toEqual({
      status: 'SKIPPED',
      reason: 'NO_VALID_SUMMARY',
    });
    expect(values).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalled();
  });

  it('outros erros sobem', async () => {
    const run = vi.fn(async () => {
      throw new Error('banco fora');
    });
    const { service } = build({ run });

    await expect(service.refresh(USER_ID, NOW)).rejects.toThrow('banco fora');
  });
});
