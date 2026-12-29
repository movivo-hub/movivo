import { describe, expect, it } from 'vitest';

import { alreadyInSlot, isSlotOnlyChange, planInstruction, slotLabel } from './routine-change';

const current = {
  windows: [
    { weekday: 'MON' as const, slot: 'MORNING' as const, maxMinutes: 60 },
    { weekday: 'WED' as const, slot: 'MORNING' as const, maxMinutes: 60 },
    { weekday: 'FRI' as const, slot: 'MORNING' as const, maxMinutes: 60 },
  ],
  maxSessionsPerWeek: 3,
};

const routine = {
  weekdays: [],
  sessionMinutes: null,
  daysPerWeek: null,
  slot: 'EVENING' as const,
  addModality: null,
  removeModalities: [],
  goal: null,
  venues: [],
  training: null,
  instruction: 'Treinos no período da noite.',
};

describe('mudança de rotina só de período', () => {
  it('"de noite" só troca o período: não refaz o protocolo', () => {
    expect(isSlotOnlyChange(routine, current)).toBe(true);
    expect(
      isSlotOnlyChange(
        { ...routine, weekdays: ['FRI', 'MON', 'WED'], sessionMinutes: 60, daysPerWeek: 3 },
        current,
      ),
    ).toBe(true);
  });

  it('mudar dias, tempo, quantidade, modalidade, objetivo ou local continua refazendo o protocolo', () => {
    expect(isSlotOnlyChange({ ...routine, weekdays: ['MON', 'WED'] }, current)).toBe(false);
    expect(isSlotOnlyChange({ ...routine, weekdays: ['MON', 'WED', 'SAT'] }, current)).toBe(false);
    expect(isSlotOnlyChange({ ...routine, sessionMinutes: 45 }, current)).toBe(false);
    expect(isSlotOnlyChange({ ...routine, daysPerWeek: 4 }, current)).toBe(false);
    expect(
      isSlotOnlyChange(
        { ...routine, addModality: { modality: 'RUNNING', level: 'BEGINNER' } },
        current,
      ),
    ).toBe(false);
    expect(isSlotOnlyChange({ ...routine, removeModalities: ['STRENGTH'] }, current)).toBe(false);
    expect(isSlotOnlyChange({ ...routine, training: 'divisão ABC' }, current)).toBe(false);
    expect(isSlotOnlyChange({ ...routine, goal: 'FAT_LOSS' }, current)).toBe(false);
    expect(
      isSlotOnlyChange({ ...routine, venues: [{ modality: 'STRENGTH', venue: 'HOME' }] }, current),
    ).toBe(false);
  });

  it('sem período novo ou sem rotina registrada não é troca de período', () => {
    expect(isSlotOnlyChange({ ...routine, slot: null }, current)).toBe(false);
    expect(isSlotOnlyChange(routine, null)).toBe(false);
  });

  it('reconhece o período que ele já tem em todos os dias', () => {
    expect(alreadyInSlot('MORNING', current)).toBe(true);
    expect(alreadyInSlot('EVENING', current)).toBe(false);
    expect(alreadyInSlot('MORNING', { ...current, windows: [] })).toBe(false);
    expect(alreadyInSlot('MORNING', null)).toBe(false);
  });

  it('quem monta o plano recebe também o que ele pediu para o treino em si, sem repetir', () => {
    expect(planInstruction(routine)).toBe('Treinos no período da noite.');
    expect(planInstruction({ ...routine, training: 'divisão ABC' })).toBe(
      'Treinos no período da noite. divisão ABC',
    );
    expect(
      planInstruction({
        ...routine,
        instruction: 'Montar em divisão ABC.',
        training: 'divisão ABC',
      }),
    ).toBe('Montar em divisão ABC.');
  });

  it('o período vira texto para o aluno', () => {
    expect(slotLabel('EVENING')).toBe('à noite');
    expect(slotLabel('MORNING')).toBe('de manhã');
    expect(slotLabel('AFTERNOON')).toBe('à tarde');
    expect(slotLabel('ANY')).toBe('no horário que for melhor no dia');
  });
});
