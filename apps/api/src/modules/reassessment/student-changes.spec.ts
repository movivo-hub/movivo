import { describe, expect, it } from 'vitest';

import type { FoodOperation } from '../conversation/record-update-task';
import { reassessmentAnswers } from './reassessment-answers.fixture';
import { changesWritten, NO_STUDENT_CHANGES } from './student-changes';

const restriction = (kind: 'VEGAN' | 'LACTOSE_FREE' | 'GLUTEN_FREE' | 'OTHER'): FoodOperation => ({
  type: 'DIETARY_RESTRICTION',
  restriction: kind,
  description: null,
});
const allergy = (allergen: string): FoodOperation => ({
  type: 'FOOD_ALLERGY',
  allergen,
  severity: 'ALLERGY',
});
const dislikes = (food: string): FoodOperation => ({
  type: 'FOOD_PREFERENCE',
  food,
  value: 'DISLIKES',
});
const nutrition = (newRestrictions: string, difficulties = '') => ({
  nutrition: { newRestrictions, difficulties },
});

describe('changesWritten', () => {
  it('sem resposta do aluno nada muda no cadastro', () => {
    expect(changesWritten(null, { goal: 'FAT_LOSS', food: [allergy('camarão')] })).toEqual(
      NO_STUDENT_CHANGES,
    );
  });

  it('o objetivo só muda quando ele disse que mudou', () => {
    const changes = { goal: 'FAT_LOSS' as const, food: [] };
    expect(changesWritten(reassessmentAnswers(), changes).goal).toBeNull();
    expect(
      changesWritten(
        reassessmentAnswers({ goals: { stillTheSame: false, notes: 'Quero emagrecer' } }),
        changes,
      ).goal,
    ).toBe('FAT_LOSS');
  });

  it('restrição, alergia e aversão entram só quando estão escritas em algum campo', () => {
    const answers = reassessmentAnswers({
      ...nutrition('Virei vegana e descobri intolerância à lactose', 'Enjoei de peixe'),
      health: { newPainOrInjury: false, newCondition: true, notes: 'Alergia a camarão' },
    });
    const written = [
      restriction('VEGAN'),
      restriction('LACTOSE_FREE'),
      allergy('camarão'),
      dislikes('peixe'),
    ];
    const invented = [restriction('GLUTEN_FREE'), allergy('amendoim'), dislikes('brócolis')];
    expect(changesWritten(answers, { goal: null, food: [...written, ...invented] }).food).toEqual(
      written,
    );
  });

  it('restrição fora da lista vale quando ele escreveu algo', () => {
    const food = [restriction('OTHER')];
    expect(
      changesWritten(reassessmentAnswers(nutrition('Jejum religioso')), { goal: null, food }).food,
    ).toEqual(food);
    expect(changesWritten(reassessmentAnswers(), { goal: null, food }).food).toEqual([]);
  });
});
