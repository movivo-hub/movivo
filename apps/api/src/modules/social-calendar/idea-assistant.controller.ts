import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ControlCenterCapability as Capability } from '@movivo/shared';

import { RequireCapabilities } from '../auth/capabilities.decorator';
import { CapabilitiesGuard } from '../auth/capabilities.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AuthenticatedUser } from '../auth/jwt.strategy';
import { CurrentUser } from '../auth/roles.decorator';
import { IdeaAssistantService } from './idea-assistant.service';

const UUID = new ParseUUIDPipe({ version: '4' });
const READ = [Capability.MARKETING_READ] as const;
const WRITE = [Capability.MARKETING_READ, Capability.MARKETING_WRITE] as const;

@ApiTags('Admin · Calendário editorial')
@ApiBearerAuth('access-token')
@Controller('control-center/marketing/social/assistant/chats')
@UseGuards(JwtAuthGuard, CapabilitiesGuard)
export class IdeaAssistantController {
  constructor(private readonly assistant: IdeaAssistantService) {}

  @Get()
  @RequireCapabilities(...READ)
  @ApiOperation({ summary: 'Conversas do assistente de ideias (ativas ou arquivadas)' })
  list(@Query('archived') archived?: string) {
    return this.assistant.list(archived === 'true');
  }

  @Get(':id')
  @RequireCapabilities(...READ)
  @ApiOperation({ summary: 'Uma conversa com as mensagens' })
  detail(@Param('id', UUID) id: string) {
    return this.assistant.detail(id);
  }

  @Post()
  @RequireCapabilities(...WRITE)
  @ApiOperation({ summary: 'Nova conversa no painel (Gemini)' })
  create(@CurrentUser() actor: AuthenticatedUser, @Body() body: unknown) {
    return this.assistant.create(actor, body);
  }

  @Post(':id/messages')
  @HttpCode(200)
  @RequireCapabilities(...WRITE)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Manda uma mensagem e recebe a resposta do Gemini' })
  send(@Param('id', UUID) id: string, @Body() body: unknown) {
    return this.assistant.send(id, body);
  }

  @Put(':id')
  @RequireCapabilities(...WRITE)
  @ApiOperation({ summary: 'Renomeia, arquiva ou desarquiva a conversa' })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.assistant.update(actor, id, body);
  }

  @Post(':id/delete')
  @HttpCode(200)
  @RequireCapabilities(...WRITE)
  @ApiOperation({ summary: 'Exclui a conversa (as ideias salvas no calendário ficam)' })
  remove(@CurrentUser() actor: AuthenticatedUser, @Param('id', UUID) id: string) {
    return this.assistant.remove(actor, id);
  }

  @Post(':id/ideas/save')
  @HttpCode(200)
  @RequireCapabilities(...WRITE)
  @ApiOperation({ summary: 'Leva uma ideia da conversa para o banco de ideias ou como rascunho' })
  saveIdea(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.assistant.saveIdea(actor, id, body);
  }
}
