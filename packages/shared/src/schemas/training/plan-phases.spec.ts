import { describe, expect, it } from 'vitest';

import type { PlanPhase } from './plan.schema';
import { phaseRows, phasesHint } from './plan-phases';

const phase = (name: string, weeks: number, over: Partial<PlanPhase> = {}): PlanPhase => ({
  name,
  focus: `Foco de ${name}`,
  weeks,
  endsWithDeload: false,
  ...over,
});

describe('phaseRows', () => {
  it('conta as semanas de cada fase em sequência', () => {
    const rows = phaseRows([
      phase('Base', 5),
      phase('Semana leve', 1, { mesocycle: 'DELOAD', endsWithDeload: true }),
      phase('Força', 4),
    ]);
    expect(rows.map((row) => row.weeks)).toEqual(['Semanas 1 a 5', 'Semana 6', 'Semanas 7 a 10']);
    expect(rows.map((row) => row.lightWeek)).toEqual([null, null, null]);
    expect(rows[0]).toMatchObject({ name: 'Base', focus: 'Foco de Base' });
  });

  it('explica o que muda só quando há mais de uma fase', () => {
    expect(phasesHint([phase('Base', 5)])).toBeUndefined();
    expect(phasesHint([phase('Base', 5), phase('Força', 4)])).toContain('O que muda em cada fase');
  });

  it('avisa qual é a semana mais leve quando a fase termina com recuperação', () => {
    const [first, second] = phaseRows([
      phase('Base', 4, { endsWithDeload: true }),
      phase('Volume', 6, { endsWithDeload: true }),
    ]);
    expect(first?.lightWeek).toContain('A semana 4 é mais leve');
    expect(second?.lightWeek).toContain('A semana 10 é mais leve');
  });
});
