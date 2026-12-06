import type { INestApplication } from '@nestjs/common';
import { SwaggerModule } from '@nestjs/swagger';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AppConfigService } from '../config';
import { setupSwagger } from './setup-swagger';

vi.mock('@nestjs/swagger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@nestjs/swagger')>();
  return {
    ...actual,
    SwaggerModule: { createDocument: vi.fn(() => ({})), setup: vi.fn() },
  };
});

const app = {} as INestApplication;
const configWith = (appEnv: string) =>
  ({ appEnv, globalPrefix: 'api/v1' }) as unknown as AppConfigService;

afterEach(() => {
  vi.clearAllMocks();
});

describe('setupSwagger', () => {
  it('publica a documentação em /docs no ambiente local', () => {
    expect(setupSwagger(app, configWith('local'))).toBe('docs');
    expect(SwaggerModule.setup).toHaveBeenCalledWith(
      'docs',
      app,
      {},
      expect.objectContaining({ customSiteTitle: 'MOVIVO API — Documentação' }),
    );
  });

  it.each(['production', 'staging', 'homologacao', ''])(
    'não publica nada fora do ambiente local (APP_ENV=%s)',
    (appEnv) => {
      expect(setupSwagger(app, configWith(appEnv))).toBeUndefined();
      expect(SwaggerModule.createDocument).not.toHaveBeenCalled();
      expect(SwaggerModule.setup).not.toHaveBeenCalled();
    },
  );
});
