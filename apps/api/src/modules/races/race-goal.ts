import { and, desc, eq } from 'drizzle-orm';

import type {
  DeclaredGoal,
  DeclaredGoalKind,
  ModalityExperience,
  RaceAssessment,
  RaceDetails,
  TargetEvent,
} from '@movivo/shared';

import { studentGoals, studentProfiles } from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';

const GENERAL_GOALS: readonly DeclaredGoalKind[] = [
  'CONDITIONING',
  'HEALTH',
  'START_TRAINING',
  'RETURN_TO_TRAINING',
  'RUNNING_PERFORMANCE',
  'RACE_PREPARATION',
  'HYROX_PREPARATION',
];
const TARGET_EVENT_MAX_METERS = 100_000;

export function raceGoalKind(details: Pick<RaceDetails, 'kind'>): DeclaredGoalKind {
  return details.kind === 'HYROX' ? 'HYROX_PREPARATION' : 'RACE_PREPARATION';
}

export function targetEventOf(
  details: RaceDetails,
  assessment: RaceAssessment | null,
): TargetEvent {
  return {
    kind:
      details.kind === 'HYROX'
        ? 'HYROX_RACE'
        : details.kind === 'OTHER_ENDURANCE'
          ? 'OTHER_EVENT'
          : 'RUNNING_RACE',
    name: details.name.slice(0, 120),
    date: details.date,
    ...(details.distanceMeters <= TARGET_EVENT_MAX_METERS
      ? { distanceMeters: details.distanceMeters }
      : {}),
    ...(assessment?.recommendedTargetSeconds
      ? { targetSeconds: assessment.recommendedTargetSeconds }
      : {}),
  };
}

export function goalWithRace(
  declared: DeclaredGoal,
  details: RaceDetails | null,
  assessment: RaceAssessment | null,
): DeclaredGoal {
  if (!details) {
    const { targetEvent: _removed, ...rest } = declared;
    void _removed;
    return {
      ...rest,
      primary: declared.primary === 'RACE_PREPARATION' ? 'RUNNING_PERFORMANCE' : declared.primary,
      secondary: declared.secondary.filter((g) => g !== 'RACE_PREPARATION'),
    };
  }
  const raceGoal = raceGoalKind(details);
  let primary = declared.primary;
  let secondary = declared.secondary.filter((g) => g !== raceGoal);
  if (GENERAL_GOALS.includes(primary)) {
    if (primary !== raceGoal && !secondary.includes(primary)) secondary = [primary, ...secondary];
    primary = raceGoal;
  } else if (!secondary.includes(raceGoal)) {
    secondary = [raceGoal, ...secondary];
  }
  return {
    ...declared,
    primary,
    secondary: secondary.filter((g) => g !== primary).slice(0, 3),
    targetEvent: targetEventOf(details, assessment),
  };
}

export async function applyRaceToGoal(
  tx: TenantTransaction,
  userId: string,
  details: RaceDetails | null,
  assessment: RaceAssessment | null,
  today: string,
): Promise<boolean> {
  const [goal] = await tx
    .select({ id: studentGoals.id, version: studentGoals.version, declared: studentGoals.declared })
    .from(studentGoals)
    .where(and(eq(studentGoals.userId, userId), eq(studentGoals.status, 'ACTIVE')))
    .orderBy(desc(studentGoals.version))
    .limit(1);
  if (!goal) return false;
  const [latest] = await tx
    .select({ version: studentGoals.version })
    .from(studentGoals)
    .where(eq(studentGoals.userId, userId))
    .orderBy(desc(studentGoals.version))
    .limit(1);
  await tx.update(studentGoals).set({ status: 'SUPERSEDED' }).where(eq(studentGoals.id, goal.id));
  await tx.insert(studentGoals).values({
    userId,
    version: (latest?.version ?? goal.version) + 1,
    declared: goalWithRace(goal.declared, details, assessment),
    startedOn: today,
  });
  return true;
}

export async function updateRunningProfile(
  tx: TenantTransaction,
  userId: string,
  update: { needsRunning: boolean; weeklyKm: number | null; recent5kSeconds: number | null },
): Promise<void> {
  const [row] = await tx
    .select({ profile: studentProfiles.profile, version: studentProfiles.version })
    .from(studentProfiles)
    .where(eq(studentProfiles.userId, userId));
  if (!row) return;
  const modalities = [...row.profile.modalities];
  const index = modalities.findIndex((m) => m.modality === 'RUNNING');
  const current: ModalityExperience | undefined = modalities[index];
  if (!current && (!update.needsRunning || modalities.length >= 3)) return;
  const next: ModalityExperience = {
    ...(current ?? { modality: 'RUNNING', level: 'BEGINNER', wantsToStart: true }),
    ...(update.weeklyKm !== null ? { weeklyKm: update.weeklyKm } : {}),
    ...(update.recent5kSeconds !== null ? { recent5kSeconds: update.recent5kSeconds } : {}),
  };
  if (current && JSON.stringify(current) === JSON.stringify(next)) return;
  if (index >= 0) modalities[index] = next;
  else modalities.push(next);
  await tx
    .update(studentProfiles)
    .set({ profile: { ...row.profile, modalities }, version: row.version + 1 })
    .where(eq(studentProfiles.userId, userId));
}
