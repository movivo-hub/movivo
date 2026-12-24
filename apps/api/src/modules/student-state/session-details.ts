import type { SessionContent } from '@movivo/shared';

import { sessionLines } from '../planning/plan-pdf';

const MAX_LINES = 12;
const MAX_CHARS = 700;

export function sessionDetails(content: SessionContent): string[] {
  const details: string[] = [];
  let used = 0;
  for (const line of sessionLines({ content }).slice(0, MAX_LINES)) {
    if (used + line.length > MAX_CHARS) break;
    details.push(line);
    used += line.length;
  }
  return details;
}
