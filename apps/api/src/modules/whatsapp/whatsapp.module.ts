import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { PinoLogger } from 'nestjs-pino';

import type { Redis } from 'ioredis';

import { AppConfigService } from '../../core/config';
import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../core/redis';
import { JobsModule } from '../jobs/jobs.module';
import { EVOLUTION_TRANSPORT, EvolutionHttpTransport } from './evolution-transport';
import { EvolutionInboundEdge } from './inbound/evolution-inbound.edge';
import { WHATSAPP_INBOUND_EDGES, type WhatsappInboundEdges } from './inbound/whatsapp-inbound-edge';
import { StudentMessageQueue } from './student-message-queue';
import { UserJobLock } from './user-job-lock';
import { WebhookController } from './webhook.controller';
import { WhatsappInboundService } from './whatsapp-inbound.service';
import { apiSentKey, WhatsappMirrorService } from './whatsapp-mirror.service';
import { WhatsappMirrorWorker } from './whatsapp-mirror.worker';
import { WhatsappOutboundWorker } from './whatsapp-outbound.worker';
import { type WhatsappTransport, WHATSAPP_TRANSPORT } from './whatsapp-transport';
import { WhatsappSandbox } from './whatsapp-sandbox';
import { WHATSAPP_SANDBOX, WhatsappSandboxController } from './whatsapp-sandbox.controller';

function evolutionWebhookUrl(config: AppConfigService): string {
  const base = config.apiPublicUrl.replace(/\/+$/, '');
  const prefix = config.globalPrefix.replace(/^\/+|\/+$/g, '');
  return `${base}/${prefix}/webhook/whatsapp/evolution`;
}

@Module({
  imports: [JobsModule, ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 120 }] })],
  controllers: [WebhookController, WhatsappSandboxController],
  providers: [
    {
      provide: WHATSAPP_SANDBOX,
      inject: [AppConfigService, REDIS_CLIENT, REDIS_KEY_BUILDER],
      useFactory: (config: AppConfigService, redis: Redis, keys: RedisKeyBuilder) => {
        const prefix = config.whatsappSandboxPrefix;
        return prefix ? new WhatsappSandbox(prefix, redis, keys) : null;
      },
    },
    {
      provide: EVOLUTION_TRANSPORT,
      inject: [AppConfigService, PinoLogger, REDIS_CLIENT, REDIS_KEY_BUILDER, WHATSAPP_SANDBOX],
      useFactory: (
        config: AppConfigService,
        logger: PinoLogger,
        redis: Redis,
        keys: RedisKeyBuilder,
        sandbox: WhatsappSandbox | null,
      ) =>
        new EvolutionHttpTransport(
          config.evolution.baseUrl,
          () => config.evolution.apiKey,
          logger,
          {
            url: evolutionWebhookUrl(config),
            get token() {
              return config.evolution.webhookToken;
            },
          },
          async (messageId) => {
            await redis.set(apiSentKey(keys, messageId), '1', 'EX', 3_600);
          },
          sandbox,
        ),
    },
    {
      provide: WHATSAPP_TRANSPORT,
      inject: [EVOLUTION_TRANSPORT],
      useFactory: (evolution: EvolutionHttpTransport): WhatsappTransport => evolution,
    },
    WhatsappOutboundWorker,
    WhatsappInboundService,
    WhatsappMirrorService,
    WhatsappMirrorWorker,
    {
      provide: EvolutionInboundEdge,
      inject: [AppConfigService, EVOLUTION_TRANSPORT, PinoLogger],
      useFactory: (
        config: AppConfigService,
        evolution: EvolutionHttpTransport,
        logger: PinoLogger,
      ) => new EvolutionInboundEdge(config, () => evolution.lastKnownInstanceName(), logger),
    },
    {
      provide: WHATSAPP_INBOUND_EDGES,
      inject: [EvolutionInboundEdge],
      useFactory: (evolution: EvolutionInboundEdge): WhatsappInboundEdges => ({
        EVOLUTION: evolution,
      }),
    },
    StudentMessageQueue,
    UserJobLock,
  ],
  exports: [StudentMessageQueue, UserJobLock, EVOLUTION_TRANSPORT],
})
export class WhatsappModule {}
