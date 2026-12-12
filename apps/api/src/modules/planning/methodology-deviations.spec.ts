import { describe, expect, it } from 'vitest';

import type { Violation } from '../../core/agents/agent-task';
import { DEVIATION_NOTE_MAX_LENGTH, deviationNotes } from './methodology-deviations';

const advisory = (message: string): Violation => ({
  path: 'sessions',
  message,
  severity: 'ADVISORY',
});

describe('deviationNotes', () => {
  it('sem saída da metodologia não gera nota', () => {
    expect(deviationNotes([])).toEqual([]);
    expect(deviationNotes([advisory('  ')])).toEqual([]);
  });

  it('junta as mensagens sem repetir e fecha com ponto', () => {
    expect(
      deviationNotes([advisory('pouco volume.'), advisory('pouco volume'), advisory('sem longão')]),
    ).toEqual([
      'Fora da metodologia, por decisão dos especialistas (para auditoria): pouco volume; sem longão.',
    ]);
  });

  it('corta notas longas no limite', () => {
    const [note] = deviationNotes([advisory('x'.repeat(DEVIATION_NOTE_MAX_LENGTH))]);
    expect(note).toHaveLength(DEVIATION_NOTE_MAX_LENGTH);
    expect(note?.endsWith('…')).toBe(true);
  });
});
