import { Injectable } from '@nestjs/common';

import {
  DECLARED_GOAL_LABELS,
  type CycleReassessmentAnswers,
  type DeclaredGoalKind,
  type StudentConstraint,
} from '@movivo/shared';

import { TenantDatabase } from '../../core/database/tenant-database.service';
import { DecisionExecutor } from '../coaching/decision/decision-executor.service';
import { DomainCommands } from '../conversation/domain-commands.service';
import { RecordUpdateService } from '../conversation/record-update.service';
import { todayIn } from '../planning/plan-generation.service';
import { StudentStateReader } from '../student-state/student-state.reader';
import { availabilityFromRoutine } from './routine-availability';
import type { StudentChanges } from './student-changes';

const isAvailability = (
  constraint: StudentConstraint,
): constraint is Extract<StudentConstraint, { kind: 'AVAILABILITY' }> =>
  constraint.kind === 'AVAILABILITY';

@Injectable()
export class CycleChangesService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly state: StudentStateReader,
    private readonly executor: DecisionExecutor,
    private readonly commands: DomainCommands,
    private readonly records: RecordUpdateService,
  ) {}

  async apply(
    userId: string,
    routine: CycleReassessmentAnswers['routine'] | null,
    changes: StudentChanges,
    now: Date,
  ): Promise<string[]> {
    const { slices } = await this.state.read(userId, ['identity', 'availability'], now);
    const identity = slices.identity as { timezone?: string | null } | undefined;
    const today = todayIn(identity?.timezone ?? null, now);
    const availability = (slices.availability as StudentConstraint[] | undefined) ?? [];
    const notes = [
      routine && (await this.applyRoutine(userId, routine, availability, today)),
      changes.goal && (await this.applyGoal(userId, changes.goal, today)),
      await this.applyFood(userId, changes.food, now),
    ];
    return notes.filter((note): note is string => Boolean(note));
  }

  private async applyRoutine(
    userId: string,
    routine: CycleReassessmentAnswers['routine'],
    availability: readonly StudentConstraint[],
    today: string,
  ): Promise<string | null> {
    const next = availabilityFromRoutine(routine, availability.find(isAvailability) ?? null);
    if (!next) return null;
    const action = { type: 'RECORD_CONSTRAINT' as const, constraint: next.constraint };
    const outcome = await this.executor.decideAndRun(
      userId,
      'reassessment.routine_availability',
      {
        action,
        rationale: ['O aluno contou na reavaliação do ciclo que a rotina mudou.'],
        evidence: [],
        assumptions: [],
        uncertainty: 'LOW',
        expectedOutcome: 'O próximo ciclo respeita os dias, o período e o tempo de agora.',
      },
      (tx) => this.commands.recordConstraint(tx, userId, action, today),
    );
    if (outcome.verdict === 'EXECUTE') return next.note;
    return 'A rotina nova do aluno não foi aplicada automaticamente à disponibilidade: confirme dias e tempo com ele antes de liberar o protocolo.';
  }

  private async applyGoal(
    userId: string,
    goal: DeclaredGoalKind,
    today: string,
  ): Promise<string | null> {
    const changed = await this.db.runAsSystem((tx) =>
      this.commands.changeGoal(tx, userId, goal, today),
    );
    return changed ? `Objetivo atualizado pela reavaliação: ${DECLARED_GOAL_LABELS[goal]}.` : null;
  }

  private async applyFood(
    userId: string,
    food: StudentChanges['food'],
    now: Date,
  ): Promise<string | null> {
    if (food.length === 0) return null;
    const recorded = await this.records.recordFood(userId, food, now);
    return recorded.length > 0
      ? `Cadastro atualizado pela reavaliação: ${recorded.join('; ')}.`
      : null;
  }
}
