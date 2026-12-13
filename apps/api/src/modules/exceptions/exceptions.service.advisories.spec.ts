import { describe, expect, it, vi } from 'vitest';

import type { AuthenticatedUser } from '../auth/jwt.strategy';
import { ExceptionsService } from './exceptions.service';

const CASE_ID = 'case-1';
const STUDENT_ID = 'student-1';
const PLAN_ID = 'plan-1';
const STAFF_ID = 'staff-1';
const user: AuthenticatedUser = { userId: STAFF_ID, role: 'ADMIN', jti: 'jti' };
const action = { type: 'PUBLISH_TRAINING_PLAN', planId: PLAN_ID } as const;
const request = { kind: 'TRAINING', structure: {} } as never;

function setup(advisories?: string[]) {
  const row = Object.assign([{ status: 'IN_REVIEW', tz: null }], {
    for: () => [{ status: 'IN_REVIEW' }],
  });
  const tx = {
    select: () => ({ from: () => ({ where: () => row }) }),
    update: () => ({ set: () => ({ where: async () => undefined }) }),
  };
  const db = { runAsSystem: (work: (t: typeof tx) => unknown) => work(tx) };
  const audit = { append: vi.fn() };
  const protocols = {
    validate: vi.fn().mockResolvedValue({
      kind: 'TRAINING',
      structure: {},
      ...(advisories ? { advisories } : {}),
    }),
    replaceDraft: vi.fn(),
    view: vi.fn().mockResolvedValue({ kind: 'TRAINING' }),
    activeAction: vi.fn().mockResolvedValue(action),
  };
  const commands = { amendTrainingPlan: vi.fn().mockResolvedValue({ planId: 'plan-2' }) };
  const outbox = { flushSoon: vi.fn() };
  const links = { shortUrl: vi.fn().mockResolvedValue('https://movivo.test/l') };
  const service = new ExceptionsService(
    db as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    outbox as never,
    audit as never,
    {} as never,
    {} as never,
    protocols as never,
    {} as never,
    {} as never,
    {} as never,
    commands as never,
    links as never,
    {} as never,
  );
  const internals = service as unknown as Record<string, unknown>;
  internals.load = vi.fn().mockResolvedValue({
    actor: { staffId: STAFF_ID, role: 'ADMIN', council: null },
    row: { userId: STUDENT_ID, domain: 'TRAINING', status: 'OPEN', subject: {} },
  });
  internals.actorOf = vi.fn().mockResolvedValue({ staffId: STAFF_ID, role: 'ADMIN' });
  internals.assertCanAct = vi.fn();
  internals.publishProposalOf = vi.fn().mockResolvedValue({ action, pending: true });
  internals.signPlan = vi.fn();
  internals.sendToStudent = vi.fn();
  return { service, audit };
}

const changesOf = (audit: { append: ReturnType<typeof vi.fn> }) =>
  (audit.append.mock.calls[0]?.[1] as { changes: unknown }).changes;

describe('escolha da equipe fora da lista automática fica registrada na auditoria', () => {
  it('edição na Fila guarda os avisos junto da alteração', async () => {
    const { service, audit } = setup(['"Leg Press Horizontal (Máquina)" está fora da lista']);
    await service.editProtocol(user, CASE_ID, request);
    expect(changesOf(audit)).toEqual({
      planId: PLAN_ID,
      kind: 'TRAINING',
      advisories: ['"Leg Press Horizontal (Máquina)" está fora da lista'],
    });
  });

  it('edição na Fila sem aviso não cria o campo', async () => {
    const { service, audit } = setup();
    await service.editProtocol(user, CASE_ID, request);
    expect(changesOf(audit)).toEqual({ planId: PLAN_ID, kind: 'TRAINING' });
  });

  it('ajuste do protocolo ativo guarda os avisos junto da alteração', async () => {
    const { service, audit } = setup(['"Elíptico" está fora da lista']);
    await service.amendProtocol(user, STUDENT_ID, request);
    expect(changesOf(audit)).toEqual({
      previousPlanId: PLAN_ID,
      kind: 'TRAINING',
      advisories: ['"Elíptico" está fora da lista'],
    });
  });

  it('ajuste do protocolo ativo sem aviso não cria o campo', async () => {
    const { service, audit } = setup();
    await service.amendProtocol(user, STUDENT_ID, request);
    expect(changesOf(audit)).toEqual({ previousPlanId: PLAN_ID, kind: 'TRAINING' });
  });
});
