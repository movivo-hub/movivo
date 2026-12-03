import { Module } from '@nestjs/common';

import { DomainEventsModule } from '../domain-events/domain-events.module';
import { PublishedMethodologyModule } from '../methodology/published-methodology.module';
import { DecisionExecutor } from './decision/decision-executor.service';
import { DecisionPipeline } from './decision/decision-pipeline.service';
import { PublishedPolicies } from './policy/published-policies';
import { SafetyService } from './safety/safety.service';

@Module({
  imports: [DomainEventsModule, PublishedMethodologyModule],
  providers: [PublishedPolicies, SafetyService, DecisionPipeline, DecisionExecutor],
  exports: [PublishedPolicies, SafetyService, DecisionPipeline, DecisionExecutor],
})
export class CoachingModule {}
