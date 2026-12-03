import { BadRequestException, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { ControlCenterCapability as Capability } from '@movivo/shared';

import { RequireCapabilities } from '../../auth/capabilities.decorator';
import { CapabilitiesGuard } from '../../auth/capabilities.guard';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import type { AuthenticatedUser } from '../../auth/jwt.strategy';
import { CurrentUser } from '../../auth/roles.decorator';
import { SystemOpsService } from './system-ops.service';

const READ = [Capability.SYSTEM_READ] as const;
const OPERATE = [Capability.SYSTEM_READ, Capability.SYSTEM_OPERATE] as const;
const JOB_ID = /^[\w:.-]{1,120}$/;

@ApiTags('Admin · Sistema')
@ApiBearerAuth('access-token')
@Controller('control-center/system/ops')
@UseGuards(JwtAuthGuard, CapabilitiesGuard)
export class SystemOpsController {
  constructor(private readonly ops: SystemOpsService) {}

  @Get()
  @RequireCapabilities(...READ)
  @ApiOperation({ summary: 'Situação ao vivo, versão, filas, erros de IA e outbox' })
  overview() {
    return this.ops.overview();
  }

  @Post('queues/:queue/jobs/:id/retry')
  @RequireCapabilities(...OPERATE)
  @ApiParam({ name: 'queue' })
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Reprocessa um job que falhou' })
  retryJob(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('queue') queue: string,
    @Param('id') id: string,
  ) {
    return this.ops.retryJob(actor, queue, this.jobId(id));
  }

  @Post('queues/:queue/jobs/:id/remove')
  @RequireCapabilities(...OPERATE)
  @ApiParam({ name: 'queue' })
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Descarta um job que falhou' })
  removeJob(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('queue') queue: string,
    @Param('id') id: string,
  ) {
    return this.ops.removeJob(actor, queue, this.jobId(id));
  }

  @Post('queues/:queue/retry-failed')
  @RequireCapabilities(...OPERATE)
  @ApiParam({ name: 'queue' })
  @ApiOperation({ summary: 'Reprocessa todas as falhas de uma fila' })
  retryAll(@CurrentUser() actor: AuthenticatedUser, @Param('queue') queue: string) {
    return this.ops.retryAllFailed(actor, queue);
  }

  @Post('queues/:queue/pause')
  @RequireCapabilities(...OPERATE)
  @ApiParam({ name: 'queue' })
  @ApiOperation({ summary: 'Pausa uma fila (os jobs esperam até retomar)' })
  pause(@CurrentUser() actor: AuthenticatedUser, @Param('queue') queue: string) {
    return this.ops.setPaused(actor, queue, true);
  }

  @Post('queues/:queue/resume')
  @RequireCapabilities(...OPERATE)
  @ApiParam({ name: 'queue' })
  @ApiOperation({ summary: 'Retoma uma fila pausada' })
  resume(@CurrentUser() actor: AuthenticatedUser, @Param('queue') queue: string) {
    return this.ops.setPaused(actor, queue, false);
  }

  private jobId(id: string): string {
    if (!JOB_ID.test(id)) throw new BadRequestException('Job inválido.');
    return id;
  }
}
