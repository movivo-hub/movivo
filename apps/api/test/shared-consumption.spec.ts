import { describe, expect, it } from 'vitest';

import {
  APP_VERSION,
  API_VERSION_PREFIX,
  SubscriptionStatus,
  paginationQuerySchema,
  subscriptionStatusSchema,
} from '@movivo/shared';

describe('consumo de @movivo/shared pelo backend', () => {
  it('expõe as constantes de contrato cross-app', () => {
    expect(APP_VERSION).toBe('0.1.0');
    expect(API_VERSION_PREFIX).toBe('api/v1');
  });

  it('expõe os enums de domínio usados por back e front', () => {
    expect(SubscriptionStatus.TRIALING).toBe('TRIALING');
  });

  it('expõe schemas Zod que validam de fato — fonte única do contrato', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(subscriptionStatusSchema.parse('ACTIVE')).toBe('ACTIVE');
    expect(() => subscriptionStatusSchema.parse('NAO_EXISTE')).toThrow();
  });
});
