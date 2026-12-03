import { Module } from '@nestjs/common';

import { CoreModule } from './core/core.module';
import { HealthModule } from './health/health.module';
import { AccountModule } from './modules/account/account.module';
import { AdminModule } from './modules/admin/admin.module';
import { AnamnesisModule } from './modules/anamnesis/anamnesis.module';
import { AuthModule } from './modules/auth/auth.module';
import { ConversationModule } from './modules/conversation/conversation.module';
import { AgentsPanelModule } from './modules/agents-panel/agents-panel.module';
import { McpModule } from './modules/mcp/mcp.module';
import { SocialCalendarModule } from './modules/social-calendar/social-calendar.module';
import { ExceptionsModule } from './modules/exceptions/exceptions.module';
import { ProgressModule } from './modules/progress/progress.module';
import { MedicalModule } from './modules/medical/medical.module';
import { RacesModule } from './modules/races/races.module';
import { AgentsModule } from './core/agents/agents.module';
import { CoachingModule } from './modules/coaching/coaching.module';
import { MethodologyModule } from './modules/methodology/methodology.module';
import { PlanningModule } from './modules/planning/planning.module';
import { CheckInModule } from './modules/checkin-v2/check-in.module';
import { ReassessmentModule } from './modules/reassessment/reassessment.module';
import { NutritionModule } from './modules/nutrition/nutrition.module';
import { TrainingModule } from './modules/training/training.module';
import { StudentStateModule } from './modules/student-state/student-state.module';
import { DomainEventsModule } from './modules/domain-events/domain-events.module';
import { JobsModule } from './modules/jobs/jobs.module';
import { SubscriptionModule } from './modules/subscription/subscription.module';
import { WhatsappModule } from './modules/whatsapp/whatsapp.module';

@Module({
  imports: [
    CoreModule,
    HealthModule,

    AuthModule,
    AccountModule,
    AnamnesisModule,
    WhatsappModule,
    ConversationModule,
    ProgressModule,
    MedicalModule,
    RacesModule,
    ExceptionsModule,
    AgentsPanelModule,
    SocialCalendarModule,
    McpModule,
    SubscriptionModule,
    JobsModule,
    DomainEventsModule,
    AgentsModule,
    StudentStateModule,
    MethodologyModule,
    CoachingModule,
    PlanningModule,
    TrainingModule,
    NutritionModule,
    CheckInModule,
    ReassessmentModule,
    AdminModule,
  ],
})
export class AppModule {}
