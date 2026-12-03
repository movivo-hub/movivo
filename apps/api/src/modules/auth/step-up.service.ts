import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { z } from 'zod';

import { AppConfigService } from '../../core/config';
import { TenantDatabase } from '../../core/database';
import { staff } from '../../core/database/schema';
import { REDIS_CLIENT } from '../../core/redis/redis.constants';
import { REDIS_KEY_BUILDER, RedisKeyBuilder } from '../../core/redis/redis-key.util';
import { strictSafeParse } from '../../core/validation/strict-input';
import { AUTH_AUDIT_ACTIONS, AuthAuditService, type AccessMeta } from './auth-audit.service';
import type { AuthenticatedUser } from './jwt.strategy';
import { MfaService } from './mfa.service';
import { PasswordService } from './password.service';

export const STEP_UP_TTL_SECONDS = 300;
export const STEP_UP_HEADER = 'x-step-up-token';
const PASSWORD_FAILURE_LIMIT = 5;
const PASSWORD_FAILURE_WINDOW_SECONDS = 900;

export const stepUpInputSchema = z.object({
  password: z.string().min(1).max(256),
  code: z.string().trim().max(20).optional().default(''),
});

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export class StepUpRequiredException extends ForbiddenException {
  constructor(message = 'Confirme sua senha e o código do autenticador para continuar.') {
    super({ code: 'STEP_UP_REQUIRED', message });
  }
}

@Injectable()
export class StepUpService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly config: AppConfigService,
    private readonly passwords: PasswordService,
    private readonly mfa: MfaService,
    private readonly trail: AuthAuditService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
  ) {}

  async elevate(actor: AuthenticatedUser, body: unknown, meta: AccessMeta = {}) {
    const parsed = strictSafeParse(stepUpInputSchema, body);
    if (!parsed.success) throw new UnauthorizedException('Informe a senha.');
    const { password, code } = parsed.data;

    const failKey = this.keys.global('step-up-fail', actor.userId);
    if (Number((await this.redis.get(failKey)) ?? 0) >= PASSWORD_FAILURE_LIMIT) {
      throw new HttpException(
        'Muitas tentativas. Aguarde 15 minutos para confirmar de novo.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .select({
          passwordHash: staff.passwordHash,
          status: staff.status,
          mfaEnabledAt: staff.mfaEnabledAt,
        })
        .from(staff)
        .where(eq(staff.id, actor.userId))
        .limit(1),
    );
    if (!row || row.status !== 'ACTIVE') throw new UnauthorizedException('Conta inativa.');

    const fail = async (message: string) => {
      const failures = await this.redis.incr(failKey);
      if (failures === 1) await this.redis.expire(failKey, PASSWORD_FAILURE_WINDOW_SECONDS);
      await this.trail.record(AUTH_AUDIT_ACTIONS.stepUpFailed, actor.userId, meta);
      throw new UnauthorizedException(message);
    };

    if (!(await this.passwords.verify(row.passwordHash, password))) {
      return fail('Senha incorreta.');
    }
    if (row.mfaEnabledAt) {
      if (!code) return fail('Informe o código do aplicativo autenticador.');
      if (!(await this.mfa.verifyStepUpCode(actor.userId, code, meta))) {
        return fail('Código do autenticador inválido.');
      }
    } else if (this.config.mfa.required) {
      throw new ForbiddenException('Ative o MFA na sua conta antes de fazer ações críticas.');
    }

    await this.redis.del(failKey);
    const token = randomBytes(32).toString('base64url');
    await this.redis.set(
      this.keys.global('step-up', sha256(token)),
      JSON.stringify({ userId: actor.userId, jti: actor.jti }),
      'EX',
      STEP_UP_TTL_SECONDS,
    );
    await this.trail.record(AUTH_AUDIT_ACTIONS.stepUpGranted, actor.userId, meta);
    return {
      token,
      expiresAt: new Date(Date.now() + STEP_UP_TTL_SECONDS * 1000).toISOString(),
    };
  }

  async assert(actor: AuthenticatedUser, token: string | undefined): Promise<void> {
    if (!token || token.length > 100) throw new StepUpRequiredException();
    const raw = await this.redis.get(this.keys.global('step-up', sha256(token)));
    if (!raw) throw new StepUpRequiredException('A confirmação expirou. Confirme de novo.');
    const state = JSON.parse(raw) as { userId?: string; jti?: string };
    const same = (a: string | undefined, b: string) =>
      a !== undefined && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
    if (!same(state.userId, actor.userId) || !same(state.jti, actor.jti)) {
      throw new StepUpRequiredException();
    }
  }
}
