import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { and, eq, gte, isNull, lt, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';

import { PHONE_CODE_LENGTH } from '@movivo/shared';

import { TenantDatabase } from '../../core/database';
import { anamnesisSessions } from '../../core/database/schema';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';

export const PHONE_CODE_TTL_MS = 10 * 60 * 1000;
const PHONE_CODE_SEND_ATTEMPTS = 5;
export const PHONE_CODE_RESEND_COOLDOWN_MS = 60 * 1000;
export const PHONE_CODE_MAX_ATTEMPTS = 5;
export const PHONE_CODE_MAX_SENDS_PER_SESSION = 5;
export const PHONE_CODE_MAX_SENDS_PER_NUMBER = 10;
export const PHONE_CODE_NUMBER_WINDOW_MS = 60 * 60 * 1000;

export interface SendCodeResult {
  sent: boolean;
  resendAvailableAt: Date;
  expiresAt: Date;
}

export interface VerifiableSession {
  id: string;
  phoneE164: string | null;
  phoneVerifiedAt: Date | null;
  phoneCodeHash: string | null;
  phoneCodeExpiresAt: Date | null;
  phoneCodeAttempts: number;
  phoneCodeSentAt: Date | null;
  phoneCodeSendCount: number;
}

export function hashPhoneCode(sessionId: string, code: string): string {
  return createHash('sha256').update(`${sessionId}:${code}`).digest('hex');
}

function digestsMatch(a: string, b: string): boolean {
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
}

function generateCode(): string {
  const max = 10 ** PHONE_CODE_LENGTH;
  return String(randomInt(0, max)).padStart(PHONE_CODE_LENGTH, '0');
}

@Injectable()
export class PhoneVerificationService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly queues: QueueManager,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(PhoneVerificationService.name);
  }

  async sendCode(
    session: VerifiableSession,
    phoneNumber: string,
    now: Date = new Date(),
  ): Promise<SendCodeResult> {
    const sameNumber = session.phoneE164 === phoneNumber;

    if (
      sameNumber &&
      session.phoneCodeSentAt &&
      now.getTime() - session.phoneCodeSentAt.getTime() < PHONE_CODE_RESEND_COOLDOWN_MS &&
      session.phoneCodeExpiresAt &&
      session.phoneCodeExpiresAt.getTime() > now.getTime()
    ) {
      return {
        sent: false,
        resendAvailableAt: new Date(
          session.phoneCodeSentAt.getTime() + PHONE_CODE_RESEND_COOLDOWN_MS,
        ),
        expiresAt: session.phoneCodeExpiresAt,
      };
    }

    const sendCount = sameNumber ? session.phoneCodeSendCount : 0;
    if (sendCount >= PHONE_CODE_MAX_SENDS_PER_SESSION) {
      throw new ForbiddenException(
        'Muitas tentativas seguidas. Espere alguns minutos antes de pedir um novo código.',
      );
    }
    await this.assertNumberQuota(phoneNumber, now);

    const code = generateCode();
    const expiresAt = new Date(now.getTime() + PHONE_CODE_TTL_MS);

    if (process.env.NODE_ENV !== 'production') {
      this.logger.info({ code, phoneNumber }, '[DEV] código OTP gerado para teste manual');
    }

    const applied = await this.db.runAsTokenScoped(session.id, async (tx) => {
      const rows = (await tx
        .update(anamnesisSessions)
        .set({
          phoneE164: phoneNumber,
          phoneVerifiedAt: sameNumber ? session.phoneVerifiedAt : null,
          phoneCodeHash: hashPhoneCode(session.id, code),
          phoneCodeExpiresAt: expiresAt,
          phoneCodeAttempts: 0,
          phoneCodeSentAt: now,
          phoneCodeSendCount: sendCount + 1,
        })
        .where(
          and(
            eq(anamnesisSessions.id, session.id),
            eq(anamnesisSessions.phoneCodeSendCount, session.phoneCodeSendCount),
            session.phoneE164 === null
              ? isNull(anamnesisSessions.phoneE164)
              : eq(anamnesisSessions.phoneE164, session.phoneE164),
          ),
        )
        .returning({ id: anamnesisSessions.id })) as Array<{ id: string }>;
      return rows.length > 0;
    });

    if (!applied) {
      return {
        sent: false,
        resendAvailableAt: new Date(now.getTime() + PHONE_CODE_RESEND_COOLDOWN_MS),
        expiresAt,
      };
    }

    await this.queues.enqueue(
      QUEUE.whatsappOutbound,
      'phone-verification',
      { type: 'PHONE_VERIFICATION', phoneNumber, code, userId: null },
      {
        jobId: `phone-verification_${session.id}_${sendCount + 1}`,
        attempts: PHONE_CODE_SEND_ATTEMPTS,
        removeOnComplete: true,
        removeOnFail: true,
      },
    );

    this.logger.info(
      { event: 'otp_sent', anamnesisSessionId: session.id, attempt: sendCount + 1 },
      'otp_sent',
    );

    return {
      sent: true,
      resendAvailableAt: new Date(now.getTime() + PHONE_CODE_RESEND_COOLDOWN_MS),
      expiresAt,
    };
  }

  async verify(session: VerifiableSession, code: string, now: Date = new Date()): Promise<void> {
    if (!session.phoneCodeHash || !session.phoneCodeExpiresAt) {
      throw new BadRequestException('Esse código não confere. Peça um novo código.');
    }
    if (session.phoneCodeExpiresAt.getTime() <= now.getTime()) {
      throw new BadRequestException('Esse código expirou. Pede um novo, leva um segundo.');
    }
    if (session.phoneCodeAttempts >= PHONE_CODE_MAX_ATTEMPTS) {
      throw new ForbiddenException(
        'Muitas tentativas seguidas. Por segurança, espere alguns minutos antes de tentar de novo.',
      );
    }

    if (!(await this.consumeAttempt(session.id))) {
      throw new ForbiddenException(
        'Muitas tentativas seguidas. Por segurança, espere alguns minutos antes de tentar de novo.',
      );
    }

    if (!digestsMatch(hashPhoneCode(session.id, code), session.phoneCodeHash)) {
      this.logger.info(
        { event: 'otp_failed', anamnesisSessionId: session.id, reason: 'MISMATCH' },
        'otp_failed',
      );
      throw new BadRequestException(
        'Esse código não confere. Confira os 6 dígitos e tenta de novo.',
      );
    }

    await this.db.runAsTokenScoped(session.id, async (tx) => {
      await tx
        .update(anamnesisSessions)
        .set({
          phoneVerifiedAt: now,
          phoneCodeHash: null,
          phoneCodeExpiresAt: null,
          phoneCodeAttempts: 0,
        })
        .where(eq(anamnesisSessions.id, session.id));
    });
    this.logger.info({ event: 'otp_verified', anamnesisSessionId: session.id }, 'otp_verified');
  }

  private async consumeAttempt(sessionId: string): Promise<boolean> {
    const exhausted = sql`${anamnesisSessions.phoneCodeAttempts} + 1 >= ${PHONE_CODE_MAX_ATTEMPTS}`;
    return this.db.runAsTokenScoped(sessionId, async (tx) => {
      const rows = (await tx
        .update(anamnesisSessions)
        .set({
          phoneCodeAttempts: sql`${anamnesisSessions.phoneCodeAttempts} + 1`,
          phoneCodeHash: sql`CASE WHEN ${exhausted} THEN NULL ELSE ${anamnesisSessions.phoneCodeHash} END`,
          phoneCodeExpiresAt: sql`CASE WHEN ${exhausted} THEN NULL ELSE ${anamnesisSessions.phoneCodeExpiresAt} END`,
        })
        .where(
          and(
            eq(anamnesisSessions.id, sessionId),
            lt(anamnesisSessions.phoneCodeAttempts, PHONE_CODE_MAX_ATTEMPTS),
          ),
        )
        .returning({ id: anamnesisSessions.id })) as Array<{ id: string }>;
      return rows.length > 0;
    });
  }

  private async assertNumberQuota(phoneNumber: string, now: Date): Promise<void> {
    const since = new Date(now.getTime() - PHONE_CODE_NUMBER_WINDOW_MS);
    const total = await this.db.runAsSystem(async (tx) => {
      const rows = (await tx
        .select({ sends: sql<number>`coalesce(sum(${anamnesisSessions.phoneCodeSendCount}), 0)` })
        .from(anamnesisSessions)
        .where(
          and(
            eq(anamnesisSessions.phoneE164, phoneNumber),
            gte(anamnesisSessions.phoneCodeSentAt, since),
          ),
        )) as Array<{ sends: number | string }>;
      return Number(rows[0]?.sends ?? 0);
    });

    if (total >= PHONE_CODE_MAX_SENDS_PER_NUMBER) {
      throw new ForbiddenException(
        'Muitas tentativas seguidas. Espere alguns minutos antes de pedir um novo código.',
      );
    }
  }
}
