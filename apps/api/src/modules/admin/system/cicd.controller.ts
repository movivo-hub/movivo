import { Body, Controller, Get, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { ControlCenterCapability as Capability } from '@movivo/shared';

import { RequireCapabilities } from '../../auth/capabilities.decorator';
import { CapabilitiesGuard } from '../../auth/capabilities.guard';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import type { AuthenticatedUser } from '../../auth/jwt.strategy';
import { CurrentUser } from '../../auth/roles.decorator';
import { RequireStepUp } from '../../auth/step-up.guard';
import { CicdService } from './cicd.service';

const DEPLOY = [Capability.SYSTEM_READ, Capability.SYSTEM_DEPLOY] as const;

@ApiTags('Admin · Sistema')
@ApiBearerAuth('access-token')
@Controller('control-center/system/cicd')
@UseGuards(JwtAuthGuard, CapabilitiesGuard)
export class CicdController {
  constructor(private readonly cicd: CicdService) {}

  @Get()
  @RequireCapabilities(Capability.SYSTEM_READ)
  @ApiOperation({ summary: 'Execuções do GitHub Actions e versão no ar' })
  overview(@CurrentUser() actor: AuthenticatedUser) {
    return this.cicd.overview(actor);
  }

  @Post('runs/:id/rerun')
  @RequireCapabilities(...DEPLOY)
  @RequireStepUp()
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Roda de novo uma execução inteira' })
  rerun(@CurrentUser() actor: AuthenticatedUser, @Param('id', ParseIntPipe) id: number) {
    return this.cicd.rerun(actor, id, false);
  }

  @Post('runs/:id/rerun-failed')
  @RequireCapabilities(...DEPLOY)
  @RequireStepUp()
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Roda de novo só os jobs que falharam' })
  rerunFailed(@CurrentUser() actor: AuthenticatedUser, @Param('id', ParseIntPipe) id: number) {
    return this.cicd.rerun(actor, id, true);
  }

  @Post('runs/:id/cancel')
  @RequireCapabilities(...DEPLOY)
  @RequireStepUp()
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Cancela uma execução em andamento' })
  cancel(@CurrentUser() actor: AuthenticatedUser, @Param('id', ParseIntPipe) id: number) {
    return this.cicd.cancel(actor, id);
  }

  @Post('dispatch')
  @RequireCapabilities(...DEPLOY)
  @RequireStepUp()
  @ApiOperation({ summary: 'Dispara o deploy (workflow_dispatch)' })
  dispatch(@CurrentUser() actor: AuthenticatedUser, @Body() body: unknown) {
    return this.cicd.dispatch(actor, body);
  }
}
