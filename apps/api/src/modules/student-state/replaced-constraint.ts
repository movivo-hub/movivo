import type { StudentConstraint } from '@movivo/shared';

import { fold } from '../planning/tasks/common';

export function replacedBy(before: StudentConstraint, next: StudentConstraint): boolean {
  switch (next.kind) {
    case 'AVAILABILITY':
      return before.kind === next.kind;
    case 'AVAILABILITY_OVERRIDE':
      return before.kind === next.kind && before.weekStart === next.weekStart;
    case 'DIETARY_RESTRICTION':
      return (
        before.kind === next.kind &&
        before.restriction === next.restriction &&
        fold(before.description ?? '') === fold(next.description ?? '')
      );
    default:
      return false;
  }
}
