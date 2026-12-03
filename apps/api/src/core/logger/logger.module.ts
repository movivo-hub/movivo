import { randomUUID } from 'node:crypto';

import { Global, Module, RequestMethod } from '@nestjs/common';
import { LoggerModule as PinoLoggerModule } from 'nestjs-pino';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { AppConfigService } from '../config';
import { REDACT_PATHS, REDACTED, redactObject, redactPii } from './redaction.util';

export const CORRELATION_ID_HEADER = 'x-correlation-id';
const REQUEST_ID_HEADER = 'x-request-id';

function headerValue(request: IncomingMessage, name: string): string | undefined {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

@Global()
@Module({
  imports: [
    PinoLoggerModule.forRootAsync({
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        forRoutes: [{ path: '{*path}', method: RequestMethod.ALL }],
        pinoHttp: {
          level: config.logLevel,
          transport: config.isProduction
            ? undefined
            : {
                target: 'pino-pretty',
                options: { singleLine: true, translateTime: 'SYS:HH:MM:ss' },
              },
          base: { service: 'movivo-api', env: config.appEnv },
          redact: { paths: [...REDACT_PATHS], censor: REDACTED },
          formatters: {
            log: (record: Record<string, unknown>) =>
              redactObject(record) as Record<string, unknown>,
          },
          hooks: {
            logMethod(args, method) {
              method.apply(this, args.map((arg) => redactObject(arg)) as typeof args);
            },
          },
          genReqId: (request: IncomingMessage, response: ServerResponse): string => {
            const incoming =
              headerValue(request, CORRELATION_ID_HEADER) ??
              headerValue(request, REQUEST_ID_HEADER);
            const correlationId =
              incoming && /^[\w.:-]{1,128}$/.test(incoming) ? incoming : randomUUID();
            response.setHeader(CORRELATION_ID_HEADER, correlationId);
            return correlationId;
          },
          customProps: (request: IncomingMessage) => ({
            correlationId: (request as IncomingMessage & { id?: string }).id,
          }),
          serializers: {
            req: (request: { id: unknown; method: string; url: string }) => {
              const [rawPath = '', rawQuery] = request.url.split('?');
              const queryKeys = rawQuery
                ? [...new URLSearchParams(rawQuery).keys()].sort()
                : undefined;
              return {
                id: request.id,
                method: request.method,
                path: redactPii(decodeURIComponent(rawPath)),
                ...(queryKeys?.length ? { queryKeys } : {}),
              };
            },
            res: (response: { statusCode: number }) => ({ statusCode: response.statusCode }),
          },
          autoLogging: {
            ignore: (request: IncomingMessage) => request.url?.endsWith('/health') === true,
          },
        },
      }),
    }),
  ],
  exports: [PinoLoggerModule],
})
export class LoggerModule {}
