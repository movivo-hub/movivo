import { Body, Controller, Get, Param, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ControlCenterCapability as Capability } from '@movivo/shared';

import { RequireCapabilities } from '../../auth/capabilities.decorator';
import { CapabilitiesGuard } from '../../auth/capabilities.guard';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import type { AuthenticatedUser } from '../../auth/jwt.strategy';
import { CurrentUser } from '../../auth/roles.decorator';
import { RequireStepUp } from '../../auth/step-up.guard';
import { SystemSecretsService } from './system-secrets.service';

const READ = [Capability.SYSTEM_READ] as const;
const WRITE = [Capability.SYSTEM_READ, Capability.SYSTEM_SECRETS_WRITE] as const;

@ApiTags('Admin · Sistema')
@ApiBearerAuth('access-token')
@Controller('control-center/system/secrets')
@UseGuards(JwtAuthGuard, CapabilitiesGuard)
export class SystemSecretsController {
  constructor(private readonly secrets: SystemSecretsService) {}

  @Get()
  @RequireCapabilities(...READ)
  @ApiOperation({ summary: 'Situação das chaves de integração (nunca o valor)' })
  list(@CurrentUser() actor: AuthenticatedUser) {
    return this.secrets.list(actor);
  }

  @Post(':key/test')
  @RequireCapabilities(...WRITE)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiParam({ name: 'key' })
  @ApiOperation({ summary: 'Testa a chave em uso contra o provedor' })
  test(@CurrentUser() actor: AuthenticatedUser, @Param('key') key: string) {
    return this.secrets.test(actor, key);
  }

  @Put(':key')
  @RequireCapabilities(...WRITE)
  @RequireStepUp()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiParam({ name: 'key' })
  @ApiOperation({ summary: 'Troca a chave (cifrada no banco, vale na hora). Pede reconfirmação.' })
  set(@CurrentUser() actor: AuthenticatedUser, @Param('key') key: string, @Body() body: unknown) {
    return this.secrets.set(actor, key, body);
  }

  @Post(':key/remove')
  @RequireCapabilities(...WRITE)
  @RequireStepUp()
  @ApiParam({ name: 'key' })
  @ApiOperation({ summary: 'Apaga o valor do painel e volta a valer o do servidor' })
  remove(@CurrentUser() actor: AuthenticatedUser, @Param('key') key: string) {
    return this.secrets.remove(actor, key);
  }
}
