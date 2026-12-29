import { describe, expect, it } from 'vitest';

import { planWeekSchema } from './training-day.schema';

describe('semana do plano na página do dia', () => {
  it('diz em que semana ele está e se ela é leve', () => {
    const week = { week: 4, weeks: 6, name: 'Base', focus: null, light: true };
    expect(planWeekSchema.parse(week)).toEqual(week);
    expect(planWeekSchema.safeParse({ ...week, week: 0 }).success).toBe(false);
  });
});
