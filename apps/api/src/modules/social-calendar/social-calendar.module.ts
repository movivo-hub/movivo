import { Module } from '@nestjs/common';

import { AiModule } from '../../core/ai/ai.module';
import { AuditService } from '../admin/audit.service';
import { AuthModule } from '../auth/auth.module';
import { IdeaAssistantController } from './idea-assistant.controller';
import { IdeaAssistantService } from './idea-assistant.service';
import { SocialCalendarController } from './social-calendar.controller';
import { SocialCalendarService } from './social-calendar.service';

@Module({
  imports: [AiModule, AuthModule],
  controllers: [SocialCalendarController, IdeaAssistantController],
  providers: [SocialCalendarService, IdeaAssistantService, AuditService],
  exports: [SocialCalendarService, IdeaAssistantService],
})
export class SocialCalendarModule {}
