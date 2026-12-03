import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { movivoAssets } from './assets';

function registeredPaths(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (value && typeof value === 'object') return Object.values(value).flatMap(registeredPaths);
  return [];
}

describe('registro de assets', () => {
  it('todo caminho registrado existe em public/ (nada aponta para 404)', () => {
    const paths = registeredPaths(movivoAssets);
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      expect(existsSync(join(process.cwd(), 'public', path)), path).toBe(true);
    }
  });

  it('cada modalidade tem a própria foto', () => {
    const { strength, running, hyrox, hybrid } = movivoAssets.photos;
    expect(new Set([strength, running, hyrox, hybrid]).size).toBe(4);
  });
});
