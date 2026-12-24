import { describe, expect, it } from 'vitest';

import { ACCOMPANIES_RULE, CONSTITUTION, CONSTITUTION_V2, PROPOSES_RULE } from './constitution';

describe('constituição v2', () => {
  it('troca só a regra de quem executa, mantendo limites e formato', () => {
    expect(CONSTITUTION).toContain(PROPOSES_RULE);
    expect(CONSTITUTION_V2).not.toContain(PROPOSES_RULE);
    expect(CONSTITUTION_V2).toContain(ACCOMPANIES_RULE);
    expect(CONSTITUTION_V2.replace(ACCOMPANIES_RULE, PROPOSES_RULE)).toBe(CONSTITUTION);
  });

  it('continua proibindo afirmar ação que a ferramenta não confirmou', () => {
    expect(ACCOMPANIES_RULE).toMatch(/nunca diga que algo foi feito/);
  });
});
