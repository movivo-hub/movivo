import { ForbiddenException, HttpException, UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { StepUpGuard } from './step-up.guard';
import { StepUpRequiredException, StepUpService } from './step-up.service';

const ACTOR = {
  userId: '22222222-2222-4222-8222-222222222222',
  role: 'ADMIN',
  jti: 'sessao-1',
} as const;

function setup({
  status = 'ACTIVE',
  mfa = true,
  passwordOk = true,
  codeOk = true,
  failures = 0,
  mfaRequired = true,
} = {}) {
  const store = new Map<string, string>();
  if (failures) store.set(`g:step-up-fail:${ACTOR.userId}`, String(failures));
  const redis = {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
      return 'OK';
    }),
    del: vi.fn(async (key: string) => store.delete(key)),
    incr: vi.fn(async (key: string) => {
      const next = Number(store.get(key) ?? 0) + 1;
      store.set(key, String(next));
      return next;
    }),
    expire: vi.fn(),
  };
  const keys = { global: (...parts: string[]) => `g:${parts.join(':')}` };
  const row = { passwordHash: 'hash', status, mfaEnabledAt: mfa ? new Date() : null };
  const chain = { from: () => chain, where: () => chain, limit: async () => [row] };
  const db = { runAsSystem: vi.fn((cb: (tx: unknown) => unknown) => cb({ select: () => chain })) };
  const passwords = { verify: vi.fn(async () => passwordOk) };
  const mfaService = { verifyStepUpCode: vi.fn(async () => codeOk) };
  const trail = { record: vi.fn() };
  const config = { mfa: { required: mfaRequired } };
  const service = new StepUpService(
    db as never,
    config as never,
    passwords as never,
    mfaService as never,
    trail as never,
    redis as never,
    keys as never,
  );
  return { service, store, trail, mfaService };
}

describe('StepUpService', () => {
  it('senha e código certos geram token de 5 minutos preso à sessão', async () => {
    const { service, trail } = setup();
    const { token, expiresAt } = await service.elevate(ACTOR, {
      password: 'segredo',
      code: '123456',
    });
    expect(token).toMatch(/^[\w-]{40,}$/);
    expect(new Date(expiresAt).getTime() - Date.now()).toBeGreaterThan(290_000);
    await expect(service.assert(ACTOR, token)).resolves.toBeUndefined();
    await expect(service.assert({ ...ACTOR, jti: 'outra' }, token)).rejects.toBeInstanceOf(
      StepUpRequiredException,
    );
    expect(trail.record).toHaveBeenCalledWith('AUTH_STEP_UP_GRANTED', ACTOR.userId, {});
  });

  it('senha errada conta tentativa e não gera token', async () => {
    const { service, store } = setup({ passwordOk: false });
    await expect(service.elevate(ACTOR, { password: 'x', code: '1' })).rejects.toThrow(
      'Senha incorreta.',
    );
    expect(store.get(`g:step-up-fail:${ACTOR.userId}`)).toBe('1');
  });

  it('com MFA ativo, exige o código e recusa código errado', async () => {
    await expect(setup().service.elevate(ACTOR, { password: 'x' })).rejects.toThrow(
      /código do aplicativo/,
    );
    await expect(
      setup({ codeOk: false }).service.elevate(ACTOR, { password: 'x', code: '000000' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('5 falhas travam por 15 minutos', async () => {
    const { service } = setup({ failures: 5 });
    await expect(service.elevate(ACTOR, { password: 'x', code: '1' })).rejects.toBeInstanceOf(
      HttpException,
    );
  });

  it('sem MFA ativo, quando o MFA é obrigatório, manda ativar', async () => {
    const { service } = setup({ mfa: false });
    await expect(service.elevate(ACTOR, { password: 'x' })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('token ausente, inventado ou expirado pede reconfirmação', async () => {
    const { service } = setup();
    await expect(service.assert(ACTOR, undefined)).rejects.toBeInstanceOf(StepUpRequiredException);
    await expect(service.assert(ACTOR, 'inventado')).rejects.toThrow(/expirou/);
  });

  it('o guard lê o cabeçalho x-step-up-token', async () => {
    const { service } = setup();
    const { token } = await service.elevate(ACTOR, { password: 'x', code: '1' });
    const context = (headers: Record<string, string>) =>
      ({ switchToHttp: () => ({ getRequest: () => ({ user: ACTOR, headers }) }) }) as never;
    const guard = new StepUpGuard(service);
    await expect(guard.canActivate(context({ 'x-step-up-token': token }))).resolves.toBe(true);
    await expect(guard.canActivate(context({}))).rejects.toBeInstanceOf(StepUpRequiredException);
  });
});
