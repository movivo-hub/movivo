import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeController, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ControlCenterCapability as Capability } from '@movivo/shared';
import type { Response } from 'express';

import { RequireCapabilities } from '../auth/capabilities.decorator';
import { CapabilitiesGuard } from '../auth/capabilities.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AuthenticatedUser } from '../auth/jwt.strategy';
import { CurrentUser } from '../auth/roles.decorator';
import { RequireStepUp } from '../auth/step-up.guard';
import { McpOauthService, OAuthError } from './mcp-oauth.service';
import { McpServerService } from './mcp-server.service';

const MARKETING_READ = [Capability.MARKETING_READ] as const;
const MARKETING_WRITE = [Capability.MARKETING_READ, Capability.MARKETING_WRITE] as const;

function oauthFailure(res: Response, error: unknown) {
  if (error instanceof OAuthError) {
    res.status(error.status).setHeader('Cache-Control', 'no-store');
    return res.json({ error: error.error, error_description: error.description });
  }
  throw error;
}

@ApiExcludeController()
@Controller('mcp')
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 120, ttl: 60_000 } })
export class McpController {
  constructor(
    private readonly oauth: McpOauthService,
    private readonly server: McpServerService,
  ) {}

  @Post()
  async message(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: unknown,
    @Res() res: Response,
  ) {
    const principal = await this.oauth.principal(authorization);
    if (!principal) {
      res.setHeader(
        'WWW-Authenticate',
        `Bearer resource_metadata="${this.oauth.resourceMetadataUrl}"${authorization ? ', error="invalid_token"' : ''}`,
      );
      return res
        .status(401)
        .json({ error: 'invalid_token', error_description: 'Conecte de novo.' });
    }
    const result = await this.server.handle(body, principal);
    if (result === null) return res.status(202).end();
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(result);
  }

  @Get()
  stream(@Res() res: Response) {
    res.setHeader('Allow', 'POST');
    return res.status(405).end();
  }

  @Delete()
  end(@Res() res: Response) {
    res.setHeader('Allow', 'POST');
    return res.status(405).end();
  }
}

@ApiExcludeController()
@Controller('oauth')
@UseGuards(ThrottlerGuard)
export class McpOauthController {
  constructor(private readonly oauth: McpOauthService) {}

  @Post('register')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async register(@Body() body: unknown, @Res() res: Response) {
    try {
      return res
        .status(201)
        .setHeader('Cache-Control', 'no-store')
        .json(await this.oauth.register(body));
    } catch (error) {
      return oauthFailure(res, error);
    }
  }

  @Get('authorize')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async authorize(@Query() query: Record<string, unknown>, @Res() res: Response) {
    try {
      return res.redirect(302, await this.oauth.authorize(query));
    } catch (error) {
      return oauthFailure(res, error);
    }
  }

  @Post('token')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async token(
    @Body() body: Record<string, unknown> | undefined,
    @Headers('authorization') basic: string | undefined,
    @Res() res: Response,
  ) {
    try {
      const result = await this.oauth.token(body ?? {}, basic);
      return res.status(200).setHeader('Cache-Control', 'no-store').json(result);
    } catch (error) {
      return oauthFailure(res, error);
    }
  }

  @Post('revoke')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  revoke(@Body() body: Record<string, unknown> | undefined) {
    return this.oauth.revokeToken(body ?? {});
  }
}

@ApiTags('Admin · Calendário editorial')
@ApiBearerAuth('access-token')
@Controller('control-center/connector')
@UseGuards(JwtAuthGuard, CapabilitiesGuard)
export class ConnectorPanelController {
  constructor(private readonly oauth: McpOauthService) {}

  @Get()
  @RequireCapabilities(...MARKETING_READ)
  @ApiOperation({ summary: 'Endereço do conector e conexões ativas' })
  info(@CurrentUser() actor: AuthenticatedUser) {
    return this.oauth.info(actor);
  }

  @Get('requests/:id')
  @RequireCapabilities(...MARKETING_WRITE)
  @ApiOperation({ summary: 'Pedido de conexão (tela de consentimento)' })
  request(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.oauth.consentInfo(actor, id);
  }

  @Post('consent')
  @HttpCode(200)
  @RequireCapabilities(...MARKETING_WRITE)
  @RequireStepUp()
  @ApiOperation({ summary: 'Aprova ou recusa a conexão (pede reconfirmação de identidade)' })
  consent(@CurrentUser() actor: AuthenticatedUser, @Body() body: unknown) {
    return this.oauth.consent(actor, body);
  }

  @Post('grants/:id/revoke')
  @HttpCode(200)
  @RequireCapabilities(...MARKETING_WRITE)
  @ApiOperation({ summary: 'Desfaz uma conexão (o app perde o acesso na hora)' })
  revoke(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.oauth.revokeGrant(actor, id);
  }
}
