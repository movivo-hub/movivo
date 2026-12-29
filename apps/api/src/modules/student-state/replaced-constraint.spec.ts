import type { StudentConstraint } from '@movivo/shared';
import { describe, expect, it } from 'vitest';

import { replacedBy } from './replaced-constraint';

const week = (weekStart: string): StudentConstraint => ({
  kind: 'AVAILABILITY_OVERRIDE',
  weekStart,
  windows: [],
});
const availability: StudentConstraint = {
  kind: 'AVAILABILITY',
  windows: [{ weekday: 'MON', slot: 'ANY', maxMinutes: 60 }],
  variesWeekly: false,
  maxSessionsPerWeek: 1,
};
const restriction = (
  value: Extract<StudentConstraint, { kind: 'DIETARY_RESTRICTION' }>['restriction'],
  description?: string,
): StudentConstraint => ({
  kind: 'DIETARY_RESTRICTION',
  restriction: value,
  ...(description ? { description } : {}),
});

describe('replacedBy', () => {
  it('a disponibilidade nova substitui a anterior; a da semana, só a da mesma semana', () => {
    expect(replacedBy(availability, availability)).toBe(true);
    expect(replacedBy(week('2026-11-02'), availability)).toBe(false);
    expect(replacedBy(week('2026-11-02'), week('2026-11-02'))).toBe(true);
    expect(replacedBy(week('2026-11-02'), week('2026-11-09'))).toBe(false);
  });

  it('a mesma restrição alimentar contada de novo não vira uma segunda', () => {
    expect(replacedBy(restriction('LACTOSE_FREE'), restriction('LACTOSE_FREE'))).toBe(true);
    expect(replacedBy(restriction('LACTOSE_FREE'), restriction('GLUTEN_FREE'))).toBe(false);
    expect(replacedBy(restriction('OTHER', 'Sem açúcar'), restriction('OTHER', 'sem acucar'))).toBe(
      true,
    );
    expect(replacedBy(restriction('OTHER', 'Sem açúcar'), restriction('OTHER', 'sem sal'))).toBe(
      false,
    );
    expect(replacedBy(availability, restriction('VEGAN'))).toBe(false);
  });

  it('o que não é substituição convive com o que já existe', () => {
    const equipment: StudentConstraint = { kind: 'EQUIPMENT', available: ['halteres'] };
    expect(replacedBy(equipment, equipment)).toBe(false);
  });
});
