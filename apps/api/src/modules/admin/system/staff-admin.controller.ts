import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ControlCenterCapability as Capability } from '@movivo/shared';

import { RequireCapabilities } from '../../auth/capabilities.decorator';
import { CapabilitiesGuard } from '../../auth/capabilities.guard';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import type { AuthenticatedUser } from '../../auth/jwt.strategy';
import { CurrentUser } from '../../auth/roles.decorator';
import { RequireStepUp } from '../../auth/step-up.guard';
import { StaffAdminService } from './staff-admin.service';

const UUID = new ParseUUIDPipe({ version: '4' });
const MANAGE = [Capability.STAFF_MANAGE] as const;

@ApiTags('Admin · Equipe')
@ApiBearerAuth('access-token')
@Controller('control-center/staff')
@UseGuards(JwtAuthGuard, CapabilitiesGuard)
export class StaffAdminController {
  constructor(private readonly staff: StaffAdminService) {}

  @Get()
  @RequireCapabilities(...MANAGE)
  @ApiOperation({ summary: 'Equipe interna: papel, situação, MFA e sessões' })
  list(@CurrentUser() actor: AuthenticatedUser) {
    return this.staff.list(actor);
  }

  @Post('invite')
  @RequireCapabilities(...MANAGE)
  @RequireStepUp()
  @ApiOperation({ summary: 'Convida alguém para a equipe (link de 72 h para criar a senha)' })
  invite(@CurrentUser() actor: AuthenticatedUser, @Body() body: unknown) {
    return this.staff.invite(actor, body);
  }

  @Post(':id/resend-invite')
  @RequireCapabilities(...MANAGE)
  @RequireStepUp()
  @ApiParam({ name: 'id' })
  resendInvite(@CurrentUser() actor: AuthenticatedUser, @Param('id', UUID) id: string) {
    return this.staff.resendInvite(actor, id);
  }

  @Put(':id/role')
  @RequireCapabilities(...MANAGE)
  @RequireStepUp()
  @ApiParam({ name: 'id' })
  changeRole(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.staff.changeRole(actor, id, body);
  }

  @Post(':id/deactivate')
  @RequireCapabilities(...MANAGE)
  @RequireStepUp()
  @ApiParam({ name: 'id' })
  deactivate(@CurrentUser() actor: AuthenticatedUser, @Param('id', UUID) id: string) {
    return this.staff.setActive(actor, id, false);
  }

  @Post(':id/activate')
  @RequireCapabilities(...MANAGE)
  @RequireStepUp()
  @ApiParam({ name: 'id' })
  activate(@CurrentUser() actor: AuthenticatedUser, @Param('id', UUID) id: string) {
    return this.staff.setActive(actor, id, true);
  }

  @Post(':id/reset-mfa')
  @RequireCapabilities(...MANAGE)
  @RequireStepUp()
  @ApiParam({ name: 'id' })
  resetMfa(@CurrentUser() actor: AuthenticatedUser, @Param('id', UUID) id: string) {
    return this.staff.resetMfa(actor, id);
  }

  @Post(':id/revoke-sessions')
  @RequireCapabilities(...MANAGE)
  @RequireStepUp()
  @ApiParam({ name: 'id' })
  revokeSessions(@CurrentUser() actor: AuthenticatedUser, @Param('id', UUID) id: string) {
    return this.staff.revokeSessions(actor, id);
  }
}

@ApiTags('Admin · Equipe')
@Controller('auth/invite')
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 10, ttl: 60_000 } })
export class StaffInviteController {
  constructor(private readonly staff: StaffAdminService) {}

  @Get(':token')
  @ApiOperation({ summary: 'Dados do convite (nome, e-mail e papel)' })
  info(@Param('token') token: string) {
    return this.staff.inviteInfo(token);
  }

  @Post('accept')
  @ApiOperation({ summary: 'Cria a senha a partir do convite' })
  accept(@Body() body: unknown) {
    return this.staff.acceptInvite(body);
  }
}
