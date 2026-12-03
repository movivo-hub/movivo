import { createHash, randomBytes } from 'node:crypto';

import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { Redis } from 'ioredis';

import { AppConfigService } from '../../core/config';
import { HealthCipherService, TenantDatabase, type TenantRole } from '../../core/database';
import { staff } from '../../core/database/schema';
import { REDIS_CLIENT } from '../../core/redis/redis.constants';
import { REDIS_KEY_BUILDER, RedisKeyBuilder } from '../../core/redis/redis-key.util';
import { AUTH_AUDIT_ACTIONS, AuthAuditService, type AccessMeta } from './auth-audit.service';
import { buildOtpauthUri, generateTotpSecret, verifyTotp } from './totp';

export type MfaMode = 'VERIFY' | 'SETUP';

export interface MfaIdentity {
  userId: string;
  role: TenantRole;
  passwordHash: string;
  method: 'totp' | 'recovery' | 'enrollment';
}

interface ChallengeState {
  staffId: string;
  mode: MfaMode;
  passwordFingerprint: string;
  pendingSecret?: string;
}

export const MFA_CHALLENGE_TTL_SECONDS = 300;
const CHALLENGE_MAX_WRONG_CODES = 5;
const LOCK_THRESHOLD = 10;
const LOCK_WINDOW_SECONDS = 900;
const RECOVERY_CODE_COUNT = 10;
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export function generateRecoveryCode(): string {
  const bytes = randomBytes(10);
  const chars = Array.from(bytes, (b) => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]);
  return `${chars.slice(0, 5).join('')}-${chars.slice(5).join('')}`;
}

export function normalizeRecoveryCode(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase();
}

export function looksLikeRecoveryCode(input: string): boolean {
  return /^[A-Z2-9]{10}$/.test(normalizeRecoveryCode(input));
}

export const hashRecoveryCode = (input: string) => sha256(normalizeRecoveryCode(input));

@Injectable()
export class MfaService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly cipher: HealthCipherService,
    private readonly config: AppConfigService,
    private readonly trail: AuthAuditService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
  ) {}

  modeFor(account: { mfaEnabledAt: Date | null }): MfaMode | null {
    if (account.mfaEnabledAt) return 'VERIFY';
    return this.config.mfa.required ? 'SETUP' : null;
  }

  async createChallenge(staffId: string, mode: MfaMode, passwordHash: string): Promise<string> {
    const token = randomBytes(32).toString('hex');
    const state: ChallengeState = {
      staffId,
      mode,
      passwordFingerprint: sha256(passwordHash),
    };
    await this.redis.set(
      this.challengeKey(token),
      JSON.stringify(state),
      'EX',
      MFA_CHALLENGE_TTL_SECONDS,
    );
    return token;
  }

  async beginSetup(
    token: string,
  ): Promise<{ secret: string; otpauthUri: string; account: string }> {
    const state = await this.loadChallenge(token, 'SETUP');
    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .select({ email: staff.email, mfaEnabledAt: staff.mfaEnabledAt })
        .from(staff)
        .where(eq(staff.id, state.staffId))
        .limit(1),
    );
    if (!row || row.mfaEnabledAt) throw this.expired();

    const secret = state.pendingSecret ?? generateTotpSecret();
    if (!state.pendingSecret) {
      await this.saveChallenge(token, { ...state, pendingSecret: secret });
    }
    return {
      secret,
      otpauthUri: buildOtpauthUri(this.config.mfa.issuer, row.email, secret),
      account: row.email,
    };
  }

  async verifyLogin(token: string, code: string, meta: AccessMeta = {}): Promise<MfaIdentity> {
    const state = await this.loadChallenge(token, 'VERIFY');
    await this.assertNotLocked(state.staffId);

    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .select({
          role: staff.role,
          passwordHash: staff.passwordHash,
          secretCipher: staff.mfaSecretCipher,
          enabledAt: staff.mfaEnabledAt,
          lastStep: staff.mfaLastStep,
        })
        .from(staff)
        .where(eq(staff.id, state.staffId))
        .limit(1),
    );
    if (!row || !row.enabledAt || !row.secretCipher) throw this.expired();
    this.assertPasswordUnchanged(state, row.passwordHash);

    let method: MfaIdentity['method'] | null = null;
    if (looksLikeRecoveryCode(code)) {
      if (await this.consumeRecoveryCode(state.staffId, code)) {
        method = 'recovery';
        const remaining = await this.remainingRecoveryCodes(state.staffId);
        await this.trail.record(AUTH_AUDIT_ACTIONS.mfaRecoveryUsed, state.staffId, meta, {
          remaining,
        });
      }
    } else {
      const secret = await this.cipher.decryptHealth(row.secretCipher);
      const step = verifyTotp(secret, code, Date.now(), row.lastStep ?? null);
      if (step !== null && (await this.claimStep(state.staffId, step))) method = 'totp';
    }

    if (!method) {
      await this.registerFailure(token, state.staffId, meta);
      throw new UnauthorizedException('Código inválido ou expirado.');
    }
    await this.finish(token, state.staffId);
    return {
      userId: state.staffId,
      role: row.role,
      passwordHash: row.passwordHash,
      method,
    };
  }

  async verifyStepUpCode(staffId: string, code: string, meta: AccessMeta = {}): Promise<boolean> {
    await this.assertNotLocked(staffId);
    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .select({ secretCipher: staff.mfaSecretCipher, lastStep: staff.mfaLastStep })
        .from(staff)
        .where(eq(staff.id, staffId))
        .limit(1),
    );
    if (!row?.secretCipher) return false;
    const secret = await this.cipher.decryptHealth(row.secretCipher);
    const step = verifyTotp(secret, code.replace(/\s/g, ''), Date.now(), row.lastStep ?? null);
    if (step !== null && (await this.claimStep(staffId, step))) return true;
    const failKey = this.keys.global('mfa-fail', staffId);
    const failures = await this.redis.incr(failKey);
    if (failures === 1) await this.redis.expire(failKey, LOCK_WINDOW_SECONDS);
    await this.trail.recordFailedMfa(staffId, meta);
    return false;
  }

  async enable(
    token: string,
    code: string,
    meta: AccessMeta = {},
  ): Promise<MfaIdentity & { recoveryCodes: string[] }> {
    const state = await this.loadChallenge(token, 'SETUP');
    if (!state.pendingSecret) throw this.expired();
    await this.assertNotLocked(state.staffId);

    const step = verifyTotp(state.pendingSecret, code, Date.now(), null);
    if (step === null) {
      await this.registerFailure(token, state.staffId, meta);
      throw new UnauthorizedException('Código inválido ou expirado.');
    }

    const secretCipher = await this.cipher.encryptHealth(state.pendingSecret);
    const recoveryCodes = Array.from({ length: RECOVERY_CODE_COUNT }, generateRecoveryCode);
    const hashes = recoveryCodes.map(hashRecoveryCode);

    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .update(staff)
        .set({
          mfaSecretCipher: secretCipher,
          mfaEnabledAt: new Date(),
          mfaLastStep: step,
          mfaRecoveryHashes: hashes,
        })
        .where(and(eq(staff.id, state.staffId), isNull(staff.mfaEnabledAt)))
        .returning({ role: staff.role, passwordHash: staff.passwordHash }),
    );
    if (!row) throw this.expired();
    this.assertPasswordUnchanged(state, row.passwordHash);

    await this.finish(token, state.staffId);
    await this.trail.record(AUTH_AUDIT_ACTIONS.mfaEnrolled, state.staffId, meta, {
      recoveryCodes: RECOVERY_CODE_COUNT,
    });
    return {
      userId: state.staffId,
      role: row.role,
      passwordHash: row.passwordHash,
      method: 'enrollment',
      recoveryCodes,
    };
  }

  async reset(staffId: string, meta: AccessMeta = {}): Promise<boolean> {
    const rows = await this.db.runAsSystem((tx) =>
      tx
        .update(staff)
        .set({
          mfaSecretCipher: null,
          mfaEnabledAt: null,
          mfaLastStep: null,
          mfaRecoveryHashes: null,
        })
        .where(eq(staff.id, staffId))
        .returning({ id: staff.id }),
    );
    if (rows.length === 0) return false;
    await this.trail.record(AUTH_AUDIT_ACTIONS.mfaReset, staffId, meta);
    return true;
  }

  private challengeKey(token: string): string {
    return this.keys.global('mfa-challenge', sha256(token));
  }

  private async loadChallenge(token: string, mode: MfaMode): Promise<ChallengeState> {
    if (!/^[0-9a-f]{64}$/.test(token)) throw this.expired();
    const raw = await this.redis.get(this.challengeKey(token));
    if (!raw) throw this.expired();
    const state = JSON.parse(raw) as ChallengeState;
    if (state.mode !== mode) throw this.expired();
    return state;
  }

  private async saveChallenge(token: string, state: ChallengeState): Promise<void> {
    await this.redis.set(this.challengeKey(token), JSON.stringify(state), 'KEEPTTL');
  }

  private async finish(token: string, staffId: string): Promise<void> {
    await this.redis.del(
      this.challengeKey(token),
      this.keys.global('mfa-challenge', sha256(token), 'wrong'),
      this.keys.global('mfa-fail', staffId),
    );
  }

  private assertPasswordUnchanged(state: ChallengeState, currentHash: string): void {
    if (state.passwordFingerprint !== sha256(currentHash)) throw this.expired();
  }

  private expired(): UnauthorizedException {
    return new UnauthorizedException('Desafio expirado. Entre novamente com e-mail e senha.');
  }

  private async assertNotLocked(staffId: string): Promise<void> {
    const failures = Number((await this.redis.get(this.keys.global('mfa-fail', staffId))) ?? 0);
    if (failures >= LOCK_THRESHOLD) {
      throw new HttpException(
        'Muitas tentativas de código. Aguarde 15 minutos e tente de novo.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async registerFailure(token: string, staffId: string, meta: AccessMeta): Promise<void> {
    const wrongKey = this.keys.global('mfa-challenge', sha256(token), 'wrong');
    const wrong = await this.redis.incr(wrongKey);
    if (wrong === 1) await this.redis.expire(wrongKey, MFA_CHALLENGE_TTL_SECONDS);
    if (wrong >= CHALLENGE_MAX_WRONG_CODES) await this.redis.del(this.challengeKey(token));

    const failKey = this.keys.global('mfa-fail', staffId);
    const failures = await this.redis.incr(failKey);
    if (failures === 1) await this.redis.expire(failKey, LOCK_WINDOW_SECONDS);
    await this.trail.recordFailedMfa(staffId, meta);
  }

  private async claimStep(staffId: string, step: number): Promise<boolean> {
    const rows = await this.db.runAsSystem((tx) =>
      tx
        .update(staff)
        .set({ mfaLastStep: step })
        .where(
          and(eq(staff.id, staffId), or(isNull(staff.mfaLastStep), lt(staff.mfaLastStep, step))),
        )
        .returning({ id: staff.id }),
    );
    return rows.length === 1;
  }

  private async consumeRecoveryCode(staffId: string, code: string): Promise<boolean> {
    const hash = hashRecoveryCode(code);
    const rows = await this.db.runAsSystem((tx) =>
      tx
        .update(staff)
        .set({ mfaRecoveryHashes: sql`array_remove(${staff.mfaRecoveryHashes}, ${hash})` })
        .where(and(eq(staff.id, staffId), sql`${hash} = ANY(${staff.mfaRecoveryHashes})`))
        .returning({ id: staff.id }),
    );
    return rows.length === 1;
  }

  private async remainingRecoveryCodes(staffId: string): Promise<number> {
    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .select({ hashes: staff.mfaRecoveryHashes })
        .from(staff)
        .where(eq(staff.id, staffId))
        .limit(1),
    );
    return row?.hashes?.length ?? 0;
  }
}
