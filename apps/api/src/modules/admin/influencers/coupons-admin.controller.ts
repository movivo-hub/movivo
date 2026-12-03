import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ControlCenterCapability as Capability } from '@movivo/shared';

import { RequireCapabilities } from '../../auth/capabilities.decorator';
import { CapabilitiesGuard } from '../../auth/capabilities.guard';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import type { AuthenticatedUser } from '../../auth/jwt.strategy';
import { CurrentUser } from '../../auth/roles.decorator';
import { CouponsAdminService } from './coupons-admin.service';

@ApiTags('Admin · Cupons')
@ApiBearerAuth('access-token')
@Controller('control-center/marketing/coupons')
@UseGuards(JwtAuthGuard, CapabilitiesGuard)
export class CouponsAdminController {
  constructor(private readonly coupons: CouponsAdminService) {}

  @Get()
  @RequireCapabilities(Capability.MARKETING_READ)
  @ApiOperation({ summary: 'Lista todos os cupons (marca e influenciadores) com usos e receita' })
  list() {
    return this.coupons.list();
  }

  @Post()
  @RequireCapabilities(Capability.MARKETING_READ, Capability.MARKETING_WRITE)
  @ApiOperation({ summary: 'Cria cupom da marca ou de um influenciador' })
  create(@CurrentUser() actor: AuthenticatedUser, @Body() body: unknown) {
    return this.coupons.create(actor, body);
  }

  @Post(':id/activate')
  @RequireCapabilities(Capability.MARKETING_READ, Capability.MARKETING_WRITE)
  @ApiOperation({ summary: 'Ativa o cupom (volta a valer no checkout)' })
  activate(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.coupons.setActive(actor, id, true);
  }

  @Post(':id/deactivate')
  @RequireCapabilities(Capability.MARKETING_READ, Capability.MARKETING_WRITE)
  @ApiOperation({
    summary: 'Desativa o cupom',
    description:
      'Sai do checkout na hora. Quem aplicou e ainda não pagou perde o desconto ao pagar, com aviso na tela; quem já pagou mantém o preço contratado.',
  })
  deactivate(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.coupons.setActive(actor, id, false);
  }

  @Post(':id/delete')
  @RequireCapabilities(Capability.MARKETING_READ, Capability.MARKETING_WRITE)
  @ApiOperation({
    summary: 'Exclui o cupom',
    description:
      'Nunca usado: apagado. Com uso: marcado como excluído (some da lista e do checkout, o código fica livre, o histórico de vendas e comissões fica).',
  })
  remove(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.coupons.remove(actor, id);
  }

  @Put(':id')
  @RequireCapabilities(Capability.MARKETING_READ, Capability.MARKETING_WRITE)
  @ApiOperation({ summary: 'Edita cupom (inclusive ativar e desativar)' })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: unknown,
  ) {
    return this.coupons.update(actor, id, body);
  }
}
