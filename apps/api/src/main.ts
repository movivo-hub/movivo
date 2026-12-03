import 'reflect-metadata';

import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { APP_VERSION } from '@movivo/shared';
import cookieParser from 'cookie-parser';
import type { Express, Request, Response as ExpressResponse } from 'express';
import { Logger as PinoLogger } from 'nestjs-pino';

import { AppModule } from './app.module';
import { AppConfigService, getAppConfig, InvalidConfigurationError } from './core/config';
import { installPostgresDriverCrashGuard } from './core/process/driver-crash-guard';
import { McpOauthService } from './modules/mcp/mcp-oauth.service';
import { setupSwagger } from './core/swagger/setup-swagger';

export const DEFAULT_JSON_BODY_LIMIT = '2mb';
export const PHOTO_BODY_LIMIT = '6mb';

async function bootstrap(): Promise<void> {
  getAppConfig();

  const processLogger = new Logger('ProcessGuard');
  installPostgresDriverCrashGuard({
    error: (payload, message) => processLogger.error({ ...payload, msg: message }),
    fatal: (payload, message) => processLogger.fatal({ ...payload, msg: message }),
  });

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    rawBody: true,
  });

  app.useLogger(app.get(PinoLogger));

  app.useBodyParser('json', { limit: DEFAULT_JSON_BODY_LIMIT });
  app.useBodyParser('raw', { type: 'image/*', limit: PHOTO_BODY_LIMIT });
  app.useBodyParser('urlencoded', { extended: false, limit: '16kb' });
  const config = app.get(AppConfigService);

  app.setGlobalPrefix(config.globalPrefix);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
      disableErrorMessages: config.isProduction,
      validationError: { target: false, value: false },
    }),
  );

  app.enableCors({
    origin: [...config.corsOrigins],
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-correlation-id', 'x-request-id'],
    exposedHeaders: ['x-correlation-id'],
    maxAge: 600,
  });

  app.use(cookieParser());

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  const oauth = app.get(McpOauthService);
  const http = app.getHttpAdapter().getInstance() as Express;
  const discovery = (body: () => unknown) => (_req: Request, res: ExpressResponse) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json(body());
  };
  http.get(
    [
      '/.well-known/oauth-protected-resource',
      `/.well-known/oauth-protected-resource/${config.globalPrefix}/mcp`,
    ],
    discovery(() => oauth.protectedResourceMetadata()),
  );
  http.get(
    '/.well-known/oauth-authorization-server',
    discovery(() => oauth.authorizationServerMetadata()),
  );

  app.enableShutdownHooks();

  const swaggerPath = setupSwagger(app, config);

  await app.listen(config.httpPort, config.httpBindHost);

  const logger = new Logger('Bootstrap');
  logger.log(
    `MOVIVO API v${APP_VERSION} ouvindo em http://localhost:${config.httpPort}/${config.globalPrefix} ` +
      `(env=${config.appEnv}, tz=${config.timezone})`,
  );
  logger.log(`Health check: http://localhost:${config.httpPort}/${config.globalPrefix}/health`);
  if (swaggerPath) {
    logger.log(`Documentação da API (Swagger): http://localhost:${config.httpPort}/${swaggerPath}`);
  }
}

bootstrap().catch((error: unknown) => {
  if (error instanceof InvalidConfigurationError) {
    console.error(`\n[movivo-api] ${error.message}\n`);
    process.exit(1);
  }

  console.error('[movivo-api] falha fatal no bootstrap:', error);
  process.exit(1);
});
