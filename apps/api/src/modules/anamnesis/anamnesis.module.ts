import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';

import { CoachingModule } from '../coaching/coaching.module';
import { DomainEventsModule } from '../domain-events/domain-events.module';
import { JobsModule } from '../jobs/jobs.module';
import { StudentStateModule } from '../student-state/student-state.module';
import { AnamnesisController } from './anamnesis.controller';
import { AnamnesisService } from './anamnesis.service';
import { BodyPhotoService } from './body-photo.service';
import { ShortLinkModule } from '../short-link/short-link.module';
import { ComplementaryCampaignService } from './complementary-campaign.service';
import { ComplementaryInviteService } from './complementary-invite.service';
import { ConsentController } from './consent.controller';
import { ConsentService } from './consent.service';
import { PhoneVerificationService } from './phone-verification.service';

@Module({
  imports: [
    ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 60 }] }),
    JobsModule,
    StudentStateModule,
    CoachingModule,
    DomainEventsModule,
    ShortLinkModule,
  ],
  controllers: [ConsentController, AnamnesisController],
  providers: [
    ConsentService,
    BodyPhotoService,
    AnamnesisService,
    PhoneVerificationService,
    ComplementaryInviteService,
    ComplementaryCampaignService,
  ],
  exports: [
    ConsentService,
    AnamnesisService,
    ComplementaryInviteService,
    ComplementaryCampaignService,
  ],
})
export class AnamnesisModule {}
