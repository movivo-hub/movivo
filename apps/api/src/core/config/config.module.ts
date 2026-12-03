import { Global, Logger, Module } from '@nestjs/common';

import { AppConfigService } from './app-config.service';
import { type AppConfig, envSchema, formatEnvError } from './env.schema';
import { loadEnv } from './load-env';
import { FileSecretError } from './resolve-file-secrets';

export class InvalidConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidConfigurationError';
  }
}

export function buildAppConfig(
  processEnv: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd(),
): AppConfig {
  const logger = new Logger('ConfigModule');

  let loaded: ReturnType<typeof loadEnv>;
  try {
    loaded = loadEnv(processEnv, cwd);
  } catch (error) {
    if (error instanceof FileSecretError) {
      throw new InvalidConfigurationError(
        `Falha ao resolver segredo de arquivo.\n  · ${error.message}`,
      );
    }
    throw error;
  }

  for (const warning of loaded.warnings) logger.warn(warning.message);

  const result = envSchema.safeParse(loaded.env);
  if (!result.success) {
    throw new InvalidConfigurationError(formatEnvError(result.error));
  }
  return result.data;
}

let cached: AppConfig | undefined;

export function getAppConfig(): AppConfig {
  cached ??= buildAppConfig();
  return cached;
}

@Global()
@Module({
  providers: [
    {
      provide: AppConfigService,
      useFactory: (): AppConfigService => new AppConfigService(getAppConfig()),
    },
  ],
  exports: [AppConfigService],
})
export class ConfigModule {}
