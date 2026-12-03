import { GoneException, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';

import { AppConfigService } from '../../core/config';
import { users, trainingAccessTokens } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';

export const MAGIC_TTL_MS = 48 * 60 * 60 * 1000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function opaqueToken(): string {
  return randomBytes(32).toString('base64url');
}

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class TrainingAccessService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly config: AppConfigService,
  ) {}

  async createMagicLink(
    userId: string,
    options: { date?: string; path?: string; next?: string } = {},
  ): Promise<string> {
    const token = opaqueToken();
    await this.db.runAsSystem((tx) =>
      tx.insert(trainingAccessTokens).values({
        userId,
        kind: 'MAGIC',
        tokenHash: tokenHash(token),
        expiresAt: new Date(Date.now() + MAGIC_TTL_MS),
      }),
    );
    const date = options.date ? `&date=${options.date}` : '';
    const next = options.next ? `&next=${encodeURIComponent(options.next)}` : '';
    return `${this.config.whatsapp.publicSiteUrl}${options.path ?? '/hoje/acessar'}#token=${token}${date}${next}`;
  }

  async revokePendingMagicLinks(userId: string): Promise<number> {
    const revoked = await this.db.runAsSystem((tx) =>
      tx
        .update(trainingAccessTokens)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(trainingAccessTokens.userId, userId),
            eq(trainingAccessTokens.kind, 'MAGIC'),
            isNull(trainingAccessTokens.consumedAt),
            isNull(trainingAccessTokens.revokedAt),
          ),
        )
        .returning({ id: trainingAccessTokens.id }),
    );
    return revoked.length;
  }

  async exchange(rawToken: string): Promise<string> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(rawToken)) throw new UnauthorizedException();
    const hash = tokenHash(rawToken);
    const sessionToken = opaqueToken();
    const consumed = await this.db.runAsSystem(async (tx) => {
      const [magic] = await tx
        .update(trainingAccessTokens)
        .set({ consumedAt: new Date() })
        .where(
          and(
            eq(trainingAccessTokens.tokenHash, hash),
            eq(trainingAccessTokens.kind, 'MAGIC'),
            gt(trainingAccessTokens.expiresAt, new Date()),
            isNull(trainingAccessTokens.consumedAt),
            isNull(trainingAccessTokens.revokedAt),
          ),
        )
        .returning({ userId: trainingAccessTokens.userId });
      if (!magic) return false;
      await tx.insert(trainingAccessTokens).values({
        userId: magic.userId,
        kind: 'SESSION',
        tokenHash: tokenHash(sessionToken),
        expiresAt: new Date(Date.now() + SESSION_TTL_MS),
      });
      return true;
    });
    if (!consumed) throw new GoneException('Este link expirou ou ja foi utilizado.');
    return sessionToken;
  }

  async peekFirstName(rawToken: string): Promise<string | null> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(rawToken)) return null;
    const hash = tokenHash(rawToken);
    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .select({ name: users.name })
        .from(trainingAccessTokens)
        .innerJoin(users, eq(users.id, trainingAccessTokens.userId))
        .where(
          and(
            eq(trainingAccessTokens.tokenHash, hash),
            eq(trainingAccessTokens.kind, 'MAGIC'),
            gt(trainingAccessTokens.expiresAt, new Date()),
            isNull(trainingAccessTokens.consumedAt),
            isNull(trainingAccessTokens.revokedAt),
          ),
        )
        .limit(1),
    );
    return row?.name?.trim().split(/\s+/)[0] || null;
  }

  async findMagicOwner(rawToken: string): Promise<{
    userId: string;
    name: string | null;
    timezone: string | null;
  } | null> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(rawToken)) return null;
    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .select({
          userId: trainingAccessTokens.userId,
          name: users.name,
          timezone: users.timezone,
        })
        .from(trainingAccessTokens)
        .innerJoin(users, eq(users.id, trainingAccessTokens.userId))
        .where(
          and(
            eq(trainingAccessTokens.tokenHash, tokenHash(rawToken)),
            eq(trainingAccessTokens.kind, 'MAGIC'),
            isNull(trainingAccessTokens.revokedAt),
          ),
        )
        .limit(1),
    );
    return row ?? null;
  }

  async requireUser(authorization: string | undefined): Promise<string> {
    const token = authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
    if (!token) throw new UnauthorizedException();
    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .select({ id: trainingAccessTokens.id, userId: trainingAccessTokens.userId })
        .from(trainingAccessTokens)
        .where(
          and(
            eq(trainingAccessTokens.tokenHash, tokenHash(token)),
            eq(trainingAccessTokens.kind, 'SESSION'),
            gt(trainingAccessTokens.expiresAt, new Date()),
            isNull(trainingAccessTokens.revokedAt),
          ),
        )
        .limit(1),
    );
    if (!row) throw new UnauthorizedException();
    await this.db.runAsSystem((tx) =>
      tx
        .update(trainingAccessTokens)
        .set({ lastUsedAt: new Date() })
        .where(eq(trainingAccessTokens.id, row.id)),
    );
    return row.userId;
  }
}
