import type { z } from 'zod';

import type { AgentTask } from './agent-task';
import { cutAtSentence } from './fit-texts';

type Issue = z.core.$ZodIssue;
type Fit = (value: unknown, max: number) => unknown;

const MAX_PASSES = 5;

const FITS: Readonly<Record<string, Fit>> = {
  string: (value, max) => cutAtSentence(String(value), max),
  array: (value, max) => (value as unknown[]).slice(0, max),
};

function fitOf(issue: Issue): ((value: unknown) => unknown) | null {
  if (issue.code !== 'too_big') return null;
  const fit = FITS[issue.origin];
  return fit ? (value) => fit(value, Number(issue.maximum)) : null;
}

function replacedAt(
  value: unknown,
  [key, ...rest]: readonly PropertyKey[],
  fit: (value: unknown) => unknown,
): unknown {
  if (key === undefined) return fit(value);
  if (Array.isArray(value)) {
    return value.map((item, index) => (index === key ? replacedAt(item, rest, fit) : item));
  }
  const record = value as Record<PropertyKey, unknown>;
  return { ...record, [key]: replacedAt(record[key], rest, fit) };
}

export function readTaskInput<I, O>(
  task: Pick<AgentTask<I, O>, 'id' | 'input'>,
  raw: I,
  logger: { warn(fields: object, message: string): void } | null,
): I {
  const trimmed: string[] = [];
  let value: unknown = raw;
  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    const parsed = task.input.safeParse(value);
    if (parsed.success) {
      if (trimmed.length > 0) {
        logger?.warn(
          { event: 'agent_input_trimmed', taskId: task.id, paths: trimmed },
          'entrada da tarefa encurtada para caber no limite',
        );
      }
      return parsed.data;
    }
    for (const issue of parsed.error.issues) {
      const fit = fitOf(issue);
      if (!fit) throw parsed.error;
      value = replacedAt(value, issue.path, fit);
      trimmed.push(issue.path.join('.'));
    }
  }
  return task.input.parse(value);
}
