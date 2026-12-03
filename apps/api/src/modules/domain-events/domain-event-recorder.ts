import { Injectable } from '@nestjs/common';

import {
  domainEventPayloadSchema,
  type DomainEventPayload,
  type DomainEventType,
} from '@movivo/shared';

import { domainEvents } from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';

export interface DomainEventInput {
  userId: string | null;
  type: DomainEventType;
  payload: DomainEventPayload;
}

@Injectable()
export class DomainEventRecorder {
  async record(tx: TenantTransaction, event: DomainEventInput): Promise<string> {
    const payload = domainEventPayloadSchema.parse(event.payload);
    const [row] = await tx
      .insert(domainEvents)
      .values({ userId: event.userId, type: event.type, payload })
      .returning({ id: domainEvents.id });
    if (!row) throw new Error('falha ao gravar evento de domínio');
    return row.id;
  }
}
