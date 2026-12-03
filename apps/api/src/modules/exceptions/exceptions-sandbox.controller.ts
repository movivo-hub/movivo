import {
  Body,
  Controller,
  ForbiddenException,
  Headers,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Post,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { and, eq, inArray } from 'drizzle-orm';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

import { AppConfigService } from '../../core/config';
import { exceptionCases, users } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { parseBody } from '../../core/validation/strict-input';
import { EVOLUTION_WEBHOOK_TOKEN_HEADER } from '../whatsapp/inbound/evolution-inbound.edge';
import { ExceptionsService } from './exceptions.service';

const approveSchema = z.object({ actorId: z.uuid(), note: z.string().trim().max(500).optional() });
const resolveFailuresSchema = approveSchema.extend({
  userIds: z.array(z.uuid()).min(1).max(50).optional(),
});

function sameToken(provided: string | undefined, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

@ApiExcludeController()
@Controller('exceptions/sandbox')
export class ExceptionsSandboxController {
  constructor(
    private readonly config: AppConfigService,
    private readonly db: TenantDatabase,
    private readonly exceptions: ExceptionsService,
  ) {}

  @Post('approve-pending')
  @HttpCode(HttpStatus.OK)
  async approvePending(
    @Body() raw: unknown,
    @Headers(EVOLUTION_WEBHOOK_TOKEN_HEADER) token?: string,
  ): Promise<{
    approved: { id: string; kind: string; command: string | null }[];
    failed: { id: string; reason: string }[];
  }> {
    const prefix = this.guard(token);
    const { actorId, note } = parseBody(approveSchema, raw);

    const pending = await this.db.runAsSystem((tx) =>
      tx
        .select({
          id: exceptionCases.id,
          kind: exceptionCases.kind,
          subject: exceptionCases.subject,
          phone: users.phoneNumber,
        })
        .from(exceptionCases)
        .innerJoin(users, eq(users.id, exceptionCases.userId))
        .where(and(inArray(exceptionCases.status, ['OPEN', 'CLAIMED']))),
    );
    const sandboxed = pending.filter(
      (row) => row.subject.proposalId && row.phone.replace(/\D/g, '').startsWith(prefix),
    );
    const actor = { userId: actorId, role: 'ADMIN' as const, jti: 'whatsapp-sandbox' };
    const approved: { id: string; kind: string; command: string | null }[] = [];
    const failed: { id: string; reason: string }[] = [];
    for (const row of sandboxed) {
      try {
        const result = await this.exceptions.approve(
          actor,
          row.id,
          note ?? 'Aprovado no teste com alunos fictícios (sandbox do WhatsApp).',
        );
        approved.push({ id: row.id, kind: row.kind, command: result.command ?? null });
      } catch (error) {
        failed.push({ id: row.id, reason: error instanceof Error ? error.message : String(error) });
      }
    }
    return { approved, failed };
  }

  @Post('resolve-failures')
  @HttpCode(HttpStatus.OK)
  async resolveFailures(
    @Body() raw: unknown,
    @Headers(EVOLUTION_WEBHOOK_TOKEN_HEADER) token?: string,
  ): Promise<{ resolved: string[]; failed: { id: string; reason: string }[] }> {
    const prefix = this.guard(token);
    const { actorId, note, userIds } = parseBody(resolveFailuresSchema, raw);
    const open = await this.db.runAsSystem((tx) =>
      tx
        .select({ id: exceptionCases.id, userId: exceptionCases.userId, phone: users.phoneNumber })
        .from(exceptionCases)
        .innerJoin(users, eq(users.id, exceptionCases.userId))
        .where(
          and(
            eq(exceptionCases.kind, 'DECISION_FAILURE'),
            inArray(exceptionCases.status, ['OPEN', 'CLAIMED']),
          ),
        ),
    );
    const targets = open.filter(
      (row) =>
        row.phone.replace(/\D/g, '').startsWith(prefix) &&
        (!userIds || userIds.includes(row.userId)),
    );
    const actor = { userId: actorId, role: 'ADMIN' as const, jti: 'whatsapp-sandbox' };
    const resolved: string[] = [];
    const failed: { id: string; reason: string }[] = [];
    for (const row of targets) {
      try {
        await this.exceptions.resolve(
          actor,
          row.id,
          note ?? 'Encerrado no teste com alunos fictícios (sandbox do WhatsApp): gerar de novo.',
        );
        resolved.push(row.id);
      } catch (error) {
        failed.push({ id: row.id, reason: error instanceof Error ? error.message : String(error) });
      }
    }
    return { resolved, failed };
  }

  private guard(token: string | undefined): string {
    const prefix = this.config.whatsappSandboxPrefix;
    const secret = this.config.evolution.webhookToken;
    if (!prefix || !secret) throw new NotFoundException();
    if (!sameToken(token, secret)) throw new ForbiddenException();
    return prefix;
  }
}
