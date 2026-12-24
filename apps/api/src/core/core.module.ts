import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';

import { AttendanceRulesModule } from './attendance-rules/attendance-rules.module';
import { AudioModule } from './audio/audio.module';
import { BehaviorFlagsModule } from './behavior-flags/behavior-flags.module';
import { ConfigModule } from './config';
import { DatabaseModule } from './database';
import { EventBusModule } from './event-bus/event-bus.module';
import { LoggerModule } from './logger';
import { KnowledgeModule } from './knowledge/knowledge.module';
import { RedisModule } from './redis';
import { TelemetryModule } from './telemetry/telemetry.module';
import { ZodExceptionFilter } from './validation/zod-exception.filter';

@Module({
  providers: [{ provide: APP_FILTER, useClass: ZodExceptionFilter }],
  imports: [
    ConfigModule,
    LoggerModule,
    DatabaseModule,
    RedisModule,
    TelemetryModule,
    EventBusModule,
    AttendanceRulesModule,
    KnowledgeModule,
    AudioModule,
    BehaviorFlagsModule,
  ],
  exports: [
    ConfigModule,
    LoggerModule,
    DatabaseModule,
    RedisModule,
    TelemetryModule,
    EventBusModule,
    AttendanceRulesModule,
    KnowledgeModule,
    AudioModule,
    BehaviorFlagsModule,
  ],
})
export class CoreModule {}
