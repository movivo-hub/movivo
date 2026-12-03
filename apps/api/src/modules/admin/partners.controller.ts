import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import 'multer';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  ControlCenterCapability as Capability,
  MAX_COMPANY_DOCUMENT_BYTES,
  partnerDistributionResponseSchema,
  partnerPersonInputSchema,
  replacePartnersSchema,
} from '@movivo/shared';

import { zodSchemaToOpenApi } from '../../core/swagger/zod-openapi.util';
import { RequireCapabilities } from '../auth/capabilities.decorator';
import { CapabilitiesGuard } from '../auth/capabilities.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AuthenticatedUser } from '../auth/jwt.strategy';
import { CurrentUser } from '../auth/roles.decorator';
import { PartnersService } from './partners.service';

const UUID = new ParseUUIDPipe({ version: '4' });
const READ = [Capability.PARTNERS_READ] as const;
const WRITE = [Capability.PARTNERS_READ, Capability.PARTNERS_WRITE] as const;

@ApiTags('Admin · Parceiros')
@ApiBearerAuth('access-token')
@Controller('control-center/partners')
@UseGuards(JwtAuthGuard, CapabilitiesGuard)
export class PartnersController {
  constructor(private readonly partners: PartnersService) {}

  @Get()
  @RequireCapabilities(...READ)
  @ApiOperation({
    summary: 'Painel de sócios',
    description:
      'Composição vigente, pessoas (com vesting e CPF mascarado), histórico, documentos e resultados de referência do simulador. Requer `PARTNERS_READ` (exclusiva do ADMIN).',
  })
  @ApiResponse({
    status: 200,
    description: 'Painel de sócios.',
    schema: zodSchemaToOpenApi(partnerDistributionResponseSchema),
  })
  @ApiResponse({ status: 403, description: 'Ator sem a capability PARTNERS_READ.' })
  distribution() {
    return this.partners.distribution();
  }

  @Post()
  @RequireCapabilities(...WRITE)
  @ApiOperation({
    summary: 'Substitui a composição societária vigente',
    description:
      'A lista enviada substitui a vigente POR INTEIRO e precisa somar exatamente 10.000 pontos-base (100%). `mode: CHANGE` abre nova vigência; `CORRECTION` corrige a vigente no lugar.',
  })
  @ApiBody({ schema: zodSchemaToOpenApi(replacePartnersSchema) })
  @ApiResponse({ status: 200, description: 'Composição gravada.' })
  @ApiResponse({ status: 400, description: 'Soma diferente de 100% ou corpo fora do schema.' })
  @ApiResponse({ status: 403, description: 'Ator sem PARTNERS_READ + PARTNERS_WRITE.' })
  replace(@CurrentUser() actor: AuthenticatedUser, @Body() body: unknown) {
    return this.partners.replace(actor, body);
  }

  @Put('people/:id')
  @RequireCapabilities(...WRITE)
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Atualiza dados, contato, CPF e vesting de um sócio' })
  @ApiBody({ schema: zodSchemaToOpenApi(partnerPersonInputSchema) })
  updatePerson(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.partners.updatePerson(actor, id, body);
  }

  @Post('documents')
  @RequireCapabilities(...WRITE)
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Guarda um documento da empresa (arquivo cifrado)' })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_COMPANY_DOCUMENT_BYTES, files: 1, fields: 10 },
    }),
  )
  uploadDocument(
    @CurrentUser() actor: AuthenticatedUser,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: unknown,
  ) {
    return this.partners.uploadDocument(actor, file, body);
  }

  @Get('documents/:id/download')
  @RequireCapabilities(...READ)
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Baixa um documento (auditado)' })
  async downloadDocument(@CurrentUser() actor: AuthenticatedUser, @Param('id', UUID) id: string) {
    const file = await this.partners.downloadDocument(actor, id);
    const ascii = file.fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    return new StreamableFile(file.content, {
      type: file.mimeType,
      disposition: `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      length: file.content.byteLength,
    });
  }

  @Post('documents/:id/delete')
  @RequireCapabilities(...WRITE)
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Exclui um documento (o arquivo é apagado; o registro fica)' })
  deleteDocument(@CurrentUser() actor: AuthenticatedUser, @Param('id', UUID) id: string) {
    return this.partners.deleteDocument(actor, id);
  }
}
