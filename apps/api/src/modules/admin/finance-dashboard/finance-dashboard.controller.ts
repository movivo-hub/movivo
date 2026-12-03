import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ControlCenterCapability as Capability } from '@movivo/shared';

import { RequireCapabilities } from '../../auth/capabilities.decorator';
import { CapabilitiesGuard } from '../../auth/capabilities.guard';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { FinanceDashboardService } from './finance-dashboard.service';

@ApiTags('Admin · Financeiro')
@ApiBearerAuth('access-token')
@Controller('control-center/finance')
@UseGuards(JwtAuthGuard, CapabilitiesGuard)
export class FinanceDashboardController {
  constructor(private readonly dashboard: FinanceDashboardService) {}

  @Get('revenue')
  @RequireCapabilities(Capability.FINANCE_READ)
  @ApiOperation({
    summary: 'Receita & Assinaturas',
    description:
      'Receita recorrente, pagantes, recebido, cancelamentos, teste grátis e listas que pedem ação (com o nome do aluno).',
  })
  @ApiResponse({ status: 200, description: 'Painel de receita.' })
  @ApiResponse({ status: 403, description: 'Ator sem a capability FINANCE_READ.' })
  revenue() {
    return this.dashboard.revenue();
  }

  @Get('result')
  @RequireCapabilities(Capability.FINANCE_READ)
  @ApiOperation({
    summary: 'Resultado & Projeção',
    description: 'Recebido − custos por mês, custos por categoria, despesas lançadas e projeção.',
  })
  @ApiResponse({ status: 200, description: 'Painel de resultado.' })
  @ApiResponse({ status: 403, description: 'Ator sem a capability FINANCE_READ.' })
  result() {
    return this.dashboard.result();
  }
}
