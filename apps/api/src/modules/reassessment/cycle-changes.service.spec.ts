import { describe, expect, it, vi } from 'vitest';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import { CycleChangesService } from './cycle-changes.service';
import { reassessmentAnswers } from './reassessment-answers.fixture';
import { NO_STUDENT_CHANGES } from './student-changes';

const USER = 'e3f9286c-7372-4f53-8b25-401b2d161c14';
const NOW = new Date('2027-01-11T01:00:00Z');
const TODAY = '2027-01-10';
const FOOD = [{ type: 'FOOD_ALLERGY', allergen: 'camarão', severity: 'ALLERGY' } as const];
const NEW_ROUTINE = {
  ...reassessmentAnswers().routine,
  changed: true,
  weekdays: ['MON' as const, 'WED' as const],
};

function build({
  verdict = 'EXECUTE',
  goalChanged = true,
  recorded = ['não pode comer camarão'],
} = {}) {
  const { db, tx } = fakeTransaction();
  const commands = {
    recordConstraint: vi.fn().mockResolvedValue(undefined),
    changeGoal: vi.fn().mockResolvedValue(goalChanged),
  };
  const executor = {
    decideAndRun: vi.fn(async (_user, _task, _proposal, run: (t: unknown) => unknown) => {
      if (verdict === 'EXECUTE') await run(tx);
      return { verdict };
    }),
  };
  const records = { recordFood: vi.fn().mockResolvedValue(recorded) };
  const state = {
    read: vi.fn().mockResolvedValue({ slices: { identity: { timezone: 'America/Sao_Paulo' } } }),
  };
  const service = new CycleChangesService(
    db,
    state as never,
    executor as never,
    commands as never,
    records as never,
  );
  return { service, commands, executor, records, state };
}

describe('o que o aluno contou na reavaliação vira cadastro', () => {
  it('rotina, objetivo e alimentação são aplicados, no dia do aluno, e contados à equipe', async () => {
    const { service, commands, records } = build();
    const notes = await service.apply(USER, NEW_ROUTINE, { goal: 'FAT_LOSS', food: FOOD }, NOW);
    expect(commands.recordConstraint).toHaveBeenCalledWith(
      expect.anything(),
      USER,
      expect.objectContaining({ type: 'RECORD_CONSTRAINT' }),
      TODAY,
    );
    expect(commands.changeGoal).toHaveBeenCalledWith(expect.anything(), USER, 'FAT_LOSS', TODAY);
    expect(records.recordFood).toHaveBeenCalledWith(USER, FOOD, NOW);
    expect(notes).toEqual([
      expect.stringMatching(/^Objetivo atualizado pela reavaliação: \S/),
      'Cadastro atualizado pela reavaliação: não pode comer camarão.',
    ]);
  });

  it('rotina que muda só o tempo mantém os dias que ele já tinha', async () => {
    const { service, commands, state } = build();
    const windows = [{ weekday: 'TUE', slot: 'MORNING', maxMinutes: 60 }];
    state.read.mockResolvedValue({
      slices: {
        availability: [
          { kind: 'AVAILABILITY', windows, variesWeekly: false, maxSessionsPerWeek: 1 },
        ],
      },
    });
    await service.apply(
      USER,
      { ...NEW_ROUTINE, weekdays: [], sessionMinutes: 40 },
      NO_STUDENT_CHANGES,
      NOW,
    );
    expect(commands.recordConstraint.mock.calls[0]?.[2]).toMatchObject({
      constraint: { windows: [{ weekday: 'TUE', slot: 'MORNING', maxMinutes: 40 }] },
    });
  });

  it('rotina que não pôde ser aplicada sozinha pede a conferência da equipe', async () => {
    const { service, commands } = build({ verdict: 'ESCALATE' });
    const notes = await service.apply(USER, NEW_ROUTINE, NO_STUDENT_CHANGES, NOW);
    expect(commands.recordConstraint).not.toHaveBeenCalled();
    expect(notes).toEqual([expect.stringContaining('confirme dias e tempo com ele')]);
  });

  it('nada mudou, nada é gravado', async () => {
    const { service, commands, executor, records, state } = build();
    state.read.mockResolvedValue({ slices: {} });
    await expect(
      service.apply(USER, reassessmentAnswers().routine, NO_STUDENT_CHANGES, NOW),
    ).resolves.toEqual([]);
    await expect(service.apply(USER, null, NO_STUDENT_CHANGES, NOW)).resolves.toEqual([]);
    expect(executor.decideAndRun).not.toHaveBeenCalled();
    expect(commands.changeGoal).not.toHaveBeenCalled();
    expect(records.recordFood).not.toHaveBeenCalled();
  });

  it('repetir a mesma reavaliação não anuncia de novo o que já estava gravado', async () => {
    const { service } = build({ goalChanged: false, recorded: [] });
    await expect(service.apply(USER, null, { goal: 'FAT_LOSS', food: FOOD }, NOW)).resolves.toEqual(
      [],
    );
  });
});
