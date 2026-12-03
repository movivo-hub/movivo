import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  ControlCenterCapability as Capability,
  overviewDigestResponseSchema,
} from '@movivo/shared';

import { zodSchemaToOpenApi } from '../../core/swagger/zod-openapi.util';
import { RequireCapabilities } from '../auth/capabilities.decorator';
import { CapabilitiesGuard } from '../auth/capabilities.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AuthenticatedUser } from '../auth/jwt.strategy';
import { CurrentUser } from '../auth/roles.decorator';
import { OverviewDigestService } from './overview-digest.service';

@ApiTags('Admin · Central de Controle')
@ApiBearerAuth('access-token')
@Controller('control-center/overview')
@UseGuards(JwtAuthGuard, CapabilitiesGuard)
export class OverviewDigestController {
  constructor(private readonly digest: OverviewDigestService) {}

  @Get('digest')
  @RequireCapabilities(Capability.OVERVIEW_READ)
  @ApiOperation({
    summary: 'Visão geral em atalhos: o compilado de cada categoria',
    description:
      'Indicadores do topo com variação, série de receita de 12 meses e, por categoria, abas de forma fixa (barra de distribuição + quatro números) com o atalho para a tela de destino. Categoria sem a capability do ator não é calculada.',
  })
  @ApiResponse({
    status: 200,
    description: 'Resumo das categorias visíveis ao ator.',
    schema: zodSchemaToOpenApi(overviewDigestResponseSchema),
  })
  @ApiResponse({ status: 403, description: 'Ator sem a capability OVERVIEW_READ.' })
  read(@CurrentUser() actor: AuthenticatedUser) {
    return this.digest.digest(actor);
  }
}
