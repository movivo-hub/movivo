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
  ApiConsumes,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ControlCenterCapability as Capability, MAX_SOCIAL_MEDIA_BYTES } from '@movivo/shared';

import { RequireCapabilities } from '../auth/capabilities.decorator';
import { CapabilitiesGuard } from '../auth/capabilities.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AuthenticatedUser } from '../auth/jwt.strategy';
import { CurrentUser } from '../auth/roles.decorator';
import { SocialCalendarService } from './social-calendar.service';

const UUID = new ParseUUIDPipe({ version: '4' });
const READ = [Capability.MARKETING_READ] as const;
const WRITE = [Capability.MARKETING_READ, Capability.MARKETING_WRITE] as const;

@ApiTags('Admin · Calendário editorial')
@ApiBearerAuth('access-token')
@Controller('control-center/marketing/social')
@UseGuards(JwtAuthGuard, CapabilitiesGuard)
export class SocialCalendarController {
  constructor(private readonly social: SocialCalendarService) {}

  @Get()
  @RequireCapabilities(...READ)
  @ApiOperation({ summary: 'Calendário editorial: posts, perfis, números, mídia e equipe' })
  @ApiResponse({ status: 200, description: 'Calendário editorial.' })
  calendar() {
    return this.social.calendar();
  }

  @Post('posts')
  @RequireCapabilities(...WRITE)
  @ApiOperation({ summary: 'Cria um post (ou ideia)' })
  createPost(@CurrentUser() actor: AuthenticatedUser, @Body() body: unknown) {
    return this.social.createPost(actor, body);
  }

  @Put('posts/:id')
  @RequireCapabilities(...WRITE)
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Edita um post' })
  updatePost(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.social.updatePost(actor, id, body);
  }

  @Post('posts/:id/status')
  @RequireCapabilities(...WRITE)
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Muda a situação do post (ex.: marcar como publicado com os links)' })
  setStatus(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.social.setStatus(actor, id, body);
  }

  @Post('posts/:id/delete')
  @RequireCapabilities(...WRITE)
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Exclui um post' })
  deletePost(@CurrentUser() actor: AuthenticatedUser, @Param('id', UUID) id: string) {
    return this.social.deletePost(actor, id);
  }

  @Post('profiles')
  @RequireCapabilities(...WRITE)
  @ApiOperation({ summary: 'Cadastra uma rede nova (Threads, Telegram...)' })
  createNetwork(@CurrentUser() actor: AuthenticatedUser, @Body() body: unknown) {
    return this.social.createNetwork(actor, body);
  }

  @Post('profiles/:network/archive')
  @RequireCapabilities(...WRITE)
  @ApiParam({ name: 'network' })
  @ApiOperation({ summary: 'Remove uma rede da tela (posts antigos mantêm nome e logo)' })
  archiveNetwork(@CurrentUser() actor: AuthenticatedUser, @Param('network') network: string) {
    return this.social.archiveNetwork(actor, network);
  }

  @Put('profiles/:network')
  @RequireCapabilities(...WRITE)
  @ApiParam({ name: 'network' })
  @ApiOperation({ summary: 'Atualiza nome, logo, limite, @, link e notas de uma rede' })
  updateProfile(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('network') network: string,
    @Body() body: unknown,
  ) {
    return this.social.updateProfile(actor, network, body);
  }

  @Post('metrics')
  @RequireCapabilities(...WRITE)
  @ApiOperation({ summary: 'Registra seguidores, alcance e interações de uma rede no mês' })
  upsertMetric(@CurrentUser() actor: AuthenticatedUser, @Body() body: unknown) {
    return this.social.upsertMetric(actor, body);
  }

  @Post('media')
  @RequireCapabilities(...WRITE)
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Guarda uma imagem, vídeo curto ou PDF na biblioteca' })
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_SOCIAL_MEDIA_BYTES, files: 1, fields: 4 } }),
  )
  uploadMedia(
    @CurrentUser() actor: AuthenticatedUser,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: unknown,
  ) {
    return this.social.uploadMedia(actor, file, body);
  }

  @Get('media/:id/file')
  @RequireCapabilities(...READ)
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Arquivo de uma mídia da biblioteca' })
  async mediaFile(@Param('id', UUID) id: string) {
    const file = await this.social.mediaFile(id);
    const ascii = file.fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    return new StreamableFile(file.content, {
      type: file.mimeType,
      disposition: `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      length: file.content.byteLength,
    });
  }

  @Post('media/:id/delete')
  @RequireCapabilities(...WRITE)
  @ApiParam({ name: 'id' })
  @ApiOperation({ summary: 'Exclui uma mídia da biblioteca (sai dos posts que a usavam)' })
  deleteMedia(@CurrentUser() actor: AuthenticatedUser, @Param('id', UUID) id: string) {
    return this.social.deleteMedia(actor, id);
  }

  @Post('ai/suggest')
  @RequireCapabilities(...WRITE)
  @ApiOperation({ summary: 'Sugestão da IA: legenda e hashtags, ou ideias de pauta' })
  suggest(@Body() body: unknown) {
    return this.social.suggest(body);
  }
}
