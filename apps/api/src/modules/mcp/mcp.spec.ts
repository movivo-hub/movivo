import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import { McpOauthService, OAuthError } from './mcp-oauth.service';
import { McpServerService } from './mcp-server.service';

const STAFF = '11111111-1111-4111-8111-111111111111';
const ADMIN = { userId: STAFF, role: 'ADMIN', jti: 'j' } as const;
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';

function chain(rows: unknown[]) {
  const value: Record<string, unknown> = {};
  for (const name of ['from', 'where', 'innerJoin', 'leftJoin', 'orderBy'])
    value[name] = () => value;
  value.limit = () => Promise.resolve(rows);
  value.then = (resolve: (v: unknown[]) => unknown) => Promise.resolve(rows).then(resolve);
  return value;
}

function setup({ selects = [] as unknown[][], updated = [{ id: 'g1' }] as unknown[] } = {}) {
  const queue = [...selects];
  const inserted: unknown[] = [];
  const tx = {
    select: vi.fn(() => chain(queue.shift() ?? [])),
    insert: vi.fn(() => ({
      values: (values: unknown) => {
        inserted.push(values);
        return Promise.resolve();
      },
    })),
    update: vi.fn(() => ({
      set: () => ({
        where: () => Object.assign(Promise.resolve(), { returning: async () => updated }),
      }),
    })),
  };
  const db = { runAsSystem: vi.fn((cb: (t: unknown) => unknown) => cb(tx)) };
  const store = new Map<string, string>();
  const redis = {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => store.set(key, value)),
    del: vi.fn(async (key: string) => store.delete(key)),
    ttl: vi.fn(async () => 500),
    getdel: vi.fn(async (key: string) => {
      const value = store.get(key) ?? null;
      store.delete(key);
      return value;
    }),
  };
  const config = {
    apiPublicUrl: 'https://api.movivo.test',
    globalPrefix: 'api/v1',
    adminPanelUrl: 'https://admin.movivo.test',
    mcpRedirectHosts: ['claude.ai', 'chatgpt.com'],
  };
  const audit = { append: vi.fn() };
  const service = new McpOauthService(
    db as never,
    config as never,
    audit as never,
    redis as never,
    { global: (...parts: string[]) => parts.join(':') } as never,
  );
  return { service, inserted, store, audit };
}

const client = {
  clientId: 'movivo-1',
  clientName: 'Claude',
  redirectUris: [REDIRECT],
  clientSecretHash: null,
};
const verifier = 'v'.repeat(50);
const challenge = createHash('sha256').update(verifier).digest('base64url');

describe('registro do app', () => {
  it('só aceita destino de login na lista liberada e em HTTPS', async () => {
    const { service } = setup({ selects: [[{ total: 0 }]] });
    await expect(
      service.register({ client_name: 'X', redirect_uris: ['https://evil.test/cb'] }),
    ).rejects.toBeInstanceOf(OAuthError);
    await expect(
      service.register({ client_name: 'X', redirect_uris: ['http://claude.ai/cb'] }),
    ).rejects.toThrow(/HTTPS/);
  });

  it('app público recebe client_id sem segredo; confidencial recebe segredo (guardado só o hash)', async () => {
    const { service, inserted } = setup({ selects: [[{ total: 0 }], [{ total: 1 }]] });
    const open = await service.register({ client_name: 'Claude', redirect_uris: [REDIRECT] });
    expect(open.client_id).toMatch(/^movivo-/);
    expect('client_secret' in open).toBe(false);
    const closed = await service.register({
      client_name: 'ChatGPT',
      redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
      token_endpoint_auth_method: 'client_secret_post',
    });
    expect(closed.client_secret).toBeTruthy();
    expect(JSON.stringify(inserted)).not.toContain(closed.client_secret as string);
  });

  it('metadados apontam o recurso e o servidor de autorização', () => {
    const { service } = setup();
    expect(service.protectedResourceMetadata()).toMatchObject({
      resource: 'https://api.movivo.test/api/v1/mcp',
      authorization_servers: ['https://api.movivo.test'],
    });
    expect(service.authorizationServerMetadata().code_challenge_methods_supported).toEqual([
      'S256',
    ]);
  });
});

describe('autorização, consentimento e token', () => {
  const query = {
    response_type: 'code',
    client_id: 'movivo-1',
    redirect_uri: REDIRECT,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'abc',
  };

  it('sem PKCE S256 volta ao app com erro', async () => {
    const { service } = setup({ selects: [[client]] });
    const url = await service.authorize({ ...query, code_challenge_method: 'plain' });
    expect(url).toContain('error=invalid_request');
  });

  it('destino diferente do cadastrado não redireciona para lugar nenhum', async () => {
    const { service } = setup({ selects: [[client]] });
    await expect(
      service.authorize({ ...query, redirect_uri: 'https://claude.ai/outro' }),
    ).rejects.toBeInstanceOf(OAuthError);
  });

  it('fluxo completo: consentimento → código de uso único → tokens', async () => {
    const { service, audit } = setup({ selects: [[client], [client], [client]] });
    const consentUrl = await service.authorize(query);
    expect(consentUrl).toMatch(/^https:\/\/admin\.movivo\.test\/dashboard\/conectar\?pedido=/);
    const pedido = new URL(consentUrl).searchParams.get('pedido') ?? '';

    const info = await service.consentInfo(ADMIN as never, pedido);
    expect(info.data).toMatchObject({ clientName: 'Claude', redirectHost: 'claude.ai' });

    const { data } = await service.consent(ADMIN as never, { request: pedido, approve: true });
    const back = new URL(data.redirectUrl);
    expect(back.origin + back.pathname).toBe(REDIRECT);
    expect(back.searchParams.get('state')).toBe('abc');
    expect(audit.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'connector.authorize' }),
    );
    const code = back.searchParams.get('code') ?? '';

    await expect(
      service.token(
        {
          grant_type: 'authorization_code',
          client_id: 'movivo-1',
          code,
          code_verifier: 'x'.repeat(50),
        },
        undefined,
      ),
    ).rejects.toThrow(/PKCE/);
    await expect(
      service.token(
        { grant_type: 'authorization_code', client_id: 'movivo-1', code, code_verifier: verifier },
        undefined,
      ),
    ).rejects.toThrow(/já usado/);
  });

  it('troca com o verificador certo devolve tokens e grava só os hashes', async () => {
    const { service, inserted } = setup({ selects: [[client], [client], [client]] });
    const pedido = new URL(await service.authorize(query)).searchParams.get('pedido') ?? '';
    const { data } = await service.consent(ADMIN as never, { request: pedido, approve: true });
    const code = new URL(data.redirectUrl).searchParams.get('code') ?? '';
    const tokens = await service.token(
      {
        grant_type: 'authorization_code',
        client_id: 'movivo-1',
        code,
        code_verifier: verifier,
        redirect_uri: REDIRECT,
      },
      undefined,
    );
    expect(tokens).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'marketing' });
    const stored = JSON.stringify(inserted);
    expect(stored).not.toContain(tokens.access_token);
    expect(stored).not.toContain(tokens.refresh_token);
  });

  it('recusar devolve access_denied ao app', async () => {
    const { service } = setup({ selects: [[client]] });
    const pedido = new URL(await service.authorize(query)).searchParams.get('pedido') ?? '';
    const { data } = await service.consent(ADMIN as never, { request: pedido, approve: false });
    expect(new URL(data.redirectUrl).searchParams.get('error')).toBe('access_denied');
  });

  it('quem não tem marketing não aprova conexão', async () => {
    const { service } = setup();
    await expect(
      service.consentInfo({ userId: STAFF, role: 'SUPPORT', jti: 'j' } as never, 'x'.repeat(43)),
    ).rejects.toThrow(/marketing/);
  });
});

describe('token do conector a cada chamada', () => {
  const token = 'a'.repeat(43);
  const row = (member: object) => ({
    grant: { id: 'g1', lastUsedAt: new Date() },
    clientName: 'Claude',
    member: { id: STAFF, name: 'Rodrigo', role: 'MARKETING', status: 'ACTIVE', ...member },
  });

  it('conta desativada ou sem marketing perde o acesso na hora', async () => {
    expect(
      await setup({ selects: [[row({ status: 'INACTIVE' })]] }).service.principal(
        `Bearer ${token}`,
      ),
    ).toBeNull();
    expect(
      await setup({ selects: [[row({ role: 'SUPPORT' })]] }).service.principal(`Bearer ${token}`),
    ).toBeNull();
    expect(await setup().service.principal(undefined)).toBeNull();
  });

  it('a pessoa vem do token, nunca dos argumentos', async () => {
    const principal = await setup({ selects: [[row({})]] }).service.principal(`Bearer ${token}`);
    expect(principal?.actor).toMatchObject({ userId: STAFF, role: 'MARKETING' });
  });
});

describe('servidor MCP', () => {
  const principal = {
    grantId: 'g1',
    clientName: 'Claude',
    staffName: 'Rodrigo',
    actor: { userId: STAFF, role: 'MARKETING', jti: 'mcp:g1' },
  };

  function server() {
    const ideas = {
      connectorChat: vi.fn(async () => 'chat-1'),
      logConnector: vi.fn(async () => undefined),
      recentIdeas: vi.fn(async () => []),
    };
    const calendar = {
      createPost: vi.fn(async () => ({ data: { id: '22222222-2222-4222-8222-222222222222' } })),
    };
    const service = new McpServerService({} as never, ideas as never, calendar as never);
    return { service, ideas, calendar };
  }

  it('initialize responde a versão pedida (ou a mais nova) e as instruções', async () => {
    const { service } = server();
    const result = (await service.handle(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      principal as never,
    )) as { result: { protocolVersion: string; instructions: string } };
    expect(result.result.protocolVersion).toBe('2025-06-18');
    expect(result.result.instructions).toContain('travessão');
  });

  it('lista as ferramentas só de marketing', async () => {
    const { service } = server();
    const result = (await service.handle(
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      principal as never,
    )) as {
      result: { tools: { name: string }[] };
    };
    expect(result.result.tools.map((tool) => tool.name)).toEqual([
      'ver_retrato_marketing',
      'ver_calendario',
      'ver_ideias_anteriores',
      'salvar_ideias',
      'registrar_resumo',
    ]);
  });

  it('notificação não tem resposta; método desconhecido é erro de protocolo', async () => {
    const { service } = server();
    expect(
      await service.handle(
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        principal as never,
      ),
    ).toBeNull();
    const unknown = (await service.handle(
      { jsonrpc: '2.0', id: 3, method: 'resources/list' },
      principal as never,
    )) as {
      error: { code: number };
    };
    expect(unknown.error.code).toBe(-32601);
  });

  it('salvar ideias grava com a conta do token e registra no histórico', async () => {
    const { service, calendar, ideas } = server();
    const result = (await service.handle(
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'salvar_ideias',
          arguments: {
            ideias: [
              { titulo: 'Treino de 20 min — em casa', formato: 'VIDEO_CURTO', pilar: 'EDUCACAO' },
            ],
            conversa: 'Dezembro',
          },
        },
      },
      principal as never,
    )) as { result: { isError: boolean } };
    expect(result.result.isError).toBe(false);
    expect(calendar.createPost).toHaveBeenCalledWith(
      principal.actor,
      expect.objectContaining({ title: expect.not.stringContaining('—'), status: 'IDEA' }),
    );
    expect(ideas.connectorChat).toHaveBeenCalledWith('g1', 'Claude', STAFF, 'Dezembro');
    expect(ideas.logConnector).toHaveBeenCalledWith(
      'chat-1',
      'TOOL',
      expect.stringContaining('1 ideia'),
      expect.any(Array),
      'Claude',
    );
  });

  it('ferramenta desconhecida é erro; argumento ruim volta como resultado com erro', async () => {
    const { service } = server();
    const unknown = (await service.handle(
      { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'apagar_tudo' } },
      principal as never,
    )) as { error: { code: number } };
    expect(unknown.error.code).toBe(-32602);
    const bad = (await service.handle(
      {
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: { name: 'ver_calendario', arguments: { mes: 'ontem' } },
      },
      principal as never,
    )) as { result: { isError: boolean } };
    expect(bad.result.isError).toBe(true);
  });
});
