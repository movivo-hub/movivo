import { Injectable } from '@nestjs/common';

import type { DomainEventPayload, DomainEventType } from '@movivo/shared';

export interface DomainEvent {
  id: string;
  userId: string | null;
  type: DomainEventType;
  payload: DomainEventPayload;
  occurredAt: Date;
}

export interface DomainEventHandler {
  readonly name: string;
  readonly eventTypes: readonly DomainEventType[];
  handle(event: DomainEvent): Promise<void>;
}

@Injectable()
export class DomainEventHandlers {
  private readonly byName = new Map<string, DomainEventHandler>();

  register(handler: DomainEventHandler): void {
    if (this.byName.has(handler.name)) {
      throw new Error(`consumidor de evento duplicado: ${handler.name}`);
    }
    this.byName.set(handler.name, handler);
  }

  for(type: DomainEventType): DomainEventHandler[] {
    return [...this.byName.values()].filter((handler) => handler.eventTypes.includes(type));
  }
}
