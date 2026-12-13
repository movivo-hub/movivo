import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  ControlCenterCapability as Capability,
  knowledgeResearchResponseSchema,
  researchKnowledgeTopicSchema,
  reviewKnowledgeSuggestionSchema,
} from '@movivo/shared';

import { zodSchemaToOpenApi } from '../../core/swagger/zod-openapi.util';
import { RequireCapabilities } from '../auth/capabilities.decorator';
import { CapabilitiesGuard } from '../auth/capabilities.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AuthenticatedUser } from '../auth/jwt.strategy';
import { CurrentUser } from '../auth/roles.decorator';
import { KnowledgeResearchService } from './knowledge-research.service';

@ApiTags('Admin · Base de Conhecimento')
@ApiBearerAuth('access-token')
@Controller('control-center/ai/knowledge/research')
@UseGuards(JwtAuthGuard, CapabilitiesGuard)
export class KnowledgeResearchController {
  constructor(private readonly research: KnowledgeResearchService) {}

  @Get()
  @RequireCapabilities(Capability.AI_CONFIG_READ)
  @ApiOperation({
    summary: 'Lista as sugestões do agente de pesquisa e os temas sem evidência na base',
    description:
      'Sugestões vindas do PubMed (revisões, consensos e diretrizes), resumidas pelo agente de pesquisa, e os temas que os agentes não encontraram na base ao explicar um protocolo.',
  })
  @ApiResponse({ status: 200, schema: zodSchemaToOpenApi(knowledgeResearchResponseSchema) })
  list(@CurrentUser() actor: AuthenticatedUser) {
    return this.research.list(actor);
  }

  @Post('topic')
  @RequireCapabilities(Capability.AI_CONFIG_READ, Capability.AI_KNOWLEDGE_WRITE)
  @ApiOperation({ summary: 'Pede ao agente de pesquisa que busque evidências sobre um tema' })
  @ApiBody({ schema: zodSchemaToOpenApi(researchKnowledgeTopicSchema) })
  @ApiResponse({ status: 200, description: 'Tema registrado e pesquisa enfileirada.' })
  requestTopic(@CurrentUser() actor: AuthenticatedUser, @Body() body: unknown) {
    return this.research.requestTopic(actor, body);
  }

  @Post('review')
  @RequireCapabilities(
    Capability.AI_CONFIG_READ,
    Capability.AI_KNOWLEDGE_WRITE,
    Capability.AI_KNOWLEDGE_APPROVE,
  )
  @ApiOperation({
    summary: 'Aprova ou recusa uma sugestão do agente de pesquisa',
    description:
      'Aprovar cria o artigo na base (resumo e referência em Markdown) e ele passa a valer nas respostas e explicações; recusar só registra a decisão.',
  })
  @ApiBody({ schema: zodSchemaToOpenApi(reviewKnowledgeSuggestionSchema) })
  @ApiResponse({ status: 200, description: 'Decisão registrada.' })
  @ApiResponse({ status: 409, description: 'Sugestão já avaliada.' })
  review(@CurrentUser() actor: AuthenticatedUser, @Body() body: unknown) {
    return this.research.review(actor, body);
  }
}
