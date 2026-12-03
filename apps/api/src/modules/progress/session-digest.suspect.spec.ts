import { describe, expect, it } from 'vitest';

import { suspectLoads } from './session-digest';

describe('carga fora da curva (erro de digitação)', () => {
  it('30 → 102 → 35 kg: o 102 é suspeito', () => {
    expect(
      suspectLoads([
        { setNumber: 1, loadKg: 30 },
        { setNumber: 2, loadKg: 102 },
        { setNumber: 3, loadKg: 35 },
      ]),
    ).toEqual([{ setNumber: 2, loadKg: 102, typicalKg: 32.5 }]);
  });

  it('progressão normal não é suspeita', () => {
    expect(
      suspectLoads([
        { setNumber: 1, loadKg: 40 },
        { setNumber: 2, loadKg: 42.5 },
        { setNumber: 3, loadKg: 45 },
      ]),
    ).toEqual([]);
  });

  it('4 kg no meio de 40 kg também é suspeito; com menos de 3 séries não dá para dizer', () => {
    expect(
      suspectLoads([
        { setNumber: 1, loadKg: 40 },
        { setNumber: 2, loadKg: 4 },
        { setNumber: 3, loadKg: 42 },
      ]).map((s) => s.setNumber),
    ).toEqual([2]);
    expect(
      suspectLoads([
        { setNumber: 1, loadKg: 30 },
        { setNumber: 2, loadKg: 102 },
      ]),
    ).toEqual([]);
  });
});
