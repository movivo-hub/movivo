import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { Sql } from 'postgres';

import { AppConfigService } from '../config';
import { POSTGRES_CLIENT } from './database.constants';

export interface DatabaseProbeResult {
  readonly ok: true;
  readonly latencyMs: number;
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly database: string;
  readonly preparedStatements: false;
}

@Injectable()
export class DatabaseHealthService implements OnModuleInit {
  private readonly logger = new Logger(DatabaseHealthService.name);

  constructor(
    @Inject(POSTGRES_CLIENT) private readonly sql: Sql,
    private readonly config: AppConfigService,
  ) {}

  async onModuleInit(): Promise<void> {
    const probe = await this.ping();
    const { host, port, user, database } = this.config.database;
    this.logger.log(
      `Postgres conectado via PgBouncer ${host}:${port} db=${database} user=${user} ` +
        `prepare=false latency=${probe.latencyMs}ms`,
    );
  }

  async ping(): Promise<DatabaseProbeResult> {
    const startedAt = process.hrtime.bigint();
    await this.sql`SELECT 1 AS ok`;
    const latencyMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;

    const { host, port, user, database } = this.config.database;
    return {
      ok: true,
      latencyMs: Math.round(latencyMs * 100) / 100,
      host,
      port,
      user,
      database,
      preparedStatements: false,
    };
  }

  async close(): Promise<void> {
    await this.sql.end({ timeout: 5 });
    this.logger.log('Pool do Postgres encerrado.');
  }
}
