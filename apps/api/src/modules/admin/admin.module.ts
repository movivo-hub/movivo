import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { CatalogModule } from '../catalog/catalog.module';
import { JobsModule } from '../jobs/jobs.module';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import { AnamnesisModule } from '../anamnesis/anamnesis.module';
import { AuditService } from './audit.service';
import { AuditQueryController } from './audit-query.controller';
import { AuditQueryService } from './audit-query.service';
import { ConfigGateController } from './config-gate.controller';
import { ControlCenterController } from './control-center.controller';
import { ControlCenterService } from './control-center.service';
import { ConversationsController } from './conversations.controller';
import { ConversationsService } from './conversations.service';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';
import { FaqAdminController } from './faq-admin.controller';
import { FaqAdminService } from './faq-admin.service';
import { ForbiddenTopicAdminController } from './forbidden-topic-admin.controller';
import { ForbiddenTopicAdminService } from './forbidden-topic-admin.service';
import { ExerciseCatalogAdminController } from './exercise-catalog-admin.controller';
import { ExerciseCatalogAdminService } from './exercise-catalog-admin.service';
import { FinanceDashboardController } from './finance-dashboard/finance-dashboard.controller';
import { CicdController } from './system/cicd.controller';
import { StaffAdminController, StaffInviteController } from './system/staff-admin.controller';
import { StaffAdminService } from './system/staff-admin.service';
import { CicdService } from './system/cicd.service';
import { AiQualityController } from './system/ai-quality.controller';
import { AiQualityService } from './system/ai-quality.service';
import { PrivacyOverviewController } from './system/privacy-overview.controller';
import { PrivacyOverviewService } from './system/privacy-overview.service';
import { SystemOpsController } from './system/system-ops.controller';
import { BehaviorFlagsAdminService } from './system/behavior-flags-admin.service';
import { BehaviorFlagsController } from './system/behavior-flags.controller';
import { SystemSecretsController } from './system/system-secrets.controller';
import { SystemSecretsService } from './system/system-secrets.service';
import { SystemOpsService } from './system/system-ops.service';
import { SystemWatchService } from './system/system-watch.service';
import { FinanceDashboardService } from './finance-dashboard/finance-dashboard.service';
import { CouponsAdminController } from './influencers/coupons-admin.controller';
import { CouponsAdminService } from './influencers/coupons-admin.service';
import { InfluencersController } from './influencers/influencers.controller';
import { InfluencersService } from './influencers/influencers.service';
import { ResendEmailClient } from './influencers/resend-email.client';
import { MarketingController } from './marketing.controller';
import { MarketingInsightsService } from './marketing-insights.service';
import { MarketingService } from './marketing.service';
import { PosthogQueryClient } from './web-analytics/posthog-query.client';
import { WebAnalyticsService } from './web-analytics/web-analytics.service';
import { L1GuardrailAdminController } from './l1-guardrail-admin.controller';
import { L1GuardrailAdminService } from './l1-guardrail-admin.service';
import { KnowledgeAdminController } from './knowledge-admin.controller';
import { KnowledgeAdminService } from './knowledge-admin.service';
import { KnowledgeProcessingWorker } from './knowledge-processing.worker';
import { KnowledgeResearchController } from '../knowledge-research/knowledge-research.controller';
import { KnowledgeResearchService } from '../knowledge-research/knowledge-research.service';
import { KnowledgeResearchWorker } from '../knowledge-research/knowledge-research.worker';
import { PubMedClient } from '../knowledge-research/pubmed.client';
import { OverviewDigestController } from './overview-digest.controller';
import { OverviewDigestService } from './overview-digest.service';
import { PartnersController } from './partners.controller';
import { PartnersService } from './partners.service';
import { SystemScriptsController } from './system-scripts.controller';
import { TacoAdminController } from './taco-admin.controller';
import { TacoAdminService } from './taco-admin.service';
import { SystemScriptsService } from './system-scripts.service';

@Module({
  imports: [AnamnesisModule, AuthModule, CatalogModule, JobsModule, WhatsappModule],
  controllers: [
    ControlCenterController,
    OverviewDigestController,
    ConfigGateController,
    ConversationsController,
    FinanceController,
    MarketingController,
    InfluencersController,
    FinanceDashboardController,
    SystemOpsController,
    PrivacyOverviewController,
    CicdController,
    StaffAdminController,
    StaffInviteController,
    SystemSecretsController,
    BehaviorFlagsController,
    AiQualityController,
    CouponsAdminController,
    PartnersController,
    FaqAdminController,
    ForbiddenTopicAdminController,
    ExerciseCatalogAdminController,
    L1GuardrailAdminController,
    AuditQueryController,
    KnowledgeResearchController,
    KnowledgeAdminController,
    TacoAdminController,
    SystemScriptsController,
  ],
  providers: [
    AuditService,
    ControlCenterService,
    OverviewDigestService,
    ConversationsService,
    FinanceService,
    MarketingService,
    MarketingInsightsService,
    PosthogQueryClient,
    WebAnalyticsService,
    InfluencersService,
    FinanceDashboardService,
    SystemOpsService,
    SystemWatchService,
    PrivacyOverviewService,
    CicdService,
    StaffAdminService,
    SystemSecretsService,
    BehaviorFlagsAdminService,
    AiQualityService,
    CouponsAdminService,
    ResendEmailClient,
    PartnersService,
    FaqAdminService,
    ForbiddenTopicAdminService,
    ExerciseCatalogAdminService,
    L1GuardrailAdminService,
    AuditQueryService,
    KnowledgeAdminService,
    TacoAdminService,
    KnowledgeProcessingWorker,
    KnowledgeResearchService,
    KnowledgeResearchWorker,
    { provide: PubMedClient, useFactory: () => new PubMedClient() },
    SystemScriptsService,
  ],
})
export class AdminModule {}
