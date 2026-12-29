import { Module } from '@nestjs/common';

import { CatalogModule } from '../catalog/catalog.module';
import { CoachingModule } from '../coaching/coaching.module';
import { DomainEventsModule } from '../domain-events/domain-events.module';
import { ExecutionTasksModule } from '../execution-tasks/execution-tasks.module';
import { JobsModule } from '../jobs/jobs.module';
import { PublishedMethodologyModule } from '../methodology/published-methodology.module';
import { ShortLinkModule } from '../short-link/short-link.module';
import { StudentStateModule } from '../student-state/student-state.module';
import { ExecutionService } from './execution.service';
import { ScheduleService } from './schedule.service';
import { StravaController } from './strava/strava.controller';
import { StravaService } from './strava/strava.service';
import { ShareCardRenderer } from './share-card/share-card-renderer.service';
import { ShareCardService } from './share-card/share-card.service';
import { TrainingAccessService } from './training-access.service';
import { TrainingController } from './training.controller';
import { TrainingDailyScheduler } from './training-daily.scheduler';
import { TrainingLinkService } from './training-link.service';
import { WorkoutLogService } from './workout-log.service';

@Module({
  imports: [
    CatalogModule,
    CoachingModule,
    DomainEventsModule,
    ExecutionTasksModule,
    JobsModule,
    PublishedMethodologyModule,
    ShortLinkModule,
    StudentStateModule,
  ],
  controllers: [TrainingController, StravaController],
  providers: [
    TrainingAccessService,
    ExecutionService,
    ScheduleService,
    TrainingLinkService,
    TrainingDailyScheduler,
    StravaService,
    ShareCardRenderer,
    ShareCardService,
    WorkoutLogService,
  ],
  exports: [
    ExecutionService,
    ScheduleService,
    TrainingAccessService,
    TrainingLinkService,
    WorkoutLogService,
  ],
})
export class TrainingModule {}
