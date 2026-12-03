import { Global, Module, type OnApplicationShutdown } from '@nestjs/common';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';

import { AppConfigService } from '../config';
import { postgresTls } from './postgres-tls';
import { DRIZZLE, POSTGRES_CLIENT } from './database.constants';
import { DatabaseHealthService } from './database-health.service';
import { AttendanceService } from './attendance.service';
import { ConversationMediaStorage } from './conversation-media-storage.service';
import { HealthCipherService } from './health-cipher.service';
import { HealthConsentService } from './health-consent.service';
import { TenantDatabase } from './tenant-database.service';
import { AccessLinkService } from './access-link.service';

export type DrizzleClient = PostgresJsDatabase<Record<string, never>>;

export function createPostgresClient(config: AppConfigService): Sql {
  const database = config.database;

  return postgres({
    host: database.host,
    port: database.port,
    database: database.database,
    username: database.user,
    password: database.password,
    ssl: postgresTls(database.host, database.ssl, database.sslCa),
    max: database.poolMax,
    connect_timeout: database.connectTimeoutSeconds,
    prepare: false,
    connection: { application_name: 'movivo-api' },
    onnotice: () => undefined,
  });
}

@Global()
@Module({
  providers: [
    {
      provide: POSTGRES_CLIENT,
      inject: [AppConfigService],
      useFactory: createPostgresClient,
    },
    {
      provide: DRIZZLE,
      inject: [POSTGRES_CLIENT],
      useFactory: (sql: Sql): DrizzleClient => drizzle(sql),
    },
    DatabaseHealthService,
    TenantDatabase,
    AccessLinkService,
    HealthCipherService,
    HealthConsentService,
    AttendanceService,
    ConversationMediaStorage,
  ],
  exports: [
    DRIZZLE,
    POSTGRES_CLIENT,
    DatabaseHealthService,
    TenantDatabase,
    AccessLinkService,
    HealthCipherService,
    HealthConsentService,
    AttendanceService,
    ConversationMediaStorage,
  ],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(private readonly health: DatabaseHealthService) {}

  async onApplicationShutdown(): Promise<void> {
    await this.health.close();
  }
}
