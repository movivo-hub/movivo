import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ControlCenterCapability as Capability } from '@movivo/shared';

import { RequireCapabilities } from '../../auth/capabilities.decorator';
import { CapabilitiesGuard } from '../../auth/capabilities.guard';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import type { AuthenticatedUser } from '../../auth/jwt.strategy';
import { CurrentUser } from '../../auth/roles.decorator';
import { InfluencersService } from './influencers.service';

const UUID = new ParseUUIDPipe({ version: '4' });
const READ = [Capability.MARKETING_READ] as const;
const WRITE = [Capability.MARKETING_READ, Capability.MARKETING_WRITE] as const;

@ApiTags('Admin · Influenciadores')
@ApiBearerAuth('access-token')
@Controller('control-center/marketing/influencers')
@UseGuards(JwtAuthGuard, CapabilitiesGuard)
export class InfluencersController {
  constructor(private readonly influencers: InfluencersService) {}

  @Get()
  @RequireCapabilities(...READ)
  @ApiOperation({ summary: 'Lista influenciadores com vendas, comissão e contrato vigente' })
  @ApiResponse({ status: 200, description: 'Influenciadores ativos (não arquivados).' })
  list() {
    return this.influencers.list();
  }

  @Get(':id')
  @RequireCapabilities(...READ)
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Ficha do influenciador: cupons, contratos, comissões e e-mails' })
  detail(@Param('id', UUID) id: string) {
    return this.influencers.detail(id);
  }

  @Post()
  @RequireCapabilities(...WRITE)
  @ApiOperation({ summary: 'Cadastra influenciador' })
  create(@CurrentUser() actor: AuthenticatedUser, @Body() body: unknown) {
    return this.influencers.create(actor, body);
  }

  @Put(':id')
  @RequireCapabilities(...WRITE)
  @ApiOperation({ summary: 'Edita influenciador' })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.influencers.update(actor, id, body);
  }

  @Post(':id/archive')
  @RequireCapabilities(...WRITE)
  @ApiOperation({ summary: 'Exclui (arquiva) o influenciador e desativa os cupons' })
  archive(@CurrentUser() actor: AuthenticatedUser, @Param('id', UUID) id: string) {
    return this.influencers.archive(actor, id);
  }

  @Post(':id/coupons')
  @RequireCapabilities(...WRITE)
  @ApiOperation({ summary: 'Cria cupom do influenciador' })
  createCoupon(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.influencers.createCoupon(actor, id, body);
  }

  @Put('coupons/:couponId')
  @RequireCapabilities(...WRITE)
  @ApiOperation({ summary: 'Edita cupom (inclusive ativar/desativar)' })
  updateCoupon(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('couponId', UUID) couponId: string,
    @Body() body: unknown,
  ) {
    return this.influencers.updateCoupon(actor, couponId, body);
  }

  @Post(':id/contracts')
  @RequireCapabilities(...WRITE)
  @ApiOperation({ summary: 'Cria contrato com entregas' })
  createContract(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.influencers.createContract(actor, id, body);
  }

  @Put('contracts/:contractId')
  @RequireCapabilities(...WRITE)
  @ApiOperation({ summary: 'Edita contrato e entregas' })
  updateContract(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('contractId', UUID) contractId: string,
    @Body() body: unknown,
  ) {
    return this.influencers.updateContract(actor, contractId, body);
  }

  @Post(':id/payouts')
  @RequireCapabilities(...WRITE)
  @ApiOperation({ summary: 'Registra comissão a pagar' })
  createPayout(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.influencers.createPayout(actor, id, body);
  }

  @Post('payouts/:payoutId/pay')
  @RequireCapabilities(...WRITE)
  @ApiOperation({ summary: 'Marca comissão como paga' })
  payPayout(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('payoutId', UUID) payoutId: string,
    @Body() body: unknown,
  ) {
    return this.influencers.payPayout(actor, payoutId, body);
  }

  @Post(':id/emails')
  @RequireCapabilities(...WRITE)
  @ApiOperation({ summary: 'Envia e-mail ao influenciador pela plataforma (Resend)' })
  sendEmail(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.influencers.sendEmail(actor, id, body);
  }
}
