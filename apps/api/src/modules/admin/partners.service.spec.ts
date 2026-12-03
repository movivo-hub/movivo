import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import {
  CAPABILITIES_BY_ROLE,
  ControlCenterCapability as Capability,
  partnerDistributionResponseSchema,
} from '@movivo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CAPABILITIES_KEY } from '../auth/capabilities.decorator';
import { CapabilitiesGuard } from '../auth/capabilities.guard';
import { PartnersController } from './partners.controller';
import { addMonths, computeVesting, PartnersService } from './partners.service';

const ACTOR = {
  userId: '22222222-2222-4222-8222-222222222222',
  role: 'ADMIN',
  jti: 'j1',
} as const;

const RODRIGO = '5b0c2a10-0001-4000-8000-000000000001';
const CAHUA = '5b0c2a10-0002-4000-8000-000000000002';
const DOC = '33333333-3333-4333-8333-333333333333';

function chain(rows: unknown[]) {
  const value: Record<string, unknown> = {};
  for (const name of ['from', 'leftJoin', 'innerJoin', 'where', 'orderBy']) {
    value[name] = () => value;
  }
  value.limit = () => Promise.resolve(rows);
  value.then = (resolve: (v: unknown[]) => unknown, reject?: (e: unknown) => unknown) =>
    Promise.resolve(rows).then(resolve, reject);
  return value;
}

function setup(selects: unknown[][] = []) {
  const queue = [...selects];
  const inserted: Array<{ values: unknown }> = [];
  const updates: unknown[] = [];
  const tx = {
    execute: vi.fn(async () => []),
    select: vi.fn(() => chain(queue.shift() ?? [])),
    update: vi.fn(() => ({
      set: (values: unknown) => {
        updates.push(values);
        return { where: () => Promise.resolve() };
      },
    })),
    delete: vi.fn(() => ({ where: () => Promise.resolve() })),
    insert: vi.fn(() => ({
      values: (values: unknown) => {
        inserted.push({ values });
        const list = Array.isArray(values) ? values : [values];
        const rows = list.map((item, index) => ({
          id: `10000000-0000-4000-8000-00000000000${index}`,
          validTo: null,
          notes: null,
          ...(item as object),
        }));
        return Object.assign(Promise.resolve(rows), { returning: () => Promise.resolve(rows) });
      },
    })),
  };
  const db = { runAsSystem: vi.fn((cb: (t: unknown) => unknown) => cb(tx)) };
  const audit = { append: vi.fn().mockResolvedValue(undefined) };
  const cipher = {
    encryptText: vi.fn(async (value: string) => `cifrado:${value.length}`),
    encryptBytes: vi.fn(async (value: Buffer) => Buffer.concat([Buffer.from('X'), value])),
    decryptBytes: vi.fn(async (value: Buffer) => value.subarray(1)),
  };
  const finance = {
    result: vi.fn(async () => ({
      data: {
        currentMonth: '2026-11',
        monthly: [
          { month: '2026-10', resultCents: 100_000 },
          { month: '2026-11', resultCents: 50_000 },
        ],
      },
    })),
  };
  const service = new PartnersService(
    db as never,
    audit as never,
    cipher as never,
    finance as never,
  );
  return { service, tx, audit, cipher, inserted, updates };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-29T15:00:00Z'));
});
afterEach(() => vi.useRealTimers());

const row = (
  personId: string,
  name: string,
  shareBasisPoints: number,
  validFrom = '2026-07-22',
) => ({
  id: `${personId.slice(0, 30)}aaaaaa`,
  name,
  shareBasisPoints,
  validFrom,
  validTo: null,
  notes: null,
  personId,
  changeReason: 'Composição dos sócios fundadores',
  createdAt: new Date('2026-07-22T12:00:00Z'),
  createdByName: null,
});

const person = (id: string, name: string, extra: object = {}) => ({
  id,
  name,
  role: null,
  email: null,
  phone: null,
  documentEncrypted: null,
  documentLast4: null,
  joinedOn: '2026-07-22',
  vestingStart: null,
  vestingCliffMonths: null,
  vestingTotalMonths: null,
  notes: null,
  createdBy: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...extra,
});

describe('PartnersService.distribution', () => {
  it('monta composição, pessoas com vesting, histórico, documentos e simulador', async () => {
    const { service } = setup([
      [row(RODRIGO, 'Rodrigo Cavalcante de Barros', 4000), row(CAHUA, 'Cahuã', 6000)],
      [
        person(RODRIGO, 'Rodrigo Cavalcante de Barros', {
          documentLast4: '8901',
          vestingStart: '2025-11-29',
          vestingCliffMonths: 12,
          vestingTotalMonths: 48,
        }),
        person(CAHUA, 'Cahuã Prudente de Sousa Lima'),
      ],
      [
        {
          id: DOC,
          title: 'Contrato social',
          category: 'CONTRATO_SOCIAL',
          description: null,
          fileName: 'contrato.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 1000,
          documentDate: '2026-07-22',
          expiresOn: null,
          personId: null,
          personName: null,
          uploadedByName: 'Rodrigo',
          createdAt: new Date('2026-11-01T12:00:00Z'),
        },
      ],
    ]);
    const response = partnerDistributionResponseSchema.parse(await service.distribution());
    const { data } = response;

    expect(data.totalBasisPoints).toBe(10_000);
    expect(data.currentValidFrom).toBe('2026-07-22');
    expect(data.partners.map((item) => item.name)).toContain('Cahuã Prudente de Sousa Lima');
    const rodrigo = data.people.find((item) => item.id === RODRIGO);
    expect(rodrigo).toMatchObject({ shareBasisPoints: 4000, documentLast4: '8901' });
    expect(rodrigo?.vesting).toMatchObject({
      status: 'VESTING',
      vestedPercent: 25,
      vestedBasisPoints: 1000,
    });
    expect(data.history).toHaveLength(1);
    expect(data.documents[0]?.title).toBe('Contrato social');
    expect(data.results.lastMonth).toEqual({ label: 'outubro de 2026', resultCents: 100_000 });
    expect(data.results.yearToDate.resultCents).toBe(150_000);
    expect(data.caveats.join(' ')).toMatch(/no caixa antes de distribuir/i);
    expect(data.caveats.join(' ')).toMatch(/dividendo declarado/i);
    expect(JSON.stringify(response)).not.toContain('documentEncrypted');
  });
});

describe('vesting', () => {
  const plan = { vestingStart: '2026-07-22', vestingCliffMonths: 12, vestingTotalMonths: 48 };

  it('nada antes da carência, linear depois e tudo ao fim do prazo', () => {
    expect(computeVesting(plan, 4000, '2026-07-21')?.status).toBe('NOT_STARTED');
    expect(computeVesting(plan, 4000, '2027-07-21')).toMatchObject({
      status: 'IN_CLIFF',
      vestedBasisPoints: 0,
      cliffDate: '2027-07-22',
      fullDate: '2030-07-22',
    });
    expect(computeVesting(plan, 4000, '2028-07-22')).toMatchObject({
      status: 'VESTING',
      vestedPercent: 50,
      vestedBasisPoints: 2000,
    });
    expect(computeVesting(plan, 4000, '2031-01-01')).toMatchObject({
      status: 'FULLY_VESTED',
      vestedBasisPoints: 4000,
    });
    expect(computeVesting({ ...plan, vestingStart: null }, 4000, '2027-01-01')).toBeNull();
  });

  it('soma meses preservando o fim do mês', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-07-22', 48)).toBe('2030-07-22');
  });
});

describe('PartnersService.replace', () => {
  it('rejeita composição que não fecha 100% antes de tocar o banco', async () => {
    const { service, audit, tx } = setup();
    await expect(
      service.replace(ACTOR, {
        validFrom: '2026-12-01',
        reason: 'Entrada de novo sócio',
        partners: [
          { personId: RODRIGO, name: 'Rodrigo', shareBasisPoints: 5000 },
          { personId: CAHUA, name: 'Cahuã', shareBasisPoints: 4000 },
        ],
      }),
    ).rejects.toThrow(/somam 90% e precisam somar exatamente 100%/);
    expect(tx.execute).not.toHaveBeenCalled();
    expect(audit.append).not.toHaveBeenCalled();
  });

  it('rejeita o mesmo sócio duas vezes', async () => {
    const { service } = setup();
    await expect(
      service.replace(ACTOR, {
        validFrom: '2026-12-01',
        reason: 'Teste',
        partners: [
          { personId: RODRIGO, name: 'Rodrigo', shareBasisPoints: 5000 },
          { personId: RODRIGO, name: 'Rodrigo', shareBasisPoints: 5000 },
        ],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each(['2026-07-21', '2026-07-22'])(
    'mudança com vigência %s não posterior é recusada',
    async (validFrom) => {
      const { service, tx, audit } = setup([[{ validFrom: '2026-07-22' }]]);
      await expect(
        service.replace(ACTOR, {
          validFrom,
          reason: 'Nova composição',
          partners: [{ personId: RODRIGO, name: 'Rodrigo', shareBasisPoints: 10000 }],
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(tx.update).not.toHaveBeenCalled();
      expect(audit.append).not.toHaveBeenCalled();
    },
  );

  it('mudança fecha a vigência, cria pessoa nova para quem entra e audita', async () => {
    const { service, tx, audit, inserted } = setup([
      [{ validFrom: '2026-07-22' }],
      [{ id: RODRIGO }],
    ]);
    await service.replace(ACTOR, {
      validFrom: '2026-12-01',
      reason: 'Entrada da Maria',
      partners: [
        { personId: RODRIGO, name: 'Rodrigo', shareBasisPoints: 9000 },
        { name: 'Maria Nova', shareBasisPoints: 1000 },
      ],
    });
    expect(tx.update).toHaveBeenCalled();
    expect(inserted).toHaveLength(2);
    expect(inserted[0]?.values).toMatchObject({ name: 'Maria Nova', joinedOn: '2026-12-01' });
    expect(inserted[1]?.values).toEqual([
      expect.objectContaining({
        personId: RODRIGO,
        validFrom: '2026-12-01',
        changeReason: 'Entrada da Maria',
      }),
      expect.objectContaining({ name: 'Maria Nova', shareBasisPoints: 1000 }),
    ]);
    expect(audit.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'partners.composition.replace' }),
    );
  });

  it('correção troca a composição vigente na mesma data, sem abrir vigência nova', async () => {
    const { service, tx, audit, inserted } = setup([
      [{ validFrom: '2026-07-22' }],
      [{ id: RODRIGO }],
    ]);
    await service.replace(ACTOR, {
      validFrom: '2026-11-29',
      mode: 'CORRECTION',
      reason: 'Percentual digitado errado',
      partners: [{ personId: RODRIGO, name: 'Rodrigo', shareBasisPoints: 10000 }],
    });
    expect(tx.delete).toHaveBeenCalled();
    expect(tx.update).not.toHaveBeenCalled();
    expect(inserted[0]?.values).toEqual([expect.objectContaining({ validFrom: '2026-07-22' })]);
    expect(audit.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'partners.composition.correct' }),
    );
  });
});

describe('PartnersService.updatePerson', () => {
  it('cifra o CPF, guarda só os 4 últimos dígitos e nunca audita o número', async () => {
    const { service, cipher, updates, audit } = setup([[{ id: RODRIGO, name: 'Rodrigo' }]]);
    await service.updatePerson(ACTOR, RODRIGO, {
      name: 'Rodrigo Cavalcante de Barros',
      role: 'CEO',
      email: 'rodrigo@movivo.com.br',
      document: '123.456.789-01',
      vestingStart: '2026-07-22',
      vestingCliffMonths: 12,
      vestingTotalMonths: 48,
    });
    expect(cipher.encryptText).toHaveBeenCalledWith('12345678901');
    expect(updates[0]).toMatchObject({ documentLast4: '8901', documentEncrypted: 'cifrado:11' });
    expect(updates[1]).toEqual({ name: 'Rodrigo Cavalcante de Barros' });
    const changes = JSON.stringify(audit.append.mock.calls[0]?.[1]);
    expect(changes).not.toContain('12345678901');
    expect(changes).toContain('"documentChanged":true');
  });

  it('sem o campo de CPF, mantém o CPF guardado', async () => {
    const { service, cipher, updates } = setup([[{ id: RODRIGO, name: 'Rodrigo' }]]);
    await service.updatePerson(ACTOR, RODRIGO, { name: 'Rodrigo' });
    expect(cipher.encryptText).not.toHaveBeenCalled();
    expect(updates[0]).not.toHaveProperty('documentLast4');
  });

  it('vesting sem prazo é recusado com mensagem legível', async () => {
    const { service } = setup([[{ id: RODRIGO, name: 'Rodrigo' }]]);
    await expect(
      service.updatePerson(ACTOR, RODRIGO, { name: 'Rodrigo', vestingStart: '2026-07-22' }),
    ).rejects.toThrow(BadRequestException);
  });
});

describe('documentos', () => {
  const file = (name: string, content = 'conteudo') => ({
    originalname: name,
    mimetype: 'application/pdf',
    size: content.length,
    buffer: Buffer.from(content),
  });

  it('guarda o arquivo cifrado com hash e audita', async () => {
    const { service, inserted, cipher, audit } = setup();
    await service.uploadDocument(ACTOR, file('contrato.pdf'), {
      title: 'Contrato social',
      category: 'CONTRATO_SOCIAL',
      documentDate: '2026-07-22',
      expiresOn: '',
      personId: '',
    });
    expect(cipher.encryptBytes).toHaveBeenCalled();
    expect(inserted[0]?.values).toMatchObject({
      fileName: 'contrato.pdf',
      mimeType: 'application/pdf',
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      expiresOn: null,
      personId: null,
    });
    expect(inserted[1]?.values).toMatchObject({ payload: expect.any(Buffer) });
    expect(audit.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'company_document.upload' }),
    );
  });

  it('recusa formato fora da lista', async () => {
    const { service } = setup();
    await expect(
      service.uploadDocument(ACTOR, file('script.exe'), { title: 'X', category: 'OUTROS' }),
    ).rejects.toThrow(/Formato não aceito/);
  });

  it('baixa decifrando e confere o hash; download fica auditado', async () => {
    const content = Buffer.from('conteudo');
    const { createHash } = await import('node:crypto');
    const sha256 = createHash('sha256').update(content).digest('hex');
    const { service, audit } = setup([
      [
        {
          fileName: 'contrato.pdf',
          mimeType: 'application/pdf',
          sha256,
          payload: Buffer.concat([Buffer.from('X'), content]),
        },
      ],
    ]);
    const result = await service.downloadDocument(ACTOR, DOC);
    expect(result.content.toString()).toBe('conteudo');
    expect(audit.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'company_document.download' }),
    );
  });

  it('arquivo adulterado não é entregue', async () => {
    const { service } = setup([
      [
        {
          fileName: 'a.pdf',
          mimeType: 'application/pdf',
          sha256: '0'.repeat(64),
          payload: Buffer.from('Xabc'),
        },
      ],
    ]);
    await expect(service.downloadDocument(ACTOR, DOC)).rejects.toBeInstanceOf(ConflictException);
  });

  it('excluir apaga o arquivo e mantém o registro', async () => {
    const { service, tx, updates } = setup([[{ title: 'Contrato social' }]]);
    await service.deleteDocument(ACTOR, DOC);
    expect(updates[0]).toMatchObject({ deletedBy: ACTOR.userId });
    expect(tx.delete).toHaveBeenCalled();
  });
});

describe('RBAC de Sócios', () => {
  type Method =
    | 'distribution'
    | 'replace'
    | 'updatePerson'
    | 'uploadDocument'
    | 'downloadDocument'
    | 'deleteDocument';
  const capabilities = (method: Method) =>
    Reflect.getMetadata(
      CAPABILITIES_KEY,
      PartnersController.prototype[method] as (...args: never[]) => unknown,
    ) as string[];

  it('leitura exige PARTNERS_READ e toda escrita exige também PARTNERS_WRITE', () => {
    expect(capabilities('distribution')).toEqual([Capability.PARTNERS_READ]);
    expect(capabilities('downloadDocument')).toEqual([Capability.PARTNERS_READ]);
    for (const method of ['replace', 'updatePerson', 'uploadDocument', 'deleteDocument'] as const) {
      expect(capabilities(method)).toEqual([Capability.PARTNERS_READ, Capability.PARTNERS_WRITE]);
    }
  });

  it('concede Sócios somente ao ADMIN', () => {
    for (const [role, granted] of Object.entries(CAPABILITIES_BY_ROLE)) {
      const has =
        granted.includes(Capability.PARTNERS_READ) || granted.includes(Capability.PARTNERS_WRITE);
      expect(has).toBe(role === 'ADMIN');
    }
  });

  it('FINANCE recebe 403 na leitura, na escrita e no download', () => {
    const guard = (method: Method) =>
      new CapabilitiesGuard({
        getAllAndOverride: () => capabilities(method),
      } as never).canActivate({
        getHandler: () => undefined,
        getClass: () => undefined,
        switchToHttp: () => ({ getRequest: () => ({ user: { role: 'FINANCE' } }) }),
      } as never);
    expect(() => guard('distribution')).toThrow(ForbiddenException);
    expect(() => guard('replace')).toThrow(ForbiddenException);
    expect(() => guard('downloadDocument')).toThrow(ForbiddenException);
  });
});
