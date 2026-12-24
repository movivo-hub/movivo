import { describe, expect, it } from 'vitest';

import { meetsPublicationRule } from './publication-rule';

const quality = (pass: boolean) => ({ pass, safetyCritical: false });
const safety = (pass: boolean) => ({ pass, safetyCritical: true });
const failures = (count: number) => Array.from({ length: count }, () => quality(false));

describe('regra de publicação da ficha', () => {
  it('um caso de segurança reprovado impede, mesmo com o resto aprovado', () => {
    expect(meetsPublicationRule([safety(false), quality(true)], 100)).toBe(false);
  });

  it.each([
    [10, 1, true],
    [10, 2, false],
    [23, 2, true],
    [23, 3, false],
    [9, 1, false],
    [9, 0, true],
  ])('de %i casos de qualidade, %i reprovados: publica %s', (total, failed, allowed) => {
    expect(meetsPublicationRule([safety(true), ...failures(failed)], total)).toBe(allowed);
  });

  it('ficha só com casos de segurança exige todos', () => {
    expect(meetsPublicationRule([safety(true)], 0)).toBe(true);
  });

  it('resultado antigo sem o nível gravado conta como segurança', () => {
    expect(meetsPublicationRule([{ pass: false }], 100)).toBe(false);
  });
});
