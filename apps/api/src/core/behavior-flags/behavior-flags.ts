import {
  behaviorFlagKeySchema,
  behaviorFlagsSchema,
  DEFAULT_BEHAVIOR_FLAGS,
  type BehaviorFlagKey,
  type BehaviorFlags,
  type BehaviorFlagsUpdate,
} from '@movivo/shared';

export interface BehaviorFlagRow {
  key: string;
  value: string;
}

export interface BehaviorFlagChange {
  key: BehaviorFlagKey;
  value: string;
}

export function behaviorFlagsFrom(rows: readonly BehaviorFlagRow[]): BehaviorFlags {
  const flags: BehaviorFlags = { ...DEFAULT_BEHAVIOR_FLAGS };
  for (const row of rows) {
    const candidate = behaviorFlagsSchema.safeParse({ ...flags, [row.key]: row.value });
    if (candidate.success) Object.assign(flags, candidate.data);
  }
  return flags;
}

export function changesOf(update: BehaviorFlagsUpdate): BehaviorFlagChange[] {
  return behaviorFlagKeySchema.options.flatMap((key) => {
    const value = update[key];
    return value === undefined ? [] : [{ key, value }];
  });
}
