import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpException,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';

import { ControlCenterCapability as Capability, fuelingProtocolEditSchema } from '@movivo/shared';

import { parseBody } from '../../core/validation/strict-input';
import { RequireCapabilities } from '../auth/capabilities.decorator';
import { CapabilitiesGuard } from '../auth/capabilities.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AuthenticatedUser } from '../auth/jwt.strategy';
import { CurrentUser } from '../auth/roles.decorator';
import { FuelingEditError, RaceFuelingService } from './race-fueling.service';
import { RaceService } from './race.service';

const regenerateSchema = z.object({ instruction: z.string().trim().min(3).max(1_000) }).strict();

function httpError(error: unknown): never {
  if (error instanceof FuelingEditError) {
    if (error.status === 404) throw new NotFoundException(error.message);
    if (error.status === 403) throw new ForbiddenException(error.message);
    if (error.status === 400) throw new BadRequestException(error.message);
    throw new HttpException(error.message, error.status);
  }
  throw error;
}

@ApiTags('Admin · Provas')
@ApiBearerAuth('access-token')
@Controller('control-center/races')
@UseGuards(JwtAuthGuard, CapabilitiesGuard)
export class RacesController {
  constructor(
    private readonly races: RaceService,
    private readonly fueling: RaceFuelingService,
  ) {}

  @Get('students/:studentId')
  @RequireCapabilities(Capability.STUDENTS_READ, Capability.STUDENTS_HEALTH_READ)
  @ApiOperation({
    summary: 'Provas do aluno: avaliação da meta, protocolo de suplementação e testes',
  })
  list(@Param('studentId', ParseUUIDPipe) studentId: string) {
    return this.races.list(studentId);
  }

  @Get('fueling/by-case/:caseId')
  @RequireCapabilities(Capability.EXCEPTIONS_READ, Capability.STUDENTS_READ)
  @ApiOperation({ summary: 'Protocolo de prova em revisão na fila (nutricionista)' })
  async byCase(
    @CurrentUser() user: AuthenticatedUser,
    @Param('caseId', ParseUUIDPipe) caseId: string,
  ) {
    try {
      await this.fueling.nutritionActor(user);
      const found = await this.fueling.byCase(caseId);
      if (!found) throw new NotFoundException('Este caso não tem protocolo de prova.');
      return found;
    } catch (error) {
      return httpError(error);
    }
  }

  @Put('fueling/:protocolId')
  @RequireCapabilities(Capability.EXCEPTIONS_RESOLVE)
  @ApiOperation({ summary: 'Edita o protocolo de prova (dentro dos limites da metodologia)' })
  async edit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('protocolId', ParseUUIDPipe) protocolId: string,
    @Body() body: unknown,
  ) {
    try {
      const actor = await this.fueling.nutritionActor(user);
      return await this.fueling.edit(
        protocolId,
        parseBody(fuelingProtocolEditSchema, body).protocol,
        actor,
      );
    } catch (error) {
      return httpError(error);
    }
  }

  @Post('fueling/:protocolId/regenerate')
  @RequireCapabilities(Capability.EXCEPTIONS_RESOLVE)
  @ApiOperation({
    summary: 'Pede ao agente para refazer o protocolo com a orientação do nutricionista',
  })
  async regenerate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('protocolId', ParseUUIDPipe) protocolId: string,
    @Body() body: unknown,
  ) {
    try {
      const actor = await this.fueling.nutritionActor(user);
      await this.fueling.regenerate(
        protocolId,
        parseBody(regenerateSchema, body).instruction,
        actor,
      );
      return { status: 'QUEUED' as const };
    } catch (error) {
      return httpError(error);
    }
  }
}
