import { describe, expect, it } from 'vitest';

import type { StudentProfile } from '@movivo/shared';

import { venuePlace, withVenues } from './training-venue';

const profile = {
  modalities: [
    { modality: 'STRENGTH', level: 'INTERMEDIATE', venue: 'FULL_GYM', wantsToStart: false },
    { modality: 'RUNNING', level: 'BEGINNER', wantsToStart: true },
  ],
  venues: ['FULL_GYM', 'OUTDOOR'],
} as unknown as StudentProfile;

describe('local de treino que o aluno troca pelo chat', () => {
  it('muda só a modalidade pedida e deixa a lista de locais coerente', () => {
    const moved = withVenues(profile, [{ modality: 'STRENGTH', venue: 'HOME' }]);
    expect(moved.modalities.map((m) => m.venue)).toEqual(['HOME', 'OUTDOOR']);
    expect(moved.venues).toEqual(['HOME', 'OUTDOOR']);
    expect(profile.modalities[0]?.venue).toBe('FULL_GYM');
  });

  it('o local vira texto para o aluno', () => {
    expect(venuePlace('HOME')).toBe('em casa');
    expect(venuePlace('CONDO_GYM')).toBe('na academia do condomínio');
  });
});
