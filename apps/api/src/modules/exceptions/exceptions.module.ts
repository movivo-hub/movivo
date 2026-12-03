import { Module } from '@nestjs/common';

import { AnamnesisModule } from '../anamnesis/anamnesis.module';
import { AuthModule } from '../auth/auth.module';
import { CoachingModule } from '../coaching/coaching.module';
import { ConversationModule } from '../conversation/conversation.module';
import { DomainEventsModule } from '../domain-events/domain-events.module';
import { JobsModule } from '../jobs/jobs.module';
import { PlanningModule } from '../planning/planning.module';
import { StudentStateModule } from '../student-state/student-state.module';
import { TrainingModule } from '../training/training.module';
import { AuditService } from '../admin/audit.service';
import { ExceptionAlertHandler } from './exception-alert.handler';
import { ExceptionsController, ProtocolAmendmentController } from './exceptions.controller';
import { ExceptionsSandboxController } from './exceptions-sandbox.controller';
import { ExceptionsService } from './exceptions.service';
import { ProposalRunner } from './proposal-runner.service';
import { ProtocolAutoReleaseWorker } from './protocol-auto-release.worker';
import { ReviewHoldService } from './review-hold.service';

@Module({
  imports: [
    AnamnesisModule,
    AuthModule,
    CoachingModule,
    ConversationModule,
    DomainEventsModule,
    JobsModule,
    PlanningModule,
    StudentStateModule,
    TrainingModule,
  ],
  controllers: [ExceptionsController, ProtocolAmendmentController, ExceptionsSandboxController],
  providers: [
    ExceptionsService,
    ProposalRunner,
    AuditService,
    ExceptionAlertHandler,
    ReviewHoldService,
    ProtocolAutoReleaseWorker,
  ],
  exports: [ExceptionsService],
})
export class ExceptionsModule {}
