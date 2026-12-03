import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  CAPABILITIES_BY_ROLE,
  ControlCenterCapability as Capability,
  socialCalendarResponseSchema,
} from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import { CAPABILITIES_KEY } from '../auth/capabilities.decorator';
import { CapabilitiesGuard } from '../auth/capabilities.guard';
import { SocialCalendarController } from './social-calendar.controller';
import {
  buildSocialSystemPrompt,
  networkKeyFrom,
  SocialCalendarService,
} from './social-calendar.service';

const ACTOR = { userId: '22222222-2222-4222-8222-222222222222', role: 'ADMIN', jti: 'j' } as const;
const POST = '33333333-3333-4333-8333-333333333333';
const MEDIA = '44444444-4444-4444-8444-444444444444';

function chain(rows: unknown[]) {
  const value: Record<string, unknown> = {};
  for (const name of ['from', 'leftJoin', 'innerJoin', 'where', 'orderBy'])
    value[name] = () => value;
  value.limit = () => Promise.resolve(rows);
  value.then = (resolve: (v: unknown[]) => unknown, reject?: (e: unknown) => unknown) =>
    Promise.resolve(rows).then(resolve, reject);
  return value;
}

function setup({ selects = [] as unknown[][], ai = '' as string | Error } = {}) {
  const queue = [...selects];
  const inserted: unknown[] = [];
  const updates: unknown[] = [];
  const tx = {
    select: vi.fn(() => chain(queue.shift() ?? [])),
    insert: vi.fn(() => ({
      values: (values: unknown) => {
        inserted.push(values);
        const rows = [{ id: POST }];
        const result = Object.assign(Promise.resolve(rows), {
          returning: () => Promise.resolve(rows),
          onConflictDoUpdate: () =>
            Object.assign(Promise.resolve(rows), { returning: () => Promise.resolve(rows) }),
        });
        return result;
      },
    })),
    update: vi.fn(() => ({
      set: (values: unknown) => {
        updates.push(values);
        return { where: () => Promise.resolve() };
      },
    })),
    delete: vi.fn(() => ({ where: () => Promise.resolve() })),
  };
  const db = { runAsSystem: vi.fn((cb: (t: unknown) => unknown) => cb(tx)) };
  const audit = { append: vi.fn() };
  const gateway = {
    routesFor: vi.fn(async () => [{ vendor: 'X', model: 'm' }]),
    complete: vi.fn(async () => {
      if (ai instanceof Error) throw ai;
      return { text: ai };
    }),
  };
  const config = {
    llm: {
      geminiApiKey: 'AIza-test',
      geminiModel: 'gemini-3.8-flash',
      geminiFallbackModel: 'gemini-3.5-flash-lite',
    },
  };
  const service = new SocialCalendarService(
    db as never,
    audit as never,
    gateway as never,
    config as never,
  );
  return { service, inserted, updates, audit, gateway, tx };
}

const profile = (network: string, name: string, captionLimit: number, over: object = {}) => ({
  network,
  name,
  icon: network,
  captionLimit,
  position: 1,
  handle: null,
  url: null,
  notes: null,
  archivedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
});
const INSTAGRAM = profile('INSTAGRAM', 'Instagram', 2200);
const X = profile('X', 'X (Twitter)', 280);

const postRow = (over: object = {}) => ({
  id: POST,
  title: 'Erros no agachamento',
  networks: ['INSTAGRAM', 'TIKTOK', 'ORKUT'],
  format: 'CARROSSEL',
  status: 'READY',
  pillar: 'EDUCACAO',
  scheduledAt: new Date('2026-12-02T21:00:00Z'),
  caption: 'Legenda',
  hashtags: '#treino',
  notes: '',
  assigneeId: null,
  publishedLinks: {},
  publishedAt: null,
  createdBy: null,
  createdAt: new Date('2026-11-30T12:00:00Z'),
  updatedAt: new Date('2026-11-30T12:00:00Z'),
  deletedAt: null,
  ...over,
});

describe('SocialCalendarService.calendar', () => {
  it('monta posts com mídia, as 6 redes, números, biblioteca e equipe', async () => {
    const { service } = setup({
      selects: [
        [{ post: postRow(), assigneeName: null }],
        [{ postId: POST, assetId: MEDIA }],
        [
          { ...INSTAGRAM, handle: 'movivo' },
          profile('ORKUT', 'Orkut', 1000, {
            icon: 'NAO_EXISTE',
            archivedAt: new Date(),
            position: 9,
          }),
        ],
        [
          {
            network: 'INSTAGRAM',
            month: '2026-11-01',
            followers: 120,
            reach: null,
            engagement: null,
          },
        ],
        [
          {
            id: MEDIA,
            title: 'Logo',
            fileName: 'logo.png',
            mimeType: 'image/png',
            sizeBytes: 100,
            uploadedByName: 'Rodrigo',
            createdAt: new Date(),
          },
        ],
        [{ id: ACTOR.userId, name: null, email: 'rodrigo@movivo.test' }],
      ],
    });
    const response = socialCalendarResponseSchema.parse(await service.calendar());
    const { data } = response;
    expect(data.posts[0]).toMatchObject({
      networks: ['INSTAGRAM', 'TIKTOK', 'ORKUT'],
      mediaIds: [MEDIA],
    });
    expect(data.profiles).toEqual([
      expect.objectContaining({ network: 'INSTAGRAM', handle: 'movivo', archived: false }),
      expect.objectContaining({ network: 'ORKUT', icon: 'GENERIC', archived: true }),
    ]);
    expect(data.metrics[0]).toMatchObject({ month: '2026-11', followers: 120 });
    expect(data.media[0]).toMatchObject({ usedInPosts: 1 });
    expect(data.team[0]).toEqual({ id: ACTOR.userId, name: 'rodrigo@movivo.test' });
    expect(data.aiAvailable).toBe(true);
  });
});

describe('posts', () => {
  it('cria post com mídia e audita', async () => {
    const { service, inserted, audit } = setup({ selects: [[INSTAGRAM], [{ id: MEDIA }]] });
    await service.createPost(ACTOR, {
      title: 'Erros no agachamento',
      networks: ['INSTAGRAM'],
      status: 'READY',
      scheduledAt: '2026-12-02T18:00:00-03:00',
      mediaIds: [MEDIA],
    });
    expect(inserted[0]).toMatchObject({ title: 'Erros no agachamento', status: 'READY' });
    expect(inserted[1]).toEqual([{ postId: POST, assetId: MEDIA, position: 0 }]);
    expect(audit.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'marketing.social.post.create' }),
    );
  });

  it('ideia não precisa de rede nem data', async () => {
    const { service, inserted } = setup();
    await service.createPost(ACTOR, { title: 'Ideia solta', status: 'IDEA' });
    expect(inserted[0]).toMatchObject({ status: 'IDEA', networks: [], scheduledAt: null });
  });

  it.each([
    [
      { title: 'x', networks: ['X'], caption: 'a'.repeat(281) },
      /limite do X \(Twitter\) \(281 de 280/,
    ],
    [{ title: 'x', networks: ['INSTAGRAM'], status: 'READY' }, /Informe a data/],
    [{ title: 'x', status: 'DRAFT' }, /pelo menos uma rede/],
    [{ title: 'x', networks: ['ORKUT'] }, /não está cadastrada/],
  ])('recusa post inválido %#', async (body, message) => {
    const { service } = setup({ selects: [[X]] });
    await expect(service.createPost(ACTOR, body)).rejects.toThrow(message);
  });

  it('rede removida continua num post que já a tinha, mas não entra em post novo', async () => {
    const removed = profile('ORKUT', 'Orkut', 1000, { archivedAt: new Date() });
    const { service } = setup({ selects: [[postRow({ networks: ['ORKUT'] })], [removed]] });
    await expect(
      service.updatePost(ACTOR, POST, { title: 'x', networks: ['ORKUT'] }),
    ).resolves.toBeDefined();
    const fresh = setup({ selects: [[removed]] });
    await expect(
      fresh.service.createPost(ACTOR, { title: 'x', networks: ['ORKUT'] }),
    ).rejects.toThrow(/não está cadastrada/);
  });

  it('marcar como publicado guarda o link e a data de publicação', async () => {
    const { service, updates } = setup({ selects: [[postRow()]] });
    await service.setStatus(ACTOR, POST, {
      status: 'PUBLISHED',
      publishedLinks: { INSTAGRAM: 'https://instagram.com/p/abc' },
    });
    expect(updates[0]).toMatchObject({
      status: 'PUBLISHED',
      publishedLinks: { INSTAGRAM: 'https://instagram.com/p/abc' },
      publishedAt: expect.any(Date),
    });
  });

  it('ideia sem data não vira "pronto"', async () => {
    const { service } = setup({ selects: [[postRow({ scheduledAt: null, status: 'IDEA' })]] });
    await expect(service.setStatus(ACTOR, POST, { status: 'READY' })).rejects.toThrow(
      BadRequestException,
    );
  });
});

describe('mídia', () => {
  const file = (name: string) => ({
    originalname: name,
    mimetype: 'image/png',
    size: 3,
    buffer: Buffer.from('png'),
  });

  it('guarda imagem com o tipo pela extensão', async () => {
    const { service, inserted } = setup();
    await service.uploadMedia(ACTOR, file('capa.png'), {});
    expect(inserted[0]).toMatchObject({ title: 'capa', mimeType: 'image/png', sizeBytes: 3 });
  });

  it('recusa formato fora da lista', async () => {
    const { service } = setup();
    await expect(service.uploadMedia(ACTOR, file('script.exe'), {})).rejects.toThrow(
      /Formato não aceito/,
    );
  });
});

describe('redes', () => {
  it('chave estável a partir do nome, sem acento', () => {
    expect(networkKeyFrom('Canal do Telegram')).toBe('CANAL_DO_TELEGRAM');
    expect(networkKeyFrom('Kwai ção')).toBe('KWAI_CAO');
    expect(networkKeyFrom('9gag')).toBe('REDE_9GAG');
  });

  it('rede conhecida usa a chave dela; se já existir, ganha sufixo', async () => {
    const { service, inserted } = setup({
      selects: [[INSTAGRAM, profile('THREADS', 'Fios', 500)]],
    });
    await service.createNetwork(ACTOR, { name: 'Threads', icon: 'THREADS', captionLimit: 500 });
    expect(inserted[0]).toMatchObject({ network: 'THREADS_2', name: 'Threads', position: 2 });
  });

  it('nome repetido é recusado', async () => {
    const { service } = setup({ selects: [[INSTAGRAM]] });
    await expect(
      service.createNetwork(ACTOR, { name: 'instagram', icon: 'GENERIC' }),
    ).rejects.toThrow(/Já existe uma rede chamada/);
  });

  it('rede removida com a mesma chave é reativada em vez de duplicada', async () => {
    const removed = profile('THREADS', 'Threads', 500, { archivedAt: new Date() });
    const { service, inserted, updates } = setup({ selects: [[removed]] });
    await service.createNetwork(ACTOR, { name: 'Threads', icon: 'THREADS', captionLimit: 500 });
    expect(inserted).toEqual([]);
    expect(updates[0]).toMatchObject({ archivedAt: null, name: 'Threads' });
  });

  it('remover só esconde a rede', async () => {
    const { service, updates } = setup({ selects: [[X]] });
    await service.archiveNetwork(ACTOR, 'X');
    expect(updates[0]).toMatchObject({ archivedAt: expect.any(Date) });
  });
});

describe('IA', () => {
  it('a marca vai no prompt com as regras do CREF/CFN e sem travessão', () => {
    const prompt = buildSocialSystemPrompt();
    expect(prompt).toMatch(/WhatsApp/);
    expect(prompt).toMatch(/Não prometa resultado garantido/);
    expect(prompt).toMatch(/Não use travessão/);
    expect(prompt).toMatch(/No X, no máximo 280/);
  });

  it('legenda: tira travessão, normaliza hashtags e respeita o limite da rede mais curta', async () => {
    const { service, gateway } = setup({
      selects: [[INSTAGRAM, X]],
      ai: JSON.stringify({
        caption: `Treine certo — sem pressa ${'a'.repeat(400)}`,
        hashtags: ['treino', '#saúde fitness'],
      }),
    });
    const { data } = await service.suggest({
      kind: 'CAPTION',
      networks: ['INSTAGRAM', 'X'],
      topic: 'agachamento',
    });
    expect(data.caption).not.toContain('—');
    expect(data.caption.length).toBeLessThanOrEqual(280);
    expect(data.hashtags).toEqual(['#treino', '#saúdefitness']);
    expect(gateway.complete).toHaveBeenCalledWith(
      expect.objectContaining({
        taskId: 'marketing.social_suggest',
        userId: null,
        dataClass: 'NON_HEALTH',
        routeOverrides: [
          expect.objectContaining({ vendor: 'GEMINI', model: 'gemini-3.8-flash' }),
          expect.objectContaining({ vendor: 'GEMINI', model: 'gemini-3.5-flash-lite' }),
        ],
      }),
    );
  });

  it('ideias vêm com formato e pilar válidos', async () => {
    const { service } = setup({
      selects: [[profile('TIKTOK', 'TikTok', 4000)]],
      ai: `Aqui está: {"ideas":[{"title":"Mitos da corrida","angle":"Desmistificar","format":"VIDEO_CURTO","pillar":"EDUCACAO"},{"title":"Bastidor","format":"INVALIDO","pillar":"X"}]}`,
    });
    const { data } = await service.suggest({ kind: 'IDEAS', networks: ['TIKTOK'] });
    expect(data.ideas).toEqual([
      {
        title: 'Mitos da corrida',
        angle: 'Desmistificar',
        format: 'VIDEO_CURTO',
        pillar: 'EDUCACAO',
      },
      { title: 'Bastidor', angle: '', format: 'FEED', pillar: 'EDUCACAO' },
    ]);
  });

  it('IA fora do ar vira mensagem legível', async () => {
    const { service } = setup({ selects: [[INSTAGRAM]], ai: new Error('VENDOR_AUTH') });
    await expect(
      service.suggest({ kind: 'CAPTION', networks: ['INSTAGRAM'], topic: 'x' }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('legenda sem assunto nem rascunho é recusada antes de chamar a IA', async () => {
    const { service, gateway } = setup();
    await expect(service.suggest({ kind: 'CAPTION', networks: ['INSTAGRAM'] })).rejects.toThrow(
      BadRequestException,
    );
    expect(gateway.complete).not.toHaveBeenCalled();
  });
});

describe('RBAC do Calendário editorial', () => {
  type Method = 'calendar' | 'createPost' | 'mediaFile' | 'suggest' | 'deleteMedia';
  const capabilities = (method: Method) =>
    Reflect.getMetadata(
      CAPABILITIES_KEY,
      SocialCalendarController.prototype[method] as (...args: never[]) => unknown,
    ) as string[];

  it('leitura exige MARKETING_READ; escrita e IA exigem também MARKETING_WRITE', () => {
    expect(capabilities('calendar')).toEqual([Capability.MARKETING_READ]);
    expect(capabilities('mediaFile')).toEqual([Capability.MARKETING_READ]);
    for (const method of ['createPost', 'suggest', 'deleteMedia'] as const) {
      expect(capabilities(method)).toEqual([Capability.MARKETING_READ, Capability.MARKETING_WRITE]);
    }
  });

  it('FINANCE não acessa', () => {
    expect(CAPABILITIES_BY_ROLE.FINANCE).not.toContain(Capability.MARKETING_READ);
    const guard = new CapabilitiesGuard({
      getAllAndOverride: () => capabilities('calendar'),
    } as never);
    expect(() =>
      guard.canActivate({
        getHandler: () => undefined,
        getClass: () => undefined,
        switchToHttp: () => ({ getRequest: () => ({ user: { role: 'FINANCE' } }) }),
      } as never),
    ).toThrow(ForbiddenException);
  });
});
