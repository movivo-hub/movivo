import type { CycleReassessmentAnswers } from '@movivo/shared';

export const reassessmentAnswers = (
  over: Partial<CycleReassessmentAnswers> = {},
): CycleReassessmentAnswers => ({
  measurements: [],
  phase: {
    overall: 4,
    trainingLoad: 'ADEQUATE',
    foodPlanFit: 3,
    energy: 3,
    sleep: 3,
    stress: 3,
    recovery: 3,
  },
  whatWorked: '',
  whatDidNot: '',
  routine: {
    changed: false,
    daysPerWeek: null,
    sessionMinutes: null,
    notes: '',
    weekdays: [],
    slot: null,
  },
  goals: { stillTheSame: true, notes: '' },
  health: { newPainOrInjury: false, newCondition: false, notes: '' },
  nutrition: { difficulties: '', newRestrictions: '' },
  freeText: '',
  ...over,
});
