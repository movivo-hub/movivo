import type { PlanSession, StrengthExercise } from '@movivo/shared';

import type { ValidationContext } from '../../../core/agents/agent-task';
import { strengthRules } from '../calc/params';
import {
  emphasisTarget,
  ESTIMATE_FLOOR,
  type ExerciseProfile,
  MAX_SETS_PER_EXERCISE,
  minimumRestFor,
  restKindOf,
  sessionMinutes,
  SESSION_TIME_TOLERANCE,
  setSeconds,
  viableGroupOf,
  weeklySetsByGroup,
} from '../calc/strength-session';
import type { BlockOutput } from './blocks';
import type { StrengthInput } from './strength';

type Rules = ReturnType<typeof strengthRules>;
type WarmupBlocks = NonNullable<StrengthExercise['warmup']>;
type StrengthSession = PlanSession & {
  content: Extract<PlanSession['content'], { modality: 'STRENGTH' }>;
};

const ACCESSORY_REPS = { min: 8, max: 12 };
const RAMP_UP: WarmupBlocks = [
  { sets: 1, reps: { min: 10, max: 12 }, restSeconds: 45 },
  { sets: 1, reps: { min: 4, max: 6 }, restSeconds: 60 },
];

const isStrength = (session: PlanSession): session is StrengthSession =>
  session.content.modality === 'STRENGTH';

class BlockRepair {
  private readonly byId: Map<string, ExerciseProfile>;
  private readonly cardioIds: Set<string>;
  private readonly emphasis: readonly string[];
  private readonly weekly: Map<string, number>;

  constructor(
    private readonly input: StrengthInput,
    private readonly rules: Rules,
    private readonly sessions: PlanSession[],
  ) {
    this.byId = new Map(input.candidates.map((c) => [c.id, c]));
    this.cardioIds = new Set(input.cardio?.candidates.map((c) => c.id));
    this.emphasis = input.emphasisMuscleGroups ?? [];
    this.weekly = weeklySetsByGroup(sessions, input.candidates);
  }

  run(): PlanSession[] {
    for (const session of this.strengthSessions()) {
      this.fitAccessoryReps(session);
      this.warmUpFirstLift(session);
      this.fitTime(session);
    }
    this.reinforceEmphasis();
    for (const session of this.strengthSessions()) this.fixEstimate(session);
    return this.sessions;
  }

  private strengthSessions(): StrengthSession[] {
    return this.sessions.filter(isStrength);
  }

  private get timeLimit(): number {
    return this.input.minutesPerSession * SESSION_TIME_TOLERANCE;
  }

  private groupOf(exercise: StrengthExercise): string | undefined {
    return this.byId.get(exercise.exerciseId)?.muscleGroups[0];
  }

  private resistance(session: StrengthSession): StrengthExercise[] {
    return session.content.exercises.filter((e) => !this.cardioIds.has(e.exerciseId));
  }

  private isCompound(exercise: StrengthExercise): boolean {
    return restKindOf(this.byId.get(exercise.exerciseId)) === 'COMPOUND';
  }

  private fitAccessoryReps(session: StrengthSession): void {
    for (const exercise of this.resistance(session)) {
      if (this.isCompound(exercise) || !exercise.reps) continue;
      if (exercise.reps.max < ACCESSORY_REPS.min) exercise.reps = { ...ACCESSORY_REPS };
    }
  }

  private warmUpFirstLift(session: StrengthSession): void {
    const exercises = this.resistance(session);
    if (exercises.some((exercise) => exercise.warmup?.length)) return;
    const first = exercises.find(
      (exercise) =>
        this.isCompound(exercise) && exercise.reps && exercise.loadStrategy !== 'BODYWEIGHT',
    );
    if (first) first.warmup = structuredClone(RAMP_UP);
  }

  private fitTime(session: StrengthSession): void {
    const exercises = session.content.exercises;
    if (sessionMinutes(exercises) <= this.timeLimit) return;
    for (const exercise of this.resistance(session)) {
      const kind = restKindOf(this.byId.get(exercise.exerciseId));
      exercise.restSeconds = Math.min(exercise.restSeconds, minimumRestFor(this.rules, kind));
    }
    while (sessionMinutes(exercises) > this.timeLimit) {
      const exercise = this.trimCandidate(session);
      if (!exercise) return;
      exercise.sets -= 1;
      this.addWeekly(this.groupOf(exercise), -session.weeklyFrequency);
    }
  }

  private trimCandidate(session: StrengthSession): StrengthExercise | undefined {
    const rank = (exercise: StrengthExercise) => {
      const group = this.groupOf(exercise);
      const protectedGroup = group !== undefined && this.emphasis.includes(group) ? 0 : 1;
      return [protectedGroup, this.weeklyOf(group), exercise.sets];
    };
    return this.resistance(session)
      .filter((exercise) => exercise.sets > 1)
      .sort((a, b) => compareDescending(rank(a), rank(b)))[0];
  }

  private reinforceEmphasis(): void {
    if (this.emphasis.length === 0 || this.input.sessionsPerWeek < 2) return;
    const ceiling = this.rules.weeklySetsPerMuscle?.max ?? Number.POSITIVE_INFINITY;
    const target = emphasisTarget(this.emphasis, this.input.candidates, this.weekly, ceiling);
    if (target === null) return;
    const viable = viableGroupOf(this.input.candidates);
    for (const group of this.emphasis.filter(viable)) {
      while (this.weeklyOf(group) < target) {
        const slot = this.reinforcementSlot(group);
        if (!slot) break;
        slot.exercise.sets += 1;
        this.addWeekly(group, slot.session.weeklyFrequency);
      }
    }
  }

  private reinforcementSlot(
    group: string,
  ): { session: StrengthSession; exercise: StrengthExercise } | undefined {
    const perSessionCap = this.rules.maxSetsPerMusclePerSession ?? Number.POSITIVE_INFINITY;
    const slots = this.strengthSessions().flatMap((session) => {
      const own = this.resistance(session).filter((e) => this.groupOf(e) === group);
      const groupSets = own.reduce((sum, e) => sum + e.sets, 0);
      if (groupSets + 1 > perSessionCap) return [];
      const minutes = sessionMinutes(session.content.exercises);
      return own
        .filter((exercise) => exercise.sets < MAX_SETS_PER_EXERCISE)
        .filter((exercise) => minutes + setSeconds(exercise) / 60 <= this.input.minutesPerSession)
        .map((exercise) => ({ session, exercise }));
    });
    return slots.sort((a, b) => a.exercise.sets - b.exercise.sets)[0];
  }

  private fixEstimate(session: StrengthSession): void {
    const minutes = sessionMinutes(session.content.exercises);
    const coherent =
      session.estimatedMinutes <= this.input.minutesPerSession &&
      session.estimatedMinutes >= minutes * ESTIMATE_FLOOR;
    if (!coherent) {
      session.estimatedMinutes = Math.min(this.input.minutesPerSession, Math.ceil(minutes));
    }
  }

  private weeklyOf(group: string | undefined): number {
    return group === undefined ? 0 : (this.weekly.get(group) ?? 0);
  }

  private addWeekly(group: string | undefined, delta: number): void {
    if (group !== undefined) this.weekly.set(group, this.weeklyOf(group) + delta);
  }
}

function compareDescending(a: readonly number[], b: readonly number[]): number {
  for (const [index, value] of a.entries()) {
    const other = b[index] ?? 0;
    if (value !== other) return other - value;
  }
  return 0;
}

export function repairStrengthBlock(
  input: StrengthInput,
  output: BlockOutput,
  context: ValidationContext,
): BlockOutput {
  const rules = strengthRules(context.methodology.STRENGTH, input.level);
  const sessions = new BlockRepair(input, rules, structuredClone(output.sessions)).run();
  return { ...output, sessions };
}
