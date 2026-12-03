import { Module } from '@nestjs/common';

import { JobsModule } from '../jobs/jobs.module';
import { DomainEventDispatcher } from './domain-event-dispatcher';
import { DomainEventHandlers } from './domain-event-handlers';
import { DomainEventRecorder } from './domain-event-recorder';
import { OutboxRelay } from './outbox-relay';

@Module({
  imports: [JobsModule],
  providers: [DomainEventRecorder, DomainEventHandlers, OutboxRelay, DomainEventDispatcher],
  exports: [DomainEventRecorder, DomainEventHandlers, OutboxRelay],
})
export class DomainEventsModule {}
