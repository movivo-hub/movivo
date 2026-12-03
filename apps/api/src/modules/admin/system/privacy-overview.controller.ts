import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  ControlCenterCapability as Capability,
  privacyOverviewResponseSchema,
} from '@movivo/shared';

import { zodSchemaToOpenApi } from '../../../core/swagger/zod-openapi.util';
import { RequireCapabilities } from '../../auth/capabilities.decorator';
import { CapabilitiesGuard } from '../../auth/capabilities.guard';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { PrivacyOverviewService } from './privacy-overview.service';

@ApiTags('Admin · Sistema · Compliance')
@ApiBearerAuth('access-token')
@Controller('control-center/compliance/overview')
@UseGuards(JwtAuthGuard, CapabilitiesGuard)
export class PrivacyOverviewController {
  constructor(private readonly privacy: PrivacyOverviewService) {}

  @Get()
  @RequireCapabilities(Capability.COMPLIANCE_READ, Capability.AUDIT_READ)
  @ApiOperation({
    summary: 'Compliance & Privacidade (visão técnica)',
    description:
      'Consentimentos por finalidade, leituras de dados de saúde por pessoa, controles de proteção verificados ao vivo e eventos sensíveis. Sem conteúdo de saúde, IP ou user-agent.',
  })
  @ApiResponse({
    status: 200,
    description: 'Resumo de privacidade.',
    schema: zodSchemaToOpenApi(privacyOverviewResponseSchema),
  })
  overview() {
    return this.privacy.overview();
  }
}
