import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { Redis } from 'ioredis';

import { AppConfigService } from '../config';
import { REDIS_CLIENT } from './redis.constants';

export interface RedisProbeResult {
  readonly ok: true;
  readonly latencyMs: number;
  readonly masterName: string;
  readonly master: string;
  readonly sentinels: readonly string[];
}

@Injectable()
export class RedisHealthService implements OnModuleInit {
  private readonly logger = new Logger(RedisHealthService.name);

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly config: AppConfigService,
  ) {}

  async onModuleInit(): Promise<void> {
    const probe = await this.ping();
    this.logger.log(
      `Redis conectado via Sentinel (master="${probe.masterName}" em ${probe.master}) ` +
        `latency=${probe.latencyMs}ms`,
    );
  }

  async ping(): Promise<RedisProbeResult> {
    const startedAt = process.hrtime.bigint();
    const pong = await this.redis.ping();
    const latencyMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;

    if (pong !== 'PONG') {
      throw new Error(`resposta inesperada do Redis ao PING: "${pong}"`);
    }

    const redisConfig = this.config.redis;

    return {
      ok: true,
      latencyMs: Math.round(latencyMs * 100) / 100,
      masterName: redisConfig.masterName,
      master: this.connectedPeer(),
      sentinels: redisConfig.sentinels.map((sentinel) => `${sentinel.host}:${sentinel.port}`),
    };
  }

  private connectedPeer(): string {
    const socket = (
      this.redis as unknown as { stream?: { remoteAddress?: string; remotePort?: number } }
    ).stream;
    if (!socket?.remoteAddress) return 'desconhecido';
    return `${socket.remoteAddress}:${socket.remotePort ?? 0}`;
  }

  async close(): Promise<void> {
    await this.redis.quit();
    this.logger.log('Conexão Redis encerrada.');
  }
}
