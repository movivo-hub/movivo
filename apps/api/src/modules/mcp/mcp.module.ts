import { Module } from '@nestjs/common';

import { AuditService } from '../admin/audit.service';
import { AuthModule } from '../auth/auth.module';
import { SocialCalendarModule } from '../social-calendar/social-calendar.module';
import { ConnectorPanelController, McpController, McpOauthController } from './mcp.controllers';
import { McpOauthService } from './mcp-oauth.service';
import { McpServerService } from './mcp-server.service';

@Module({
  imports: [AuthModule, SocialCalendarModule],
  controllers: [McpController, McpOauthController, ConnectorPanelController],
  providers: [McpOauthService, McpServerService, AuditService],
  exports: [McpOauthService],
})
export class McpModule {}
