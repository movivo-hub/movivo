import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { AUDIT_ACTION_LABELS, AUDIT_ENTITY_LABELS, auditActionLabel } from '@movivo/shared';
import { describe, expect, it } from 'vitest';

import { AUTH_AUDIT_ACTIONS } from '../auth/auth-audit.service';

const SRC = resolve(__dirname, '../..');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const NOT_ACTIONS = new Set([
  'marketing.social_suggest',
  'marketing.idea_chat',
  'staff.choose_substitute',
]);

function actionsInCode(): { actions: Set<string>; entities: Set<string> } {
  const actions = new Set<string>(Object.values(AUTH_AUDIT_ACTIONS));
  const entities = new Set<string>();
  for (const file of walk(SRC)) {
    if (!file.endsWith('.ts') || file.endsWith('.spec.ts')) continue;
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/action: '([A-Z][A-Z_]+)'/g)) actions.add(match[1] ?? '');
    for (const match of source.matchAll(/entityType: '([a-z_]+)'/g)) entities.add(match[1] ?? '');
    if (!/audit\.append|AuditService|recordAudit/.test(source)) continue;
    for (const match of source.matchAll(/'([a-z_]+(?:\.[a-z_]+){1,3})'/g)) {
      const value = match[1] ?? '';
      if (value.startsWith('app.') || value.startsWith('movivo.') || NOT_ACTIONS.has(value)) {
        continue;
      }
      actions.add(value);
    }
  }
  return { actions, entities };
}

describe('nomes da auditoria em português', () => {
  const { actions, entities } = actionsInCode();

  it('toda ação gravada pelo código tem tradução', () => {
    const missing = [...actions].filter((action) => !AUDIT_ACTION_LABELS[action]).sort();
    expect(missing).toEqual([]);
  });

  it('todo tipo de registro gravado pelo código tem tradução', () => {
    const missing = [...entities].filter((entity) => !AUDIT_ENTITY_LABELS[entity]).sort();
    expect(missing).toEqual([]);
  });

  it('ação desconhecida vira texto legível, não código', () => {
    expect(auditActionLabel('marketing.banner.publish')).toBe('Marketing: Banner publish');
    expect(auditActionLabel('knowledge.list')).toBe('Abriu a Base de Conhecimento');
  });
});
