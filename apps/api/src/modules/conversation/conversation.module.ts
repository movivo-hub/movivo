import { Module } from '@nestjs/common';

import { AnamnesisModule } from '../anamnesis/anamnesis.module';
import { CatalogModule } from '../catalog/catalog.module';
import { CoachingModule } from '../coaching/coaching.module';
import { DomainEventsModule } from '../domain-events/domain-events.module';
import { JobsModule } from '../jobs/jobs.module';
import { PublishedMethodologyModule } from '../methodology/published-methodology.module';
import { NutritionModule } from '../nutrition/nutrition.module';
import { StudentStateModule } from '../student-state/student-state.module';
import { TrainingModule } from '../training/training.module';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import { ConversationAgentService } from './agent/conversation-agent.service';
import { ConversationStore } from './conversation-store';
import { FoodChatService } from './food-chat.service';
import { MealCoachService } from './meal-coach.service';
import { MealQuestionStore } from './meal-question.store';
import { MealTrailStore } from './meal-trail.store';
import { RepeatedMealService } from './repeated-meal.service';
import { MediaRouterService } from './media-router.service';
import { ConversationWorker } from './conversation.worker';
import { DomainCommands } from './domain-commands.service';
import { ConversationOrchestrator } from './orchestrator.service';
import { PendingFlows } from './pending-flows';
import { PhotoConsentRevocationService } from './photo-consent-revocation.service';
import { RecordUpdateService } from './record-update.service';
import { WorkoutPrintService } from './workout-print.service';

@Module({
  imports: [
    AnamnesisModule,
    CatalogModule,
    CoachingModule,
    DomainEventsModule,
    JobsModule,
    NutritionModule,
    PublishedMethodologyModule,
    StudentStateModule,
    TrainingModule,
    WhatsappModule,
  ],
  providers: [
    ConversationAgentService,
    ConversationStore,
    DomainCommands,
    ConversationOrchestrator,
    ConversationWorker,
    FoodChatService,
    MealCoachService,
    MealQuestionStore,
    MealTrailStore,
    RepeatedMealService,
    MediaRouterService,
    PendingFlows,
    PhotoConsentRevocationService,
    RecordUpdateService,
    WorkoutPrintService,
  ],
  exports: [
    ConversationOrchestrator,
    ConversationStore,
    DomainCommands,
    FoodChatService,
    RecordUpdateService,
  ],
})
export class ConversationModule {}
