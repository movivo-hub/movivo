import { createHash, randomBytes } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  inviteAcceptSchema,
  STAFF_ROLE_LABELS,
  staffInviteInputSchema,
  staffRoleInputSchema,
  type StaffListResponse,
  type StaffRole,
} from '@movivo/shared';
import { and, count, eq, gt, isNull, max, sql } from 'drizzle-orm';
import { Redis } from 'ioredis';
import type { z } from 'zod';

import { AppConfigService } from '../../../core/config';
import { auditLogs, authSessions, staff } from '../../../core/database/schema';
import { TenantDatabase } from '../../../core/database/tenant-database.service';
import { REDIS_CLIENT } from '../../../core/redis/redis.constants';
import { REDIS_KEY_BUILDER, RedisKeyBuilder } from '../../../core/redis/redis-key.util';
import { strictSafeParse } from '../../../core/validation/strict-input';
import type { AuthenticatedUser } from '../../auth/jwt.strategy';
import { MfaService } from '../../auth/mfa.service';
import { PasswordService } from '../../auth/password.service';
import { AuditService } from '../audit.service';
import { ResendEmailClient } from '../influencers/resend-email.client';

const TIMEZONE = 'America/Sao_Paulo' as const;
export const INVITE_TTL_SECONDS = 72 * 3600;
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

@Injectable()
export class StaffAdminService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly config: AppConfigService,
    private readonly passwords: PasswordService,
    private readonly mfa: MfaService,
    private readonly audit: AuditService,
    private readonly email: ResendEmailClient,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
  ) {}

  async list(actor: AuthenticatedUser): Promise<StaffListResponse> {
    const rows = await this.db.runAsSystem(async (tx) => {
      const members = await tx
        .select({
          id: staff.id,
          name: staff.name,
          email: staff.email,
          role: staff.role,
          status: staff.status,
          mfaEnabledAt: staff.mfaEnabledAt,
          createdAt: staff.createdAt,
        })
        .from(staff)
        .orderBy(staff.name);
      const sessions = await tx
        .select({
          userId: authSessions.userId,
          active: count(),
          lastSeen: max(authSessions.createdAt),
        })
        .from(authSessions)
        .where(and(isNull(authSessions.revokedAt), gt(authSessions.expiresAt, new Date())))
        .groupBy(authSessions.userId);
      return { members, sessions };
    });
    const sessionByUser = new Map(rows.sessions.map((row) => [row.userId, row]));
    return this.envelope({
      members: rows.members.map((member) => {
        const session = sessionByUser.get(member.id);
        return {
          id: member.id,
          name: member.name,
          email: member.email,
          role: member.role as StaffRole,
          status: member.status,
          mfaEnabled: member.mfaEnabledAt !== null,
          activeSessions: Number(session?.active ?? 0),
          lastSeenAt: session?.lastSeen ? new Date(session.lastSeen).toISOString() : null,
          createdAt: member.createdAt.toISOString(),
          isSelf: member.id === actor.userId,
        };
      }),
      emailConfigured: this.email.configured,
    });
  }

  async invite(actor: AuthenticatedUser, body: unknown) {
    const input = this.parse(staffInviteInputSchema, body);
    const email = input.email.trim().toLowerCase();
    const placeholder = await this.passwords.hash(randomBytes(48).toString('base64url'));
    const id = await this.db.runAsSystem(async (tx) => {
      const [clash] = await tx
        .select({ id: staff.id })
        .from(staff)
        .where(sql`lower(${staff.email}) = ${email} or ${staff.phoneNumber} = ${input.phone}`)
        .limit(1);
      if (clash)
        throw new ConflictException('Já existe alguém da equipe com este e-mail ou telefone.');
      const [created] = await tx
        .insert(staff)
        .values({
          name: input.name,
          email,
          phoneNumber: input.phone,
          passwordHash: placeholder,
          role: input.role,
          status: 'INVITED',
        })
        .returning({ id: staff.id });
      if (!created) throw new BadRequestException('Não foi possível criar o convite.');
      await this.log(tx, actor, 'staff.invite', created.id, { role: input.role });
      return created.id;
    });
    return this.sendInvite(id, input.name, email, input.role);
  }

  async resendInvite(actor: AuthenticatedUser, id: string) {
    const member = await this.member(id);
    if (member.status !== 'INVITED') throw new BadRequestException('Esta pessoa já criou a senha.');
    await this.db.runAsSystem((tx) => this.log(tx, actor, 'staff.invite.resend', id, {}));
    return this.sendInvite(id, member.name ?? '', member.email, member.role as StaffRole);
  }

  private async sendInvite(id: string, name: string, email: string, role: StaffRole) {
    const previous = await this.redis.get(this.keys.global('staff-invite-of', id));
    if (previous) await this.redis.del(this.keys.global('staff-invite', previous));
    const token = randomBytes(32).toString('base64url');
    const hash = sha256(token);
    await this.redis.set(this.keys.global('staff-invite', hash), id, 'EX', INVITE_TTL_SECONDS);
    await this.redis.set(this.keys.global('staff-invite-of', id), hash, 'EX', INVITE_TTL_SECONDS);
    const link = `${this.config.siteUrl.replace(/\/+$/, '')}/convite/${token}`;
    let sent = false;
    if (this.email.configured) {
      const result = await this.email.send({
        to: email,
        subject: 'Convite para a plataforma interna da MOVIVO',
        text: [
          `Olá, ${name.split(' ')[0] || 'tudo bem'}!`,
          '',
          `Você foi convidado(a) para a plataforma interna da MOVIVO como ${STAFF_ROLE_LABELS[role]}.`,
          'Crie sua senha pelo link abaixo (vale por 72 horas). No primeiro acesso você vai cadastrar o código do aplicativo autenticador.',
          '',
          link,
        ].join('\n'),
      });
      sent = result.ok;
    }
    return this.envelope({
      message: sent
        ? `Convite enviado para ${email}. O link vale por 72 horas.`
        : 'Convite criado. Envie o link abaixo para a pessoa (vale por 72 horas); ele não será mostrado de novo.',
      inviteLink: sent ? null : link,
    });
  }

  async changeRole(actor: AuthenticatedUser, id: string, body: unknown) {
    const { role } = this.parse(staffRoleInputSchema, body);
    this.notSelf(actor, id);
    await this.db.runAsSystem(async (tx) => {
      const member = await this.member(id);
      if (member.role === 'ADMIN' && role !== 'ADMIN') await this.assertAnotherAdmin(id);
      await tx.update(staff).set({ role }).where(eq(staff.id, id));
      await this.revoke(tx, id);
      await this.log(tx, actor, 'staff.role', id, { from: member.role, to: role });
    });
    return this.envelope({
      message: `Papel alterado para ${STAFF_ROLE_LABELS[role]}. A pessoa precisa entrar de novo.`,
    });
  }

  async setActive(actor: AuthenticatedUser, id: string, active: boolean) {
    this.notSelf(actor, id);
    let pendingInvite = false;
    await this.db.runAsSystem(async (tx) => {
      const member = await this.member(id);
      if (member.status === 'INVITED' && active) {
        throw new BadRequestException('O convite ainda não foi aceito. Reenvie o convite.');
      }
      if (!active && member.role === 'ADMIN') await this.assertAnotherAdmin(id);
      if (active && !member.mfaEnabledAt) {
        const [accepted] = await tx
          .select({ id: auditLogs.id })
          .from(auditLogs)
          .where(and(eq(auditLogs.entityId, id), eq(auditLogs.action, 'staff.invite.accept')))
          .limit(1);
        pendingInvite = !accepted;
      }
      await tx
        .update(staff)
        .set({ status: active ? (pendingInvite ? 'INVITED' : 'ACTIVE') : 'INACTIVE' })
        .where(eq(staff.id, id));
      if (!active) await this.revoke(tx, id);
      await this.log(
        tx,
        actor,
        active ? 'staff.activate' : 'staff.deactivate',
        id,
        pendingInvite ? { status: 'INVITED' } : {},
      );
    });
    if (!active) {
      const hash = await this.redis.get(this.keys.global('staff-invite-of', id));
      if (hash) await this.redis.del(this.keys.global('staff-invite', hash));
    }
    return this.envelope({
      message: !active
        ? 'Conta desativada e sessões encerradas.'
        : pendingInvite
          ? 'Conta reativada. A pessoa ainda não criou a senha: use Reenviar convite.'
          : 'Conta reativada.',
    });
  }

  async resetMfa(actor: AuthenticatedUser, id: string) {
    await this.member(id);
    await this.mfa.reset(id);
    await this.db.runAsSystem(async (tx) => {
      await this.revoke(tx, id);
      await this.log(tx, actor, 'staff.mfa.reset', id, {});
    });
    return this.envelope({
      message: 'MFA resetado. No próximo login a pessoa cadastra o autenticador de novo.',
    });
  }

  async revokeSessions(actor: AuthenticatedUser, id: string) {
    await this.member(id);
    await this.db.runAsSystem(async (tx) => {
      await this.revoke(tx, id);
      await this.log(tx, actor, 'staff.sessions.revoke', id, {});
    });
    return this.envelope({ message: 'Sessões encerradas. A pessoa precisa entrar de novo.' });
  }

  async inviteInfo(token: string) {
    const id = await this.inviteOwner(token);
    const member = await this.member(id);
    return {
      name: member.name,
      email: member.email,
      role: STAFF_ROLE_LABELS[member.role as StaffRole],
    };
  }

  async acceptInvite(body: unknown) {
    const input = this.parse(inviteAcceptSchema, body);
    const id = await this.inviteOwner(input.token);
    const passwordHash = await this.passwords.hash(input.password);
    await this.db.runAsSystem(async (tx) => {
      const updated = await tx
        .update(staff)
        .set({ passwordHash, status: 'ACTIVE' })
        .where(and(eq(staff.id, id), eq(staff.status, 'INVITED')))
        .returning({ id: staff.id });
      if (!updated.length) throw new BadRequestException('Este convite já foi usado.');
      await this.audit.append(tx, {
        actorId: id,
        userId: id,
        action: 'staff.invite.accept',
        entityType: 'staff',
        entityId: id,
        changes: {},
      });
    });
    await this.redis.del(this.keys.global('staff-invite', sha256(input.token)));
    await this.redis.del(this.keys.global('staff-invite-of', id));
    return { message: 'Senha criada. Entre com seu e-mail e senha para cadastrar o autenticador.' };
  }

  private async inviteOwner(token: string): Promise<string> {
    if (!/^[\w-]{20,100}$/.test(token))
      throw new NotFoundException('Convite inválido ou expirado.');
    const id = await this.redis.get(this.keys.global('staff-invite', sha256(token)));
    if (!id) throw new NotFoundException('Convite inválido ou expirado.');
    return id;
  }

  private async member(id: string) {
    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .select({
          id: staff.id,
          name: staff.name,
          email: staff.email,
          role: staff.role,
          status: staff.status,
          mfaEnabledAt: staff.mfaEnabledAt,
        })
        .from(staff)
        .where(eq(staff.id, id))
        .limit(1),
    );
    if (!row) throw new NotFoundException('Pessoa não encontrada.');
    return row;
  }

  private notSelf(actor: AuthenticatedUser, id: string) {
    if (actor.userId === id) {
      throw new BadRequestException(
        'Você não pode mudar o seu próprio papel ou desativar a própria conta.',
      );
    }
  }

  private async assertAnotherAdmin(id: string) {
    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .select({ total: count() })
        .from(staff)
        .where(and(eq(staff.role, 'ADMIN'), eq(staff.status, 'ACTIVE'), sql`${staff.id} <> ${id}`)),
    );
    if (!row || Number(row.total) === 0) {
      throw new BadRequestException('É preciso ter pelo menos um ADMIN ativo.');
    }
  }

  private revoke(tx: Parameters<Parameters<TenantDatabase['runAsSystem']>[0]>[0], id: string) {
    return tx
      .update(authSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(authSessions.userId, id), isNull(authSessions.revokedAt)));
  }

  private log(
    tx: Parameters<Parameters<TenantDatabase['runAsSystem']>[0]>[0],
    actor: AuthenticatedUser,
    action: string,
    entityId: string,
    changes: Record<string, unknown>,
  ) {
    return this.audit.append(tx, {
      actorId: actor.userId,
      userId: actor.userId,
      action,
      entityType: 'staff',
      entityId,
      changes,
    });
  }

  private parse<T>(schema: z.ZodType<T>, body: unknown): T {
    const parsed = strictSafeParse(schema, body);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message;
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: message && /[a-zà-ú] /i.test(message) ? message : 'Confira os campos.',
      });
    }
    return parsed.data;
  }

  private envelope<T>(data: T) {
    return {
      data,
      meta: { generatedAt: new Date().toISOString(), timezone: TIMEZONE, dataQuality: [] },
    };
  }
}
