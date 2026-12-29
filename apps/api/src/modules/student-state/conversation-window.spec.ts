import { describe, expect, it, vi } from 'vitest';

import type { TenantTransaction } from '../../core/database/tenant-database.service';
import {
  COACH_TURN_CHARS,
  GUARDED_TURN,
  readConversationWindow,
  STUDENT_TURN_CHARS,
  turnsOutsideWindow,
  WINDOW_HOURS,
  windowStart,
} from './conversation-window';

const NOW = new Date('2026-12-18T12:00:00.000Z');
const CLOCK = { now: NOW, timezone: 'America/Sao_Paulo' };
const HOUR = 3_600_000;

function txReturning(...results: unknown[][]) {
  const queue = [...results];
  const select = vi.fn(() => {
    const rows = queue.shift() ?? [];
    const query = {
      from: () => query,
      where: () => query,
      orderBy: () => query,
      limit: async () => rows,
      then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows).then(resolve),
    };
    return query;
  });
  return { tx: { select } as unknown as TenantTransaction, select };
}

const row = (direction: string, content: string, hoursAgo: number) => ({
  direction,
  content,
  at: new Date(NOW.getTime() - hoursAgo * HOUR),
});

const decrypt = {
  text: async (content: string) => content,
  health: async (content: Buffer) => content.toString(),
};

describe('janela da conversa', () => {
  it(`começa ${WINDOW_HOURS} horas antes de agora`, () => {
    expect(windowStart(NOW).getTime()).toBe(NOW.getTime() - WINDOW_HOURS * HOUR);
  });

  it('sem consentimento de saúde, sem histórico e sem resumo', async () => {
    const { tx, select } = txReturning();

    expect(await readConversationWindow(tx, 'u1', CLOCK, false, decrypt)).toEqual({
      turns: [],
      summary: null,
    });
    expect(select).not.toHaveBeenCalled();
  });

  it('turno barrado vem marcado; os outros, sem marca', async () => {
    const { tx } = txReturning(
      [
        { ...row('OUTBOUND', 'vamos focar no treino', 1), sourceType: null },
        { ...row('INBOUND', 'e a eleição?', 2), sourceType: GUARDED_TURN },
      ],
      [],
    );
    const { turns } = await readConversationWindow(tx, 'u1', CLOCK, true, decrypt);
    expect(turns.map((turn) => turn.guarded)).toEqual([true, undefined]);
  });

  it('do mais antigo ao mais novo, no horário local, com o limite de cada lado e o resumo decifrado', async () => {
    const { tx } = txReturning(
      [
        row('OUTBOUND', 'c'.repeat(COACH_TURN_CHARS + 10), 1),
        row('INBOUND', 's'.repeat(STUDENT_TURN_CHARS + 10), 2),
      ],
      [{ content: Buffer.from('antes'), coveredUntil: NOW }],
    );

    const window = await readConversationWindow(tx, 'u1', CLOCK, true, decrypt);

    expect(window.turns.map((t) => [t.from, t.text.length, t.at])).toEqual([
      ['student', STUDENT_TURN_CHARS, '2026-12-18 07:00'],
      ['coach', COACH_TURN_CHARS, '2026-12-18 08:00'],
    ]);
    expect(window.summary).toBe('antes');
  });

  it('resposta nossa com comando técnico não volta para o modelo; a do aluno fica', async () => {
    const broken = '<｜｜DSML｜｜ calls>';
    const { tx } = txReturning(
      [row('OUTBOUND', broken, 1), row('INBOUND', `chegou ${broken}`, 2)],
      [],
    );
    const { turns } = await readConversationWindow(tx, 'u1', CLOCK, true, decrypt);
    expect(turns.map((turn) => turn.from)).toEqual(['student']);
  });

  it('sem resumo guardado, o resumo vem nulo', async () => {
    const { tx } = txReturning([], []);

    expect((await readConversationWindow(tx, 'u1', CLOCK, true, decrypt)).summary).toBeNull();
  });

  it('mensagens fora da janela e depois do resumo vão para o próximo resumo', async () => {
    const { tx } = txReturning(
      [row('INBOUND', 'na janela', 1)],
      [row('INBOUND', 'antiga', 100), row('OUTBOUND', 'resposta', 99)],
    );

    const outside = await turnsOutsideWindow(tx, 'u1', CLOCK, new Date(0), decrypt.text);

    expect(outside.turns.map((t) => t.text)).toEqual(['antiga', 'resposta']);
    expect(outside.until).toEqual(new Date(NOW.getTime() - 99 * HOUR));
  });

  it('primeiro resumo começa pelo lote mais recente antes da janela, em ordem de conversa', async () => {
    const { tx } = txReturning(
      [row('INBOUND', 'na janela', 1)],
      [row('OUTBOUND', 'mais nova', 80), row('INBOUND', 'mais antiga do lote', 90)],
    );

    const outside = await turnsOutsideWindow(tx, 'u1', CLOCK, null, decrypt.text);

    expect(outside.turns.map((t) => t.text)).toEqual(['mais antiga do lote', 'mais nova']);
    expect(outside.until).toEqual(new Date(NOW.getTime() - 80 * HOUR));
  });

  it('sem nada fora da janela, nada a resumir', async () => {
    const { tx } = txReturning([], []);

    expect(await turnsOutsideWindow(tx, 'u1', CLOCK, null, decrypt.text)).toEqual({
      turns: [],
      until: null,
    });
  });
});
