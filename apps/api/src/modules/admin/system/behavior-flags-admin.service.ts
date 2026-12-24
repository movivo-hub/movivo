import { Injectable } from '@nestjs/common';
import {
  behaviorFlagsUpdateSchema,
  ControlCenterCapability as Capability,
  type BehaviorFlagsResponse,
} from '@movivo/shared';

import { changesOf } from '../../../core/behavior-flags/behavior-flags';
import { BehaviorFlagsReader } from '../../../core/behavior-flags/behavior-flags.reader';
import { behaviorFlags } from '../../../core/database/schema';
import { TenantDatabase } from '../../../core/database/tenant-database.service';
import { parseBody } from '../../../core/validation/strict-input';
import { capabilitiesForRole } from '../../auth/capabilities';
import type { AuthenticatedUser } from '../../auth/jwt.strategy';
import { AuditService } from '../audit.service';

const TIMEZONE = 'America/Sao_Paulo' as const;
const DATA_QUALITY_NOTE =
  'Mudanças valem para todos os alunos em até 30 segundos, sem novo deploy.';

@Injectable()
export class BehaviorFlagsAdminService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly reader: BehaviorFlagsReader,
    private readonly audit: AuditService,
  ) {}

  async list(actor: AuthenticatedUser): Promise<BehaviorFlagsResponse> {
    return {
      data: {
        flags: await this.reader.current(),
        canWrite: capabilitiesForRole(actor.role).includes(Capability.BEHAVIOR_FLAGS_WRITE),
      },
      meta: {
        generatedAt: new Date().toISOString(),
        timezone: TIMEZONE,
        dataQuality: [DATA_QUALITY_NOTE],
      },
    };
  }

  async update(actor: AuthenticatedUser, body: unknown): Promise<BehaviorFlagsResponse> {
    const changes = changesOf(parseBody(behaviorFlagsUpdateSchema, body));
    const before = await this.reader.current();
    const now = new Date();
    await this.db.runAsSystem(async (tx) => {
      for (const { key, value } of changes) {
        await tx
          .insert(behaviorFlags)
          .values({ key, value, updatedBy: actor.userId, updatedAt: now })
          .onConflictDoUpdate({
            target: behaviorFlags.key,
            set: { value, updatedBy: actor.userId, updatedAt: now },
          });
      }
      await this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action: 'system.behavior_flags.update',
        entityType: 'behavior_flags',
        entityId: actor.userId,
        changes: Object.fromEntries(
          changes.map(({ key, value }) => [key, `${before[key]} > ${value}`]),
        ),
      });
    });
    this.reader.invalidate();
    return this.list(actor);
  }
}
