import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ControlCenterCapability as Capability, parseMarketingPeriodDays } from '@movivo/shared';

import { RequireCapabilities } from '../../auth/capabilities.decorator';
import { CapabilitiesGuard } from '../../auth/capabilities.guard';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { AiQualityService } from './ai-quality.service';

@ApiTags('Admin · Sistema')
@ApiBearerAuth('access-token')
@Controller('control-center/system/ai-quality')
@UseGuards(JwtAuthGuard, CapabilitiesGuard)
export class AiQualityController {
  constructor(private readonly quality: AiQualityService) {}

  @Get()
  @RequireCapabilities(Capability.SYSTEM_READ)
  @ApiOperation({
    summary: 'Notas da auditoria, texto fixo no chat, correções, latência e custo por aluno',
  })
  overview(@Query('days') days?: string) {
    return this.quality.overview(parseMarketingPeriodDays(days));
  }
}
