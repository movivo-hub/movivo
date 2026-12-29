import { GoneException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import { checkIns, cycleReassessments } from '../../core/database/schema';
import type { WhatsappOutboundJob } from '../jobs/whatsapp-outbound.contract';
import { TrainingLinkService } from './training-link.service';

const USER = 'e3f9286c-7372-4f53-8b25-401b2d161c14';
const SITE = 'https://movivo.com.br';
const DAY_MS = 86_400_000;

function build(
  rows: Parameters<typeof fakeTransaction>[0] = [],
  { first = true, owner = true } = {},
) {
  let created = 0;
  const access = {
    createMagicLink: vi.fn(async () => `${SITE}/alvo`),
    findMagicOwner: vi.fn().mockResolvedValue(owner ? { userId: USER } : null),
  };
  const shortLinks = {
    create: vi.fn(async (_target: string, _expiresAt: Date) => `codigo${(created += 1)}`),
  };
  const enqueue = vi.fn<(queue: string, name: string, job: WhatsappOutboundJob) => Promise<void>>();
  const service = new TrainingLinkService(
    fakeTransaction(rows).db,
    access as never,
    shortLinks as never,
    { enqueue } as never,
    { whatsapp: { publicSiteUrl: SITE } } as never,
    { set: vi.fn().mockResolvedValue(first ? 'OK' : null) } as never,
    { forUser: (...parts: string[]) => parts.join(':') } as never,
  );
  return { service, access, shortLinks, enqueue };
}

describe('TrainingLinkService', () => {
  it('o link curto continua abrindo por 30 dias, para o vencido oferecer um novo', async () => {
    const { service, access, shortLinks } = build();
    await expect(service.shortUrl(USER, { next: '/reavaliacao' })).resolves.toBe(
      `${SITE}/reavaliacao/codigo1`,
    );
    expect(access.createMagicLink).toHaveBeenCalledWith(USER, {
      next: '/reavaliacao',
      path: '/reavaliacao/acessar',
    });
    const expiresAt = shortLinks.create.mock.calls[0]?.[1] as Date;
    expect(Math.round((expiresAt.getTime() - Date.now()) / DAY_MS)).toBe(30);
  });

  it('quem pede o link recebe também o formulário que está esperando resposta', async () => {
    const both = build([
      [cycleReassessments, [{ id: 'r1' }]],
      [checkIns, [{ id: 'c1' }]],
    ]);
    await expect(both.service.current(USER)).resolves.toEqual({
      day: `${SITE}/hoje/codigo1`,
      reassessment: `${SITE}/reavaliacao/codigo2`,
      checkIn: `${SITE}/check-in/codigo3`,
    });
    await expect(build().service.current(USER)).resolves.toEqual({
      day: `${SITE}/hoje/codigo1`,
      reassessment: null,
      checkIn: null,
    });
  });

  it('o novo link leva para a mesma página do vencido', async () => {
    const { service, access, enqueue } = build();
    await expect(service.resend('token', '/check-in')).resolves.toBe('SENT');
    expect(access.createMagicLink).toHaveBeenCalledWith(USER, {
      next: '/check-in',
      path: '/check-in/acessar',
    });
    expect(enqueue.mock.calls[0]?.[2].text).toBe(
      `Aqui está o seu novo link: ${SITE}/check-in/codigo1`,
    );
  });

  it('link pedido há pouco não é reenviado, e o de dono desconhecido é recusado', async () => {
    const throttled = build([], { first: false });
    await expect(throttled.service.resend('token')).resolves.toBe('THROTTLED');
    expect(throttled.enqueue).not.toHaveBeenCalled();
    await expect(build([], { owner: false }).service.resend('token')).rejects.toBeInstanceOf(
      GoneException,
    );
  });
});
