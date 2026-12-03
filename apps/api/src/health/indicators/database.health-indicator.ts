import { Injectable } from '@nestjs/common';
import { HealthIndicatorService, type HealthIndicatorResult } from '@nestjs/terminus';

import { DatabaseHealthService } from '../../core/database';

@Injectable()
export class DatabaseHealthIndicator {
  constructor(
    private readonly indicator: HealthIndicatorService,
    private readonly database: DatabaseHealthService,
  ) {}

  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    const session = this.indicator.check(key);
    try {
      const probe = await this.database.ping();
      return session.up({
        latencyMs: probe.latencyMs,
        host: probe.host,
        port: probe.port,
        database: probe.database,
        user: probe.user,
        via: 'pgbouncer',
        preparedStatements: probe.preparedStatements,
      });
    } catch (error) {
      return session.down({
        message: error instanceof Error ? error.message : 'falha desconhecida no Postgres',
      });
    }
  }
}
