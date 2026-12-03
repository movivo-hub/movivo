import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { LoginInput } from '@movivo/shared';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';

import { AppConfigService, parseDurationSeconds } from '../../core/config';
import { TenantDatabase, type TenantRole, type TenantTransaction } from '../../core/database';
import { authSessions, staff } from '../../core/database/schema';
import { AUTH_AUDIT_ACTIONS, AuthAuditService, type AccessMeta } from './auth-audit.service';
import { MfaService, type MfaIdentity, type MfaMode } from './mfa.service';
import { PasswordService } from './password.service';
import { TokenDenylistService } from './token-denylist.service';
import { TokenService } from './token.service';

const CONCURRENT_REFRESH_WINDOW_MS = 30_000;

export interface MfaChallenge {
  mfa: { step: 'verify' | 'setup'; challengeToken: string };
}

export function isMfaChallenge(result: LoginResult | MfaChallenge): result is MfaChallenge {
  return 'mfa' in result;
}

export interface LoginResult {
  accessToken: string;
  refreshCookie: string;
  refreshExpiresAt: Date;
  user: { id: string; role: TenantRole };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly logger: PinoLogger,
    private readonly db: TenantDatabase,
    private readonly tokens: TokenService,
    private readonly denylist: TokenDenylistService,
    private readonly passwords: PasswordService,
    private readonly config: AppConfigService,
    private readonly trail: AuthAuditService,
    private readonly mfa: MfaService,
  ) {
    this.logger.setContext(AuthService.name);
  }

  async login(input: LoginInput, meta: AccessMeta = {}): Promise<LoginResult | MfaChallenge> {
    const user = await this.db.runAsSystem(async (tx) => {
      const [row] = await tx
        .select({
          id: staff.id,
          role: staff.role,
          passwordHash: staff.passwordHash,
          mfaEnabledAt: staff.mfaEnabledAt,
          status: staff.status,
        })
        .from(staff)
        .where(eq(staff.email, input.email))
        .limit(1);
      return row;
    });

    const ok = await this.passwords.verify(user?.passwordHash ?? null, input.password);
    if (!user || !ok || user.status !== 'ACTIVE') {
      if (user) await this.trail.recordFailedLogin(user.id, meta);
      throw new UnauthorizedException('Credenciais inválidas.');
    }

    const mode: MfaMode | null = this.mfa.modeFor(user);
    if (mode) {
      const challengeToken = await this.mfa.createChallenge(user.id, mode, user.passwordHash);
      return { mfa: { step: mode === 'VERIFY' ? 'verify' : 'setup', challengeToken } };
    }

    const result = await this.issueSession(user.id, user.role, randomUUID(), user.passwordHash);
    await this.trail.record(AUTH_AUDIT_ACTIONS.login, user.id, meta, { role: user.role });
    this.logger.info({ event: 'auth_login', userId: user.id, role: user.role }, 'login');
    return { ...result, user: { id: user.id, role: user.role } };
  }

  async completeMfaLogin(
    challengeToken: string,
    code: string,
    meta: AccessMeta = {},
  ): Promise<LoginResult> {
    return this.sessionFromMfa(await this.mfa.verifyLogin(challengeToken, code, meta), meta);
  }

  async startMfaSetup(challengeToken: string) {
    return this.mfa.beginSetup(challengeToken);
  }

  async enableMfa(
    challengeToken: string,
    code: string,
    meta: AccessMeta = {},
  ): Promise<LoginResult & { recoveryCodes: string[] }> {
    const { recoveryCodes, ...identity } = await this.mfa.enable(challengeToken, code, meta);
    return { ...(await this.sessionFromMfa(identity, meta)), recoveryCodes };
  }

  private async sessionFromMfa(identity: MfaIdentity, meta: AccessMeta): Promise<LoginResult> {
    const result = await this.issueSession(
      identity.userId,
      identity.role,
      randomUUID(),
      identity.passwordHash,
    );
    await this.trail.record(AUTH_AUDIT_ACTIONS.login, identity.userId, meta, {
      role: identity.role,
      mfa: identity.method,
    });
    this.logger.info(
      { event: 'auth_login', userId: identity.userId, role: identity.role, mfa: identity.method },
      'login',
    );
    return { ...result, user: { id: identity.userId, role: identity.role } };
  }

  async refresh(cookieValue: string | undefined, meta: AccessMeta = {}): Promise<LoginResult> {
    const parsed = this.parseRefreshCookie(cookieValue);
    if (!parsed) throw new UnauthorizedException('Refresh token ausente ou malformado.');

    const rotation = await this.db.runAsSystem(async (tx) => {
      const [lookup] = await tx
        .select({
          familyId: authSessions.familyId,
          userId: authSessions.userId,
          refreshTokenHash: authSessions.refreshTokenHash,
        })
        .from(authSessions)
        .where(eq(authSessions.id, parsed.sessionId))
        .limit(1);
      if (
        !lookup ||
        !this.tokens.safeEqualHash(
          lookup.refreshTokenHash,
          this.tokens.hashRefreshSecret(parsed.secret),
        )
      ) {
        throw new UnauthorizedException('Refresh token inválido.');
      }
      await this.lockFamily(tx, lookup.familyId);
      const [user] = await tx
        .select({ role: staff.role })
        .from(staff)
        .where(eq(staff.id, lookup.userId))
        .for('update')
        .limit(1);
      if (!user) throw new UnauthorizedException('Usuário da sessão não encontrado.');
      const [session] = await tx
        .select()
        .from(authSessions)
        .where(eq(authSessions.id, parsed.sessionId))
        .for('update')
        .limit(1);

      if (
        !session ||
        !this.tokens.safeEqualHash(
          session.refreshTokenHash,
          this.tokens.hashRefreshSecret(parsed.secret),
        )
      ) {
        throw new UnauthorizedException('Refresh token inválido.');
      }

      if (session.revokedAt !== null) {
        const revokedAgo = Date.now() - session.revokedAt.getTime();
        if (revokedAgo >= 0 && revokedAgo <= CONCURRENT_REFRESH_WINDOW_MS) {
          const [descendant] = await tx
            .select({ id: authSessions.id })
            .from(authSessions)
            .where(
              and(
                eq(authSessions.familyId, session.familyId),
                isNull(authSessions.revokedAt),
                gt(authSessions.expiresAt, new Date()),
              ),
            )
            .limit(1);
          if (descendant) {
            throw new ConflictException('Sessão já renovada. Repita a solicitação.');
          }
        }
        const rows = await tx
          .update(authSessions)
          .set({ revokedAt: new Date() })
          .where(and(eq(authSessions.familyId, session.familyId), isNull(authSessions.revokedAt)))
          .returning({ jti: authSessions.jti });
        return {
          kind: 'REUSE' as const,
          userId: session.userId,
          familyId: session.familyId,
          jtis: rows.map((row) => row.jti),
        };
      }

      if (session.expiresAt.getTime() <= Date.now()) {
        throw new UnauthorizedException('Refresh token expirado.');
      }

      const jti = randomUUID();
      const secret = this.tokens.generateRefreshSecret();
      const refreshTokenHash = this.tokens.hashRefreshSecret(secret);
      const expiresAt = session.expiresAt;

      await tx
        .update(authSessions)
        .set({ revokedAt: new Date() })
        .where(eq(authSessions.id, session.id));
      const [created] = await tx
        .insert(authSessions)
        .values({
          userId: session.userId,
          refreshTokenHash,
          jti,
          familyId: session.familyId,
          expiresAt,
        })
        .returning({ id: authSessions.id });
      if (!created) throw new Error('Falha ao criar a sessão de autenticação.');

      return {
        kind: 'ROTATED' as const,
        userId: session.userId,
        role: user.role,
        oldJti: session.jti,
        newJti: jti,
        refreshCookie: `${created.id}.${secret}`,
        refreshExpiresAt: expiresAt,
      };
    });

    const denyUntil = this.accessDenyUntil();
    if (rotation.kind === 'REUSE') {
      await Promise.all(rotation.jtis.map((jti) => this.denylist.revoke(jti, denyUntil)));
      await this.trail.record(AUTH_AUDIT_ACTIONS.refreshReuse, rotation.userId, meta, {
        familyId: rotation.familyId,
        sessionsRevoked: rotation.jtis.length,
      });
      this.logger.warn(
        {
          event: 'auth_refresh_reuse',
          userId: rotation.userId,
          familyId: rotation.familyId,
        },
        'refresh reuse — família invalidada',
      );
      throw new UnauthorizedException('Acesso reutilizado. Sessão encerrada por segurança.');
    }

    await this.denylist.revoke(rotation.oldJti, denyUntil);
    const access = this.tokens.signAccessToken(rotation.userId, rotation.role, rotation.newJti);
    return {
      accessToken: access.token,
      refreshCookie: rotation.refreshCookie,
      refreshExpiresAt: rotation.refreshExpiresAt,
      user: { id: rotation.userId, role: rotation.role },
    };
  }

  async getProfile(userId: string): Promise<{ name: string | null; avatarPath: string | null }> {
    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .select({ name: staff.name, avatarPath: staff.avatarPath })
        .from(staff)
        .where(eq(staff.id, userId))
        .limit(1),
    );
    return { name: row?.name ?? null, avatarPath: row?.avatarPath ?? null };
  }

  async assertActiveSession(userId: string, role: TenantRole, jti: string): Promise<void> {
    if (role === 'USER') throw new UnauthorizedException('Conta interna inválida.');
    const [session] = await this.db.runAsSystem((tx) =>
      tx
        .select({ id: authSessions.id })
        .from(authSessions)
        .innerJoin(staff, eq(staff.id, authSessions.userId))
        .where(
          and(
            eq(authSessions.userId, userId),
            eq(authSessions.jti, jti),
            isNull(authSessions.revokedAt),
            gt(authSessions.expiresAt, new Date()),
            eq(staff.role, role),
            eq(staff.status, 'ACTIVE'),
          ),
        )
        .limit(1),
    );
    if (!session) throw new UnauthorizedException('Sessão inválida ou revogada.');
  }

  async logout(
    userId: string,
    _role: TenantRole,
    jti: string,
    meta: AccessMeta = {},
  ): Promise<void> {
    const rows = await this.db.runAsSystem(async (tx) => {
      const [session] = await tx
        .select({ familyId: authSessions.familyId })
        .from(authSessions)
        .where(and(eq(authSessions.userId, userId), eq(authSessions.jti, jti)))
        .limit(1);
      if (!session) throw new UnauthorizedException('Sessão inválida.');
      await this.lockFamily(tx, session.familyId);
      return this.revokeFamily(tx, session.familyId);
    });
    await Promise.all(rows.map((row) => this.denylist.revoke(row.jti, this.accessDenyUntil())));
    await this.trail.record(AUTH_AUDIT_ACTIONS.logout, userId, meta);
    this.logger.info({ event: 'auth_logout', userId }, 'logout');
  }

  async logoutRefresh(cookieValue: string | undefined, meta: AccessMeta = {}): Promise<void> {
    const parsed = this.parseRefreshCookie(cookieValue);
    if (!parsed) throw new UnauthorizedException('Refresh token ausente ou malformado.');
    const result = await this.db.runAsSystem(async (tx) => {
      const [session] = await tx
        .select()
        .from(authSessions)
        .where(eq(authSessions.id, parsed.sessionId))
        .limit(1);
      if (
        !session ||
        !this.tokens.safeEqualHash(
          session.refreshTokenHash,
          this.tokens.hashRefreshSecret(parsed.secret),
        )
      )
        throw new UnauthorizedException('Refresh token inválido.');
      await this.lockFamily(tx, session.familyId);
      return { userId: session.userId, rows: await this.revokeFamily(tx, session.familyId) };
    });
    await Promise.all(
      result.rows.map((row) => this.denylist.revoke(row.jti, this.accessDenyUntil())),
    );
    await this.trail.record(AUTH_AUDIT_ACTIONS.logout, result.userId, meta);
    this.logger.info({ event: 'auth_logout', userId: result.userId }, 'logout');
  }

  private async lockFamily(tx: TenantTransaction, familyId: string): Promise<void> {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${familyId}, 0))`);
  }

  private revokeFamily(tx: TenantTransaction, familyId: string) {
    return tx
      .update(authSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(authSessions.familyId, familyId), isNull(authSessions.revokedAt)))
      .returning({ jti: authSessions.jti });
  }

  private async issueSession(
    userId: string,
    role: TenantRole,
    familyId: string,
    passwordHash: string | null,
  ): Promise<Omit<LoginResult, 'user'>> {
    const jti = randomUUID();
    const secret = this.tokens.generateRefreshSecret();
    const refreshTokenHash = this.tokens.hashRefreshSecret(secret);
    const expiresAt = new Date(Date.now() + this.config.jwt.refreshTtlSeconds * 1000);

    const sessionId = await this.db.runAsSystem(async (tx) => {
      const [current] = await tx
        .select({ passwordHash: staff.passwordHash, role: staff.role })
        .from(staff)
        .where(eq(staff.id, userId))
        .for('update')
        .limit(1);
      if (!current || current.passwordHash !== passwordHash || current.role !== role) {
        throw new UnauthorizedException('Credenciais alteradas durante o login.');
      }
      const [created] = await tx
        .insert(authSessions)
        .values({ userId, refreshTokenHash, jti, familyId, expiresAt })
        .returning({ id: authSessions.id });
      if (!created) throw new Error('Falha ao criar a sessão de autenticação.');
      return created.id;
    });

    const access = this.tokens.signAccessToken(userId, role, jti);
    return {
      accessToken: access.token,
      refreshCookie: `${sessionId}.${secret}`,
      refreshExpiresAt: expiresAt,
    };
  }

  private accessDenyUntil(): number {
    return Math.floor(Date.now() / 1000) + parseDurationSeconds(this.config.jwt.accessTtl);
  }

  private parseRefreshCookie(
    value: string | undefined,
  ): { sessionId: string; secret: string } | null {
    if (!value) return null;
    const dot = value.indexOf('.');
    if (dot <= 0) return null;
    const sessionId = value.slice(0, dot);
    const secret = value.slice(dot + 1);
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        sessionId,
      ) ||
      !/^[0-9a-f]{64}$/i.test(secret)
    )
      return null;
    return { sessionId, secret };
  }
}
