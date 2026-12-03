import { describe, expect, it } from 'vitest';

import { safeNextPath } from '@/lib/safe-next-path';

describe('volta depois do login', () => {
  it('aceita só caminhos do painel', () => {
    expect(safeNextPath('/dashboard/conectar?pedido=abc_DEF-123')).toBe(
      '/dashboard/conectar?pedido=abc_DEF-123',
    );
    expect(safeNextPath('/dashboard')).toBe('/dashboard');
  });

  it('recusa outro site e truques de caminho', () => {
    for (const value of [
      'https://evil.test',
      '//evil.test',
      '/dashboardx',
      '/entrar',
      '/dashboard/../x?y',
      null,
      undefined,
    ]) {
      expect(safeNextPath(value)).toBe('/dashboard');
    }
  });
});
