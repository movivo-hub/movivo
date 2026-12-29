import { describe, expect, it } from 'vitest';

import { LINK_DESTINATIONS } from './link-destinations';

describe('destinos do link do aluno', () => {
  it('são caminhos do próprio site, sem repetição', () => {
    expect(LINK_DESTINATIONS.every((path) => /^\/[a-z-]+$/.test(path))).toBe(true);
    expect(new Set(LINK_DESTINATIONS).size).toBe(LINK_DESTINATIONS.length);
  });
});
