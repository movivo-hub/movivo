import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import { TenantDatabase } from '../../core/database';
import { REDIS_CLIENT } from '../../core/redis/redis.constants';
import { REDIS_KEY_BUILDER, RedisKeyBuilder } from '../../core/redis/redis-key.util';
import { AuditService } from '../admin/audit.service';

export interface AccessMeta {
  ip?: string | null;
  userAgent?: string | null;
}

export function accessMetaFrom(req: Request): AccessMeta {
  return { ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null };
}

export const AUTH_AUDIT_ACTIONS = {
  login: 'AUTH_LOGIN',
  loginFailed: 'AUTH_LOGIN_FAILED',
  logout: 'AUTH_LOGOUT',
  refreshReuse: 'AUTH_REFRESH_REUSE_DETECTED',
  passwordChanged: 'AUTH_PASSWORD_CHANGED',
  mfaEnrolled: 'AUTH_MFA_ENROLLED',
  mfaFailed: 'AUTH_MFA_FAILED',
  mfaRecoveryUsed: 'AUTH_MFA_RECOVERY_USED',
  mfaReset: 'AUTH_MFA_RESET',
  stepUpGranted: 'AUTH_STEP_UP_GRANTED',
  stepUpFailed: 'AUTH_STEP_UP_FAILED',
} as const;

export type AuthAuditAction = (typeof AUTH_AUDIT_ACTIONS)[keyof typeof AUTH_AUDIT_ACTIONS];

const FAILED_LOGIN_AUDIT_WINDOW_SECONDS = 300;
const MAX_USER_AGENT_LENGTH = 160;

@Injectable()
export class AuthAuditService {
  constructor(
    private readonly logger: PinoLogger,
    private readonly db: TenantDatabase,
    private readonly audit: AuditService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
  ) {
    this.logger.setContext(AuthAuditService.name);
  }

  async record(
    action: AuthAuditAction,
    staffId: string,
    meta: AccessMeta = {},
    extra: Record<string, unknown> = {},
  ): Promise<void> {
    try {
      await this.db.runAsSystem((tx) =>
        this.audit.append(tx, {
          actorId: staffId,
          userId: staffId,
          action,
          entityType: 'staff',
          entityId: staffId,
          changes: { ...extra, ...this.describe(meta) },
        }),
      );
    } catch (error) {
      this.logger.error(
        { event: 'auth_audit_failed', action, userId: staffId, err: error },
        'falha ao gravar a trilha de acesso',
      );
    }
  }

  async recordFailedLogin(staffId: string, meta: AccessMeta = {}): Promise<void> {
    await this.recordDeduped(AUTH_AUDIT_ACTIONS.loginFailed, staffId, meta, {
      reason: 'invalid_credentials',
    });
  }

  async recordFailedMfa(staffId: string, meta: AccessMeta = {}): Promise<void> {
    await this.recordDeduped(AUTH_AUDIT_ACTIONS.mfaFailed, staffId, meta, {
      reason: 'invalid_code',
    });
  }

  private async recordDeduped(
    action: AuthAuditAction,
    staffId: string,
    meta: AccessMeta,
    extra: Record<string, unknown>,
  ): Promise<void> {
    try {
      const counter = this.keys.global('auth-audit', action, staffId, 'count');
      const window = this.keys.global('auth-audit', action, staffId, 'window');
      const attempts = await this.redis.incr(counter);
      if (attempts === 1) await this.redis.expire(counter, FAILED_LOGIN_AUDIT_WINDOW_SECONDS * 4);
      const first = await this.redis.set(
        window,
        '1',
        'EX',
        FAILED_LOGIN_AUDIT_WINDOW_SECONDS,
        'NX',
      );
      if (first !== 'OK') return;
      await this.redis.del(counter);
      await this.record(action, staffId, meta, { ...extra, attemptsSinceLast: attempts });
    } catch (error) {
      this.logger.error(
        { event: 'auth_audit_failed', action, err: error },
        'falha ao registrar tentativa na trilha de acesso',
      );
    }
  }

  private describe(meta: AccessMeta): Record<string, string> {
    const out: Record<string, string> = {};
    if (meta.ip) out.ip = meta.ip.slice(0, 64);
    if (meta.userAgent) out.userAgent = meta.userAgent.slice(0, MAX_USER_AGENT_LENGTH);
    return out;
  }
}
