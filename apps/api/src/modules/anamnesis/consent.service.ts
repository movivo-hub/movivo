import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  CONSENT_TEXTS,
  isRevocableConsent,
  type ConsentTypeWithText,
  type RecordConsentInput,
} from '@movivo/shared';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';

import { TenantDatabase, type TenantTransaction } from '../../core/database';
import {
  anamnesisSessionPhotos,
  cycleReassessmentPhotos,
  anamnesisSessions,
  bodyPhotos,
  consents,
} from '../../core/database/schema';

export interface ConsentOrigin {
  readonly ip: string | null;
  readonly userAgent: string | null;
}

@Injectable()
export class ConsentService {
  constructor(private readonly db: TenantDatabase) {}

  async recordForSessionToken(
    token: string,
    inputs: readonly RecordConsentInput[],
    origin: ConsentOrigin,
  ): Promise<void> {
    this.assertVersionsAreCurrent(inputs);
    const sessionId = await this.db.runAsSystem((tx) => this.resolveActiveSessionId(tx, token));

    await this.db.runAsTokenScoped(sessionId, async (tx) => {
      for (const input of inputs) {
        await this.upsert(tx, { anamnesisSessionId: sessionId, userId: null }, input, origin);
      }
    });
    if (inputs.some((input) => input.type === 'BODY_PHOTOS' && !input.accepted)) {
      await this.db.runAsSystem((tx) =>
        tx
          .delete(anamnesisSessionPhotos)
          .where(eq(anamnesisSessionPhotos.anamnesisSessionId, sessionId)),
      );
    }
  }

  private async resolveActiveSessionId(tx: TenantTransaction, token: string): Promise<string> {
    const [session] = await tx
      .select({ id: anamnesisSessions.id })
      .from(anamnesisSessions)
      .where(
        and(
          eq(anamnesisSessions.token, token),
          eq(anamnesisSessions.status, 'IN_PROGRESS'),
          gt(anamnesisSessions.expiresAt, new Date()),
        ),
      )
      .limit(1);

    if (!session) {
      throw new NotFoundException('Sessão de anamnese não encontrada ou expirada.');
    }
    return session.id;
  }

  async linkSessionToUser(sessionId: string, userId: string): Promise<void> {
    await this.db.runAsSystem(async (tx) => {
      await tx.execute(
        sql`SELECT public.link_session_consents_to_user(${sessionId}::uuid, ${userId}::uuid)`,
      );
    });
  }

  async hasValidHealthConsent(sessionId: string): Promise<boolean> {
    return this.hasValidSessionConsent(sessionId, 'HEALTH_DATA');
  }

  async hasValidSessionConsent(sessionId: string, type: ConsentTypeWithText): Promise<boolean> {
    const rows = await this.db.runAsTokenScoped(sessionId, (tx) =>
      tx
        .select({ id: consents.id })
        .from(consents)
        .where(
          and(
            eq(consents.anamnesisSessionId, sessionId),
            eq(consents.consentType, type),
            eq(consents.version, CONSENT_TEXTS[type].version),
            eq(consents.accepted, true),
            isNull(consents.revokedAt),
          ),
        )
        .limit(1),
    );

    return rows.length > 0;
  }

  async acceptedTypesForUser(userId: string): Promise<ConsentTypeWithText[]> {
    const rows = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select({ type: consents.consentType, version: consents.version })
        .from(consents)
        .where(
          and(eq(consents.userId, userId), eq(consents.accepted, true), isNull(consents.revokedAt)),
        ),
    );
    return rows
      .filter((row) => {
        const text = CONSENT_TEXTS[row.type as ConsentTypeWithText] as
          { version: string } | undefined;
        return text?.version === row.version;
      })
      .map((row) => row.type as ConsentTypeWithText);
  }

  async acceptedTypesForSession(sessionId: string): Promise<ConsentTypeWithText[]> {
    const rows = await this.db.runAsTokenScoped(sessionId, (tx) =>
      tx
        .select({ type: consents.consentType, version: consents.version })
        .from(consents)
        .where(
          and(
            eq(consents.anamnesisSessionId, sessionId),
            eq(consents.accepted, true),
            isNull(consents.revokedAt),
          ),
        ),
    );

    return rows
      .filter((row) => {
        const text = CONSENT_TEXTS[row.type as ConsentTypeWithText] as
          { version: string } | undefined;
        return text?.version === row.version;
      })
      .map((row) => row.type as ConsentTypeWithText);
  }

  async hasActive(userId: string, type: ConsentTypeWithText): Promise<boolean> {
    const rows = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select({ id: consents.id })
        .from(consents)
        .where(
          and(
            eq(consents.userId, userId),
            eq(consents.consentType, type),
            eq(consents.accepted, true),
            isNull(consents.revokedAt),
          ),
        )
        .limit(1),
    );
    return rows.length > 0;
  }

  async grantForUser(
    userId: string,
    type: 'BODY_PHOTOS',
    version: string,
    origin: ConsentOrigin,
  ): Promise<void> {
    if (version !== CONSENT_TEXTS[type].version) {
      throw new BadRequestException(
        `Versão de consentimento desatualizada para ${type}: recarregue a página.`,
      );
    }
    await this.db.runAsUser(userId, 'USER', (tx) =>
      tx.execute(sql`
        SELECT public.record_user_consent(
          ${userId}::uuid,
          ${type}::consent_type,
          ${version}::varchar,
          ${origin.userAgent}::text,
          ${origin.ip}::inet
        )
      `),
    );
  }

  async revoke(userId: string, type: ConsentTypeWithText): Promise<void> {
    if (!isRevocableConsent(type)) {
      throw new BadRequestException(
        `${type} não é revogável: é registro de ciência/contrato, não autorização.`,
      );
    }
    await this.db.runAsUser(userId, 'USER', async (tx) => {
      if (type === 'HEALTH_DATA') {
        await tx.execute(sql`SELECT public.revoke_health_data_consent(${userId}::uuid)`);
        return;
      }
      await tx.execute(
        sql`SELECT public.revoke_non_health_consent(${userId}::uuid, ${type}::consent_type)`,
      );
    });
    if (type === 'BODY_PHOTOS') await this.erasePhotos(userId);
  }

  private async erasePhotos(userId: string): Promise<void> {
    await this.db.runAsSystem(async (tx) => {
      await tx
        .update(bodyPhotos)
        .set({ deletedAt: new Date() })
        .where(and(eq(bodyPhotos.userId, userId), isNull(bodyPhotos.deletedAt)));
      await tx.delete(anamnesisSessionPhotos).where(eq(anamnesisSessionPhotos.userId, userId));
      await tx.delete(cycleReassessmentPhotos).where(eq(cycleReassessmentPhotos.userId, userId));
    });
  }

  private assertVersionsAreCurrent(inputs: readonly RecordConsentInput[]): void {
    for (const input of inputs) {
      const current = CONSENT_TEXTS[input.type].version;
      if (input.version !== current) {
        throw new BadRequestException(
          `Versão de consentimento desatualizada para ${input.type}: recarregue a página.`,
        );
      }
    }
  }

  private async upsert(
    tx: TenantTransaction,
    subject: { anamnesisSessionId: string | null; userId: string | null },
    input: RecordConsentInput,
    origin: ConsentOrigin,
  ): Promise<void> {
    if (!subject.anamnesisSessionId || subject.userId) {
      throw new Error('Registro inicial de consentimento exige sessao anonima.');
    }
    await tx.execute(sql`
      SELECT public.record_session_consent(
        ${subject.anamnesisSessionId}::uuid,
        ${input.type}::consent_type,
        ${input.version}::varchar,
        ${input.accepted}::boolean,
        ${origin.ip}::inet,
        ${origin.userAgent}::text
      )
    `);
  }
}
