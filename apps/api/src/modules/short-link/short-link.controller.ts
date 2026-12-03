import { Controller, Get, GoneException, Param, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';

import { ShortLinkService } from './short-link.service';

const CODE_PATTERN = /^[A-Za-z0-9]{24}$/;

@ApiTags('Link Curto')
@Controller('short-links')
@UseGuards(ThrottlerGuard)
export class ShortLinkController {
  constructor(private readonly shortLinks: ShortLinkService) {}

  @Get(':code')
  @ApiOperation({
    summary: 'Resolve um código curto para a URL de destino (uso interno)',
    description:
      'Endpoint interno — não é roteável publicamente. Chamado server-side por rotas do `apps/web` (ex.: `/check-in/[code]`) que fazem o 302 real para o navegador do aluno.',
  })
  @ApiParam({ name: 'code', description: 'Código alfanumérico de 24 caracteres.' })
  @ApiResponse({ status: 200, description: 'URL de destino.' })
  @ApiResponse({ status: 410, description: 'Código inválido, inexistente ou expirado.' })
  async resolve(@Param('code') code: string): Promise<{ url: string }> {
    if (!CODE_PATTERN.test(code)) throw new GoneException('Link inválido ou expirado.');
    const target = await this.shortLinks.resolve(code);
    if (!target) throw new GoneException('Link inválido ou expirado.');
    return { url: target };
  }
}
