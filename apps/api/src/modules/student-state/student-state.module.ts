import { Module } from '@nestjs/common';

import { JobsModule } from '../jobs/jobs.module';
import { CommitmentService } from './commitment.service';
import { ContactPreferenceService } from './contact-preference.service';
import { FollowUpStartService } from './follow-up-start.service';
import { FoodAllergyService } from './food-allergy.service';
import { MenstrualCycleService } from './menstrual-cycle.service';
import { ObservationService } from './observation.service';
import { OnboardingProjection } from './onboarding-projection';
import { OutreachService } from './outreach.service';
import { StudentMemoryService } from './student-memory.service';
import { StudentStateReader } from './student-state.reader';

@Module({
  imports: [JobsModule],
  providers: [
    StudentStateReader,
    OnboardingProjection,
    MenstrualCycleService,
    StudentMemoryService,
    ObservationService,
    CommitmentService,
    OutreachService,
    FollowUpStartService,
    ContactPreferenceService,
    FoodAllergyService,
  ],
  exports: [
    StudentStateReader,
    OnboardingProjection,
    StudentMemoryService,
    ObservationService,
    CommitmentService,
    OutreachService,
    FollowUpStartService,
    ContactPreferenceService,
    FoodAllergyService,
  ],
})
export class StudentStateModule {}
