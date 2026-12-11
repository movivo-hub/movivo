import {
  BadRequestException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ControlCenterCapability as Capability, systemSecretsResponseSchema } from '@movivo/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppConfigService } from '../../../core/config';
import { CAPABILITIES_KEY } from '../../auth/capabilities.decorator';
import { STEP_UP_KEY } from '../../auth/step-up.guard';
import { SystemSecretsController } from './system-secrets.controller';
import { SystemSecretsService } from './system-secrets.service';

vi.mock('../../../core/ai/vendors', () => ({
  probeVendorKey: vi.fn(async (_vendor: string, key: string) =>
    key.endsWith('BOA')
      ? { ok: true, message: 'O provedor aceitou a chave.' }
      : { ok: false, message: 'O provedor recusou a chave.' },
  ),
}));

const ADMIN = { userId: '22222222-2222-4222-8222-222222222222', role: 'ADMIN', jti: 'j' } as const;
const GOOD = `sk-ant-${'a'.repeat(30)}BOA`;
const BAD = `sk-ant-${'a'.repeat(30)}RUIM`;

function chain(rows: unknown[]) {
  const value: Record<string, unknown> = {};
  for (const name of ['from', 'leftJoin', 'where']) value[name] = () => value;
  value.then = (resolve: (v: unknown[]) => unknown) => Promise.resolve(rows).then(resolve);
  return value;
}

function setup(raw: Record<string, unknown> = { ANTHROPIC_API_KEY: 'sk-ant-servidor' }) {
  const config = new AppConfigService({
    ...raw,
    HEALTH_CIPHER_PROVIDER: 'LOCAL',
  } as never);
  Object.defineProperty(config, 'database', { get: () => ({ password: 'x' }) });
  Object.defineProperty(config, 'redis', { get: () => ({ password: 'x' }) });
  Object.defineProperty(config, 'jwt', { get: () => ({ privateKey: 'x' }) });
  Object.defineProperty(config, 'healthCipher', {
    get: () => ({ provider: 'LOCAL', keyring: '{}' }),
  });
  const inserted: unknown[] = [];
  const selects = [[], []];
  const tx = {
    select: vi.fn(() => chain(selects.shift() ?? [])),
    insert: vi.fn(() => ({
      values: (values: unknown) => {
        inserted.push(values);
        return { onConflictDoUpdate: async () => undefined };
      },
    })),
    update: vi.fn(() => ({ set: () => ({ where: async () => undefined }) })),
    delete: vi.fn(() => ({
      where: () => ({ returning: async () => [{ key: 'ANTHROPIC_API_KEY' }] }),
    })),
  };
  const db = { runAsSystem: vi.fn((cb: (t: unknown) => unknown) => cb(tx)) };
  const cipher = {
    encryptText: vi.fn(
      async (value: string) => `movivo:health:text:v1:${Buffer.from(value).toString('base64')}`,
    ),
    decryptText: vi.fn(async (value: string) => value),
  };
  const audit = { append: vi.fn() };
  const service = new SystemSecretsService(db as never, config, cipher as never, audit as never);
  return { service, config, inserted, cipher, audit };
}

afterEach(() => vi.clearAllMocks());

describe('SystemSecretsService.list', () => {
  it('nunca devolve o valor de um segredo, só a situação', async () => {
    const { service } = setup({
      ANTHROPIC_API_KEY: 'sk-ant-servidor',
      GITHUB_REPOSITORY: 'movivo/app',
    });
    const response = systemSecretsResponseSchema.parse(await service.list(ADMIN as never));
    const anthropic = response.data.entries.find((entry) => entry.key === 'ANTHROPIC_API_KEY');
    expect(anthropic).toMatchObject({ configured: true, source: 'SERVER', value: null });
    expect(response.data.entries.find((entry) => entry.key === 'GITHUB_REPOSITORY')?.value).toBe(
      'movivo/app',
    );
    expect(JSON.stringify(response)).not.toContain('sk-ant-servidor');
    expect(response.data.canWrite).toBe(true);
    expect(response.data.serverManaged.every((item) => item.configured)).toBe(true);
  });

  it('quem não é ADMIN vê, mas não escreve', async () => {
    const { service } = setup();
    const response = await service.list({ ...ADMIN, role: 'FINANCE' } as never);
    expect(response.data.canWrite).toBe(false);
  });
});

describe('SystemSecretsService.set', () => {
  it('testa, cifra, grava e aplica na hora; auditoria sem o valor', async () => {
    const { service, config, inserted, audit } = setup();
    const result = await service.set(ADMIN as never, 'ANTHROPIC_API_KEY', { value: ` ${GOOD} ` });
    expect(result.data.ok).toBe(true);
    const row = inserted[0] as { valueCipher: string; lastTestOk: boolean };
    expect(row.valueCipher).toMatch(/^movivo:health:text:v1:/);
    expect(row.valueCipher).not.toContain(GOOD);
    expect(row.lastTestOk).toBe(true);
    expect(config.managedValue('ANTHROPIC_API_KEY')).toBe(GOOD);
    expect(config.sourceOf('ANTHROPIC_API_KEY')).toBe('PANEL');
    expect(JSON.stringify(audit.append.mock.calls)).not.toContain(GOOD);
  });

  it('chave recusada pelo provedor não é salva', async () => {
    const { service, inserted, config } = setup();
    await expect(
      service.set(ADMIN as never, 'ANTHROPIC_API_KEY', { value: BAD }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(inserted).toEqual([]);
    expect(config.sourceOf('ANTHROPIC_API_KEY')).toBe('SERVER');
  });

  it('"salvar sem testar" grava mesmo assim', async () => {
    const { service, inserted } = setup();
    await service.set(ADMIN as never, 'ANTHROPIC_API_KEY', { value: BAD, skipTest: true });
    expect(inserted).toHaveLength(1);
  });

  it.each([
    ['ANTHROPIC_API_KEY', 'sk-errado'],
    ['ANTHROPIC_API_KEY', `sk-ant-${'a'.repeat(20)} com espaço`],
    ['GITHUB_REPOSITORY', 'sem-barra'],
  ])('recusa formato inválido: %s', async (key, value) => {
    const { service } = setup();
    await expect(
      service.set(ADMIN as never, key, { value, skipTest: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('segredo de infraestrutura não é gerenciável pela tela', async () => {
    const { service } = setup();
    await expect(
      service.set(ADMIN as never, 'DATABASE_PASSWORD', { value: 'x'.repeat(30), skipTest: true }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(() =>
      new AppConfigService({} as never).setPanelOverride('DATABASE_PASSWORD' as never, 'x'),
    ).toThrow();
  });

  it('remover volta a valer a do servidor', async () => {
    const { service, config } = setup();
    config.setPanelOverride('ANTHROPIC_API_KEY', GOOD);
    const result = await service.remove(ADMIN as never, 'ANTHROPIC_API_KEY');
    expect(result.data.message).toMatch(/voltou a valer a do servidor/);
    expect(config.managedValue('ANTHROPIC_API_KEY')).toBe('sk-ant-servidor');
  });

  it('a sincronização aplica o que está no banco e tira o que saiu', async () => {
    const { service, config } = setup();
    config.setPanelOverride('OPENAI_API_KEY', 'sk-antigo');
    const cipherValue = `movivo:health:text:v1:${GOOD}`;
    (
      service as unknown as { db: { runAsSystem: (cb: (tx: unknown) => unknown) => unknown } }
    ).db.runAsSystem = (cb) =>
      cb({
        select: () => ({
          from: async () => [
            { key: 'ANTHROPIC_API_KEY', valueCipher: cipherValue, updatedAt: new Date() },
          ],
        }),
      });
    await service.sync(true);
    expect(config.managedValue('ANTHROPIC_API_KEY')).toBe(cipherValue);
    expect(config.sourceOf('OPENAI_API_KEY')).toBe('MISSING');
  });

  it('falha ao decifrar mantém o valor atual e tenta de novo na próxima rodada', async () => {
    const { service, config, cipher } = setup();
    const row = { key: 'OPENAI_API_KEY', valueCipher: 'cifra', updatedAt: new Date() };
    (
      service as unknown as { db: { runAsSystem: (cb: (tx: unknown) => unknown) => unknown } }
    ).db.runAsSystem = (cb) => cb({ select: () => ({ from: async () => [row] }) });
    config.setPanelOverride('OPENAI_API_KEY', 'sk-atual');
    cipher.decryptText.mockRejectedValueOnce(new Error('vault fechado'));
    await service.sync();
    expect(config.managedValue('OPENAI_API_KEY')).toBe('sk-atual');
    cipher.decryptText.mockResolvedValueOnce('sk-nova');
    await service.sync();
    expect(config.managedValue('OPENAI_API_KEY')).toBe('sk-nova');
  });
});

describe('RBAC e reconfirmação', () => {
  const meta = (key: string, method: 'list' | 'test' | 'set' | 'remove') =>
    Reflect.getMetadata(
      key,
      SystemSecretsController.prototype[method] as (...args: never[]) => unknown,
    ) as unknown;

  it('trocar e remover exigem SYSTEM_SECRETS_WRITE e reconfirmação; ler só SYSTEM_READ', () => {
    expect(meta(CAPABILITIES_KEY, 'list')).toEqual([Capability.SYSTEM_READ]);
    for (const method of ['set', 'remove'] as const) {
      expect(meta(CAPABILITIES_KEY, method)).toEqual([
        Capability.SYSTEM_READ,
        Capability.SYSTEM_SECRETS_WRITE,
      ]);
      expect(meta(STEP_UP_KEY, method)).toBe(true);
    }
    expect(meta(STEP_UP_KEY, 'list')).toBeUndefined();
  });
});
