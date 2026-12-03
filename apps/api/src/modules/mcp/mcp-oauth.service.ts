import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  connectorConsentInputSchema,
  ControlCenterCapability as Capability,
  type ConnectorInfoResponse,
} from '@movivo/shared';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

import { AppConfigService } from '../../core/config';
import { mcpOauthClients, mcpOauthGrants, staff } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { REDIS_CLIENT } from '../../core/redis/redis.constants';
import { REDIS_KEY_BUILDER, RedisKeyBuilder } from '../../core/redis/redis-key.util';
import { strictSafeParse } from '../../core/validation/strict-input';
import { AuditService } from '../admin/audit.service';
import { roleHasCapabilities } from '../auth/capabilities';
import type { AuthenticatedUser } from '../auth/jwt.strategy';

const TIMEZONE = 'America/Sao_Paulo' as const;
export const MCP_SCOPE = 'marketing';
const ACCESS_TTL_SECONDS = 60 * 60;
const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60;
const CODE_TTL_SECONDS = 5 * 60;
const REQUEST_TTL_SECONDS = 10 * 60;
const MAX_CLIENTS = 500;
const MARKETING = [Capability.MARKETING_READ, Capability.MARKETING_WRITE];

export class OAuthError extends Error {
  constructor(
    readonly error: string,
    readonly description: string,
    readonly status = 400,
  ) {
    super(description);
  }
}

interface PendingRequest {
  clientId: string;
  clientName: string;
  redirectUri: string;
  codeChallenge: string;
  state: string | null;
}

interface PendingCode {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  staffId: string;
}

export interface McpPrincipal {
  grantId: string;
  clientName: string;
  actor: AuthenticatedUser;
  staffName: string | null;
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const opaque = () => randomBytes(32).toString('base64url');

const registerSchema = z
  .object({
    client_name: z.string().trim().min(1).max(120).optional(),
    redirect_uris: z.array(z.string().max(500)).min(1).max(10),
    token_endpoint_auth_method: z
      .enum(['none', 'client_secret_post', 'client_secret_basic'])
      .default('none'),
    grant_types: z.array(z.string().max(60)).max(5).optional(),
    response_types: z.array(z.string().max(30)).max(3).optional(),
    scope: z.string().max(200).optional(),
  })
  .loose();

@Injectable()
export class McpOauthService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly config: AppConfigService,
    private readonly audit: AuditService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
  ) {}

  get issuer(): string {
    return this.config.apiPublicUrl.replace(/\/+$/, '');
  }

  private get base(): string {
    return `${this.issuer}/${this.config.globalPrefix}`;
  }

  get mcpUrl(): string {
    return `${this.base}/mcp`;
  }

  get resourceMetadataUrl(): string {
    return `${this.issuer}/.well-known/oauth-protected-resource/${this.config.globalPrefix}/mcp`;
  }

  protectedResourceMetadata() {
    return {
      resource: this.mcpUrl,
      authorization_servers: [this.issuer],
      scopes_supported: [MCP_SCOPE],
      bearer_methods_supported: ['header'],
      resource_name: 'MOVIVO · Marketing',
    };
  }

  authorizationServerMetadata() {
    return {
      issuer: this.issuer,
      authorization_endpoint: `${this.base}/oauth/authorize`,
      token_endpoint: `${this.base}/oauth/token`,
      registration_endpoint: `${this.base}/oauth/register`,
      revocation_endpoint: `${this.base}/oauth/revoke`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
      scopes_supported: [MCP_SCOPE],
    };
  }

  async register(body: unknown) {
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      throw new OAuthError('invalid_client_metadata', 'Cadastro do app fora do formato.');
    }
    const input = parsed.data;
    for (const uri of input.redirect_uris) this.assertRedirect(uri);
    const [{ total } = { total: 0 }] = await this.db.runAsSystem((tx) =>
      tx.select({ total: sql<number>`count(*)::int` }).from(mcpOauthClients),
    );
    if (Number(total) >= MAX_CLIENTS) {
      throw new OAuthError('invalid_client_metadata', 'Limite de apps cadastrados atingido.');
    }
    const clientId = `movivo-${randomUUID()}`;
    const confidential = input.token_endpoint_auth_method !== 'none';
    const secret = confidential ? opaque() : null;
    const clientName =
      [...(input.client_name ?? 'App conectado')]
        .filter((char) => char.charCodeAt(0) >= 32 && char !== '<' && char !== '>')
        .join('')
        .trim() || 'App conectado';
    await this.db.runAsSystem((tx) =>
      tx.insert(mcpOauthClients).values({
        clientId,
        clientName,
        redirectUris: input.redirect_uris,
        clientSecretHash: secret ? sha256(secret) : null,
      }),
    );
    return {
      client_id: clientId,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: clientName,
      redirect_uris: input.redirect_uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: input.token_endpoint_auth_method,
      scope: MCP_SCOPE,
      ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
    };
  }

  private assertRedirect(uri: string): URL {
    let url: URL;
    try {
      url = new URL(uri);
    } catch {
      throw new OAuthError('invalid_redirect_uri', 'Destino do login inválido.');
    }
    const host = url.hostname.toLowerCase();
    const local = host === 'localhost' || host === '127.0.0.1';
    if (!this.config.mcpRedirectHosts.includes(host)) {
      throw new OAuthError('invalid_redirect_uri', `O destino ${host} não está liberado.`);
    }
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
      throw new OAuthError('invalid_redirect_uri', 'O destino do login precisa ser HTTPS.');
    }
    if (url.hash || url.username || url.password) {
      throw new OAuthError('invalid_redirect_uri', 'Destino do login inválido.');
    }
    return url;
  }

  private async client(clientId: string) {
    const [row] = await this.db.runAsSystem((tx) =>
      tx.select().from(mcpOauthClients).where(eq(mcpOauthClients.clientId, clientId)),
    );
    return row ?? null;
  }

  async authorize(query: Record<string, unknown>): Promise<string> {
    const get = (key: string) => (typeof query[key] === 'string' ? (query[key] as string) : '');
    const client = await this.client(get('client_id'));
    if (!client) throw new OAuthError('invalid_client', 'App não cadastrado.');
    const redirectUri =
      get('redirect_uri') ||
      (client.redirectUris.length === 1 ? (client.redirectUris[0] ?? '') : '');
    if (!client.redirectUris.includes(redirectUri)) {
      throw new OAuthError('invalid_request', 'Destino do login diferente do cadastrado.');
    }
    this.assertRedirect(redirectUri);
    const state = get('state') || null;
    const back = (error: string, description: string) => {
      const url = new URL(redirectUri);
      url.searchParams.set('error', error);
      url.searchParams.set('error_description', description);
      if (state) url.searchParams.set('state', state);
      url.searchParams.set('iss', this.issuer);
      return url.toString();
    };
    if (get('response_type') !== 'code') return back('unsupported_response_type', 'Use code.');
    const challenge = get('code_challenge');
    if (get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(challenge)) {
      return back('invalid_request', 'PKCE com S256 é obrigatório.');
    }
    const scope = get('scope');
    if (scope && !scope.split(' ').every((item) => item === MCP_SCOPE)) {
      return back('invalid_scope', `Só o escopo ${MCP_SCOPE} está disponível.`);
    }
    const resource = get('resource');
    if (resource && resource.replace(/\/+$/, '') !== this.mcpUrl) {
      return back('invalid_target', 'Recurso desconhecido.');
    }
    const id = opaque();
    const pending: PendingRequest = {
      clientId: client.clientId,
      clientName: client.clientName,
      redirectUri,
      codeChallenge: challenge,
      state,
    };
    await this.redis.set(this.requestKey(id), JSON.stringify(pending), 'EX', REQUEST_TTL_SECONDS);
    return `${this.config.adminPanelUrl}/dashboard/conectar?pedido=${encodeURIComponent(id)}`;
  }

  private requestKey(id: string) {
    return this.keys.global('mcp-oauth', 'request', sha256(id));
  }

  private codeKey(code: string) {
    return this.keys.global('mcp-oauth', 'code', sha256(code));
  }

  private async pending(id: string): Promise<{ request: PendingRequest; ttl: number }> {
    if (!/^[A-Za-z0-9_-]{32,64}$/.test(id))
      throw new NotFoundException('Pedido de conexão inválido.');
    const key = this.requestKey(id);
    const [raw, ttl] = await Promise.all([this.redis.get(key), this.redis.ttl(key)]);
    if (!raw) {
      throw new NotFoundException(
        'Pedido de conexão expirado. Comece de novo no Claude ou no ChatGPT.',
      );
    }
    return { request: JSON.parse(raw) as PendingRequest, ttl: Math.max(0, ttl) };
  }

  async consentInfo(actor: AuthenticatedUser, id: string) {
    this.assertMarketing(actor);
    const { request, ttl } = await this.pending(id);
    return this.envelope({
      clientName: request.clientName,
      redirectHost: new URL(request.redirectUri).hostname,
      scope: MCP_SCOPE,
      expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
    });
  }

  async consent(actor: AuthenticatedUser, body: unknown) {
    this.assertMarketing(actor);
    const parsed = strictSafeParse(connectorConsentInputSchema, body);
    if (!parsed.success) throw new BadRequestException('Pedido inválido.');
    const { request } = await this.pending(parsed.data.request);
    await this.redis.del(this.requestKey(parsed.data.request));
    const url = new URL(request.redirectUri);
    if (request.state) url.searchParams.set('state', request.state);
    url.searchParams.set('iss', this.issuer);
    if (!parsed.data.approve) {
      url.searchParams.set('error', 'access_denied');
      return this.envelope({ redirectUrl: url.toString() });
    }
    const code = opaque();
    const value: PendingCode = {
      clientId: request.clientId,
      redirectUri: request.redirectUri,
      codeChallenge: request.codeChallenge,
      staffId: actor.userId,
    };
    await this.redis.set(this.codeKey(code), JSON.stringify(value), 'EX', CODE_TTL_SECONDS);
    await this.db.runAsSystem((tx) =>
      this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action: 'connector.authorize',
        entityType: 'mcp_oauth_grants',
        entityId: actor.userId,
        changes: { clientName: request.clientName, redirectHost: url.hostname },
      }),
    );
    url.searchParams.set('code', code);
    return this.envelope({ redirectUrl: url.toString() });
  }

  async token(body: Record<string, unknown>, basicAuth: string | undefined) {
    const get = (key: string) => (typeof body[key] === 'string' ? (body[key] as string) : '');
    const credentials = this.clientCredentials(get('client_id'), get('client_secret'), basicAuth);
    const client = await this.client(credentials.clientId);
    if (!client) throw new OAuthError('invalid_client', 'App não cadastrado.', 401);
    if (client.clientSecretHash) {
      const given = Buffer.from(sha256(credentials.secret));
      if (!credentials.secret || !timingSafeEqual(given, Buffer.from(client.clientSecretHash))) {
        throw new OAuthError('invalid_client', 'Credencial do app inválida.', 401);
      }
    }
    const grantType = get('grant_type');
    if (grantType === 'authorization_code') return this.exchangeCode(client.clientId, get);
    if (grantType === 'refresh_token') return this.refresh(client.clientId, get('refresh_token'));
    throw new OAuthError('unsupported_grant_type', 'Tipo de concessão não suportado.');
  }

  private clientCredentials(bodyId: string, bodySecret: string, basic: string | undefined) {
    if (basic?.startsWith('Basic ')) {
      const decoded = Buffer.from(basic.slice(6), 'base64').toString('utf8');
      const index = decoded.indexOf(':');
      if (index > 0) {
        return {
          clientId: decodeURIComponent(decoded.slice(0, index)),
          secret: decodeURIComponent(decoded.slice(index + 1)),
        };
      }
    }
    return { clientId: bodyId, secret: bodySecret };
  }

  private async exchangeCode(clientId: string, get: (key: string) => string) {
    const code = get('code');
    const raw = code ? await this.redis.getdel(this.codeKey(code)) : null;
    if (!raw) throw new OAuthError('invalid_grant', 'Código inválido, expirado ou já usado.');
    const pending = JSON.parse(raw) as PendingCode;
    if (pending.clientId !== clientId)
      throw new OAuthError('invalid_grant', 'Código de outro app.');
    const redirectUri = get('redirect_uri');
    if (redirectUri && redirectUri !== pending.redirectUri) {
      throw new OAuthError('invalid_grant', 'Destino do login diferente.');
    }
    const verifier = get('code_verifier');
    const computed = createHash('sha256').update(verifier).digest('base64url');
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || computed !== pending.codeChallenge) {
      throw new OAuthError('invalid_grant', 'Verificação PKCE falhou.');
    }
    const access = opaque();
    const refresh = opaque();
    await this.db.runAsSystem((tx) =>
      tx.insert(mcpOauthGrants).values({
        clientId,
        staffId: pending.staffId,
        scope: MCP_SCOPE,
        accessHash: sha256(access),
        accessExpiresAt: new Date(Date.now() + ACCESS_TTL_SECONDS * 1000),
        refreshHash: sha256(refresh),
        refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_SECONDS * 1000),
      }),
    );
    return this.tokenResponse(access, refresh);
  }

  private async refresh(clientId: string, token: string) {
    if (!token) throw new OAuthError('invalid_request', 'Informe o refresh_token.');
    const access = opaque();
    const refresh = opaque();
    const rows = await this.db.runAsSystem((tx) =>
      tx
        .update(mcpOauthGrants)
        .set({
          accessHash: sha256(access),
          accessExpiresAt: new Date(Date.now() + ACCESS_TTL_SECONDS * 1000),
          refreshHash: sha256(refresh),
          refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_SECONDS * 1000),
        })
        .where(
          and(
            eq(mcpOauthGrants.refreshHash, sha256(token)),
            eq(mcpOauthGrants.clientId, clientId),
            isNull(mcpOauthGrants.revokedAt),
            gt(mcpOauthGrants.refreshExpiresAt, new Date()),
          ),
        )
        .returning({ id: mcpOauthGrants.id }),
    );
    if (!rows.length) throw new OAuthError('invalid_grant', 'Renovação inválida ou revogada.');
    return this.tokenResponse(access, refresh);
  }

  private tokenResponse(access: string, refresh: string) {
    return {
      access_token: access,
      token_type: 'Bearer',
      expires_in: ACCESS_TTL_SECONDS,
      refresh_token: refresh,
      scope: MCP_SCOPE,
    };
  }

  async revokeToken(body: Record<string, unknown>) {
    const token = typeof body.token === 'string' ? body.token : '';
    if (!token) return {};
    const hash = sha256(token);
    await this.db.runAsSystem((tx) =>
      tx
        .update(mcpOauthGrants)
        .set({ revokedAt: new Date() })
        .where(
          and(
            isNull(mcpOauthGrants.revokedAt),
            sql`(${mcpOauthGrants.accessHash} = ${hash} OR ${mcpOauthGrants.refreshHash} = ${hash})`,
          ),
        ),
    );
    return {};
  }

  async principal(authorization: string | undefined): Promise<McpPrincipal | null> {
    if (!authorization?.startsWith('Bearer ')) return null;
    const token = authorization.slice(7).trim();
    if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) return null;
    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .select({ grant: mcpOauthGrants, clientName: mcpOauthClients.clientName, member: staff })
        .from(mcpOauthGrants)
        .innerJoin(mcpOauthClients, eq(mcpOauthClients.clientId, mcpOauthGrants.clientId))
        .innerJoin(staff, eq(staff.id, mcpOauthGrants.staffId))
        .where(
          and(
            eq(mcpOauthGrants.accessHash, sha256(token)),
            isNull(mcpOauthGrants.revokedAt),
            gt(mcpOauthGrants.accessExpiresAt, new Date()),
          ),
        ),
    );
    if (!row || row.member.status !== 'ACTIVE') return null;
    if (!roleHasCapabilities(row.member.role, MARKETING)) return null;
    const lastUsed = row.grant.lastUsedAt ? new Date(row.grant.lastUsedAt).getTime() : 0;
    if (Date.now() - lastUsed > 5 * 60_000) {
      await this.db.runAsSystem((tx) =>
        tx
          .update(mcpOauthGrants)
          .set({ lastUsedAt: new Date() })
          .where(eq(mcpOauthGrants.id, row.grant.id)),
      );
    }
    return {
      grantId: row.grant.id,
      clientName: row.clientName,
      staffName: row.member.name,
      actor: {
        userId: row.member.id,
        role: row.member.role,
        jti: `mcp:${row.grant.id}`,
      } as AuthenticatedUser,
    };
  }

  async info(actor: AuthenticatedUser): Promise<ConnectorInfoResponse> {
    const rows = await this.db.runAsSystem((tx) =>
      tx
        .select({
          grant: mcpOauthGrants,
          clientName: mcpOauthClients.clientName,
          staffName: staff.name,
        })
        .from(mcpOauthGrants)
        .innerJoin(mcpOauthClients, eq(mcpOauthClients.clientId, mcpOauthGrants.clientId))
        .innerJoin(staff, eq(staff.id, mcpOauthGrants.staffId))
        .where(
          and(isNull(mcpOauthGrants.revokedAt), gt(mcpOauthGrants.refreshExpiresAt, new Date())),
        )
        .orderBy(desc(mcpOauthGrants.createdAt))
        .limit(100),
    );
    return this.envelope({
      mcpUrl: this.mcpUrl,
      grants: rows.map((row) => ({
        id: row.grant.id,
        clientName: row.clientName,
        staffName: row.staffName,
        isMine: row.grant.staffId === actor.userId,
        createdAt: new Date(row.grant.createdAt).toISOString(),
        lastUsedAt: row.grant.lastUsedAt ? new Date(row.grant.lastUsedAt).toISOString() : null,
      })),
    });
  }

  async revokeGrant(actor: AuthenticatedUser, id: string) {
    await this.db.runAsSystem(async (tx) => {
      const [grant] = await tx.select().from(mcpOauthGrants).where(eq(mcpOauthGrants.id, id));
      if (!grant || grant.revokedAt) throw new NotFoundException('Conexão não encontrada.');
      if (grant.staffId !== actor.userId && actor.role !== 'ADMIN') {
        throw new ForbiddenException('Só quem conectou (ou um ADMIN) pode desconectar.');
      }
      await tx
        .update(mcpOauthGrants)
        .set({ revokedAt: new Date() })
        .where(eq(mcpOauthGrants.id, id));
      await this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action: 'connector.revoke',
        entityType: 'mcp_oauth_grants',
        entityId: id,
        changes: { staffId: grant.staffId },
      });
    });
    return this.envelope({ message: 'Conexão desfeita. O app perde o acesso na hora.' });
  }

  private assertMarketing(actor: AuthenticatedUser) {
    if (!roleHasCapabilities(actor.role, MARKETING)) {
      throw new ForbiddenException('Conectar exige permissão de marketing (leitura e escrita).');
    }
  }

  private envelope<T>(data: T) {
    return {
      data,
      meta: { generatedAt: new Date().toISOString(), timezone: TIMEZONE, dataQuality: [] },
    };
  }
}
