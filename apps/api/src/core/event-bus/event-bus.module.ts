import { Global, Module } from '@nestjs/common';

import { ConversationEventsService } from './conversation-events.service';
import { DomainEventBus } from './event-bus.service';

@Global()
@Module({
  providers: [DomainEventBus, ConversationEventsService],
  exports: [DomainEventBus, ConversationEventsService],
})
export class EventBusModule {}
