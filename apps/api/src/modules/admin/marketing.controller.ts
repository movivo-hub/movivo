import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  ControlCenterCapability as Capability,
  controlCenterCancellationsResponseSchema,
  controlCenterMarketingInsightsResponseSchema,
  controlCenterWebAnalyticsResponseSchema,
  createAdSpendSchema,
  parseMarketingPeriodDays,
  reverseAdSpendSchema,
} from '@movivo/shared';

import { zodSchemaToOpenApi } from '../../core/swagger/zod-openapi.util';
import { RequireCapabilities } from '../auth/capabilities.decorator';
import { CapabilitiesGuard } from '../auth/capabilities.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AuthenticatedUser } from '../auth/jwt.strategy';
import { CurrentUser } from '../auth/roles.decorator';
import { MarketingInsightsService } from './marketing-insights.service';
import { MarketingService } from './marketing.service';
import { WebAnalyticsService } from './web-analytics/web-analytics.service';

@ApiTags('Admin · Marketing')
@ApiBearerAuth('access-token')
@Controller('control-center/marketing')
@UseGuards(JwtAuthGuard, CapabilitiesGuard)
export class MarketingController {
  constructor(
    private readonly marketing: MarketingService,
    private readonly insightsService: MarketingInsightsService,
    private readonly webAnalytics: WebAnalyticsService,
  ) {}

  @Get('web')
  @RequireCapabilities(Capability.MARKETING_READ)
  @ApiOperation({
    summary: 'Tráfego do site (PostHog) no período',
    description:
      'Requer `MARKETING_READ`. Lê o PostHog no servidor (Query API) e devolve só agregados: visitantes, páginas, origem, dispositivo, localização, engajamento da landing e experimentos. Cache de 15 min; `refresh=1` força nova leitura (no máximo uma por minuto). Sem configuração, `status = NOT_CONFIGURED`.',
  })
  @ApiQuery({ name: 'days', required: false, enum: [7, 30, 90] })
  @ApiQuery({ name: 'refresh', required: false, enum: ['1'] })
  @ApiResponse({
    status: 200,
    description: 'Tráfego do site.',
    schema: zodSchemaToOpenApi(controlCenterWebAnalyticsResponseSchema),
  })
  @ApiResponse({ status: 403, description: 'Ator sem a capability MARKETING_READ.' })
  web(@Query('days') days?: string, @Query('refresh') refresh?: string) {
    return this.webAnalytics.overview(parseMarketingPeriodDays(days ?? 30), {
      refresh: refresh === '1',
    });
  }

  @Get('insights')
  @RequireCapabilities(Capability.MARKETING_READ)
  @ApiOperation({
    summary: 'Aquisição no período (banco da MOVIVO)',
    description:
      'Requer `MARKETING_READ`. Funil da coorte do período (cadastro → envio → trial → pagamento), ritmo diário, tempo até converter, origem por domínio e mix de planos — sob k-anonimato (n ≥ 10).',
  })
  @ApiQuery({ name: 'days', required: false, enum: [7, 30, 90] })
  @ApiResponse({
    status: 200,
    description: 'Insights de aquisição.',
    schema: zodSchemaToOpenApi(controlCenterMarketingInsightsResponseSchema),
  })
  @ApiResponse({ status: 403, description: 'Ator sem a capability MARKETING_READ.' })
  insights(@Query('days') days?: string) {
    return this.insightsService.insights(parseMarketingPeriodDays(days ?? 30));
  }

  @Get('cancellations')
  @RequireCapabilities(Capability.MARKETING_READ)
  @ApiOperation({
    summary: 'Motivos de cancelamento e lista de reconquista',
    description:
      'Requer `MARKETING_READ`. Conta os motivos respondidos no cancelamento (opcional para o aluno) e lista, com nome, apenas quem autorizou o contato para reconquista.',
  })
  @ApiQuery({ name: 'days', required: false, enum: [7, 30, 90] })
  @ApiResponse({
    status: 200,
    description: 'Motivos e contatos autorizados.',
    schema: zodSchemaToOpenApi(controlCenterCancellationsResponseSchema),
  })
  @ApiResponse({ status: 403, description: 'Ator sem a capability MARKETING_READ.' })
  cancellations(@Query('days') days?: string) {
    return this.insightsService.cancellations(parseMarketingPeriodDays(days ?? 30));
  }

  @Get('ad-spend')
  @RequireCapabilities(Capability.MARKETING_READ)
  @ApiOperation({
    summary: 'Extrato de investimento em mídia paga',
    description:
      'Requer `MARKETING_READ`. Numerador do CAC — usado nos dashboards de growth/financeiro.',
  })
  @ApiResponse({ status: 200, description: 'Lançamentos de ad spend.' })
  @ApiResponse({ status: 403, description: 'Ator sem a capability MARKETING_READ.' })
  ledger() {
    return this.marketing.adSpendLedger();
  }

  @Post('ad-spend')
  @RequireCapabilities(Capability.MARKETING_READ, Capability.MARKETING_WRITE)
  @ApiOperation({
    summary: 'Lança um investimento em mídia',
    description:
      'Não existe UPDATE de valor: corrigir um lançamento é estornar (`.../reverse`) e lançar de novo — `ad_spend` é o numerador do CAC, e um valor que muda em silêncio invalida a decisão já tomada sobre o número antigo.',
  })
  @ApiBody({ schema: zodSchemaToOpenApi(createAdSpendSchema) })
  @ApiResponse({ status: 200, description: 'Lançamento criado.' })
  @ApiResponse({
    status: 400,
    description:
      'Corpo fora do schema (ex.: valor não positivo, canal fora da taxonomia canônica).',
  })
  @ApiResponse({
    status: 403,
    description: 'Ator sem as capabilities MARKETING_READ + MARKETING_WRITE.',
  })
  create(@CurrentUser() actor: AuthenticatedUser, @Body() body: unknown) {
    return this.marketing.createAdSpend(actor, body);
  }

  @Post('ad-spend/:id/reverse')
  @RequireCapabilities(Capability.MARKETING_READ, Capability.MARKETING_WRITE)
  @ApiOperation({
    summary: 'Estorna um lançamento de ad spend',
    description:
      'Grava uma linha de sinal contrário apontando para o lançamento original — o original nunca é editado/apagado.',
  })
  @ApiParam({ name: 'id', description: 'UUID do lançamento original.' })
  @ApiBody({ schema: zodSchemaToOpenApi(reverseAdSpendSchema) })
  @ApiResponse({ status: 200, description: 'Estorno registrado.' })
  @ApiResponse({
    status: 400,
    description: 'Lançamento já estornado ou `id` fora do formato UUID v4.',
  })
  @ApiResponse({
    status: 403,
    description: 'Ator sem as capabilities MARKETING_READ + MARKETING_WRITE.',
  })
  reverse(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: unknown,
  ) {
    return this.marketing.reverseAdSpend(actor, id, body);
  }
}
