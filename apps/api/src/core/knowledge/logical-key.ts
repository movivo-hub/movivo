import { createHash } from 'node:crypto';

export function logicalKeyFor(title: string): string {
  const key = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
  return key || `documento-${createHash('sha256').update(title).digest('hex').slice(0, 12)}`;
}
