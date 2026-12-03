import { describe, expect, it, vi } from 'vitest';

import { ExceptionsService } from './exceptions.service';

const STUDENT = '44444444-4444-4444-8444-444444444444';
const STAFF = '55555555-5555-4555-8555-555555555555';
const CASE = '11111111-1111-4111-8111-111111111111';
const at = (min: number) => new Date(Date.UTC(2026, 10, 25, 23, min));
const row = (id: number, direction: string, min: number) => ({
  id: `00000000-0000-4000-8000-00000000000${id}`,
  direction,
  origin: direction === 'INBOUND' ? 'STUDENT' : 'AGENT',
  messageType: 'TEXT',
  content: `cifrado-${id}`,
  createdAt: at(min),
});

function serviceWith(before: unknown[], after: unknown[]) {
  const results = [before, after];
  const tx = {
    select: () => {
      const chain = {
        from: () => chain,
        where: () => chain,
        orderBy: () => chain,
        limit: async () => results.shift() ?? [],
      };
      return chain;
    },
  };
  const db = { runAsSystem: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)) };
  const audit = { append: vi.fn(async () => undefined) };
  const cipher = { decryptText: vi.fn(async (c: string) => c.replace('cifrado', 'texto')) };
  const deps = Array.from({ length: 20 }, () => ({}));
  const service = new (ExceptionsService as unknown as new (...a: unknown[]) => ExceptionsService)(
    ...deps,
  );
  Object.assign(service as object, { db, audit, cipher });
  return { service, audit };
}

describe('conversa do caso de troca', () => {
  it('devolve as mensagens em ordem, marca as posteriores ao caso e audita a leitura', async () => {
    const { service, audit } = serviceWith(
      [row(2, 'OUTBOUND', 3), row(1, 'INBOUND', 2)],
      [row(3, 'INBOUND', 6)],
    );
    const conversation = await (
      service as unknown as {
        caseConversationOf: (
          staffId: string,
          r: { id: string; userId: string; createdAt: Date },
        ) => Promise<{
          caseAt: string;
          messages: { content: string; afterCase: boolean }[];
        }>;
      }
    ).caseConversationOf(STAFF, { id: CASE, userId: STUDENT, createdAt: at(4) });

    expect(conversation.caseAt).toBe(at(4).toISOString());
    expect(conversation.messages.map((m) => [m.content, m.afterCase])).toEqual([
      ['texto-1', false],
      ['texto-2', false],
      ['texto-3', true],
    ]);
    expect(audit.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        actorId: STAFF,
        userId: STUDENT,
        action: 'HEALTH_DATA_VIEWED',
        entityType: 'student_conversation',
        changes: { purpose: 'swap_review', exceptionCaseId: CASE },
      }),
    );
  });
});
