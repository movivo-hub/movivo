import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ControlCenterCapability as Capability } from '@movivo/shared';

import { RequireCapabilities } from '../../auth/capabilities.decorator';
import { CapabilitiesGuard } from '../../auth/capabilities.guard';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import type { AuthenticatedUser } from '../../auth/jwt.strategy';
import { CurrentUser } from '../../auth/roles.decorator';
import { RequireStepUp } from '../../auth/step-up.guard';
import { BehaviorFlagsAdminService } from './behavior-flags-admin.service';

const READ = [Capability.SYSTEM_READ] as const;
const WRITE = [Capability.SYSTEM_READ, Capability.BEHAVIOR_FLAGS_WRITE] as const;

@ApiTags('Admin · Sistema')
@ApiBearerAuth('access-token')
@Controller('control-center/system/behavior-flags')
@UseGuards(JwtAuthGuard, CapabilitiesGuard)
export class BehaviorFlagsController {
  constructor(private readonly flags: BehaviorFlagsAdminService) {}

  @Get()
  @RequireCapabilities(...READ)
  @ApiOperation({ summary: 'Chaves de comportamento da IA em vigor' })
  list(@CurrentUser() actor: AuthenticatedUser) {
    return this.flags.list(actor);
  }

  @Put()
  @RequireCapabilities(...WRITE)
  @RequireStepUp()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Liga ou desliga comportamentos da IA sem deploy. Pede reconfirmação.' })
  update(@CurrentUser() actor: AuthenticatedUser, @Body() body: unknown) {
    return this.flags.update(actor, body);
  }
}
