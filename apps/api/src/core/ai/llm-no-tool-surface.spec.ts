import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const SRC = join(process.cwd(), 'src');
const TOOL_MARKERS = [
  /\btool_choice\b/,
  /\btool_calls?\b/,
  /\btool_use\b/,
  /\btoolUse\b/,
  /\bfunction_call\b/,
  /\bparallel_tool_calls\b/,
  /['"]tools['"]\s*:|\btools\s*:/,
  /\bmcpServers?\b/,
];

const REVIEWED_TOOL_SURFACES = [join('modules', 'mcp', 'mcp-server.service.ts')];

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')) out.push(full);
  }
  return out;
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

describe('superfície de ferramentas do LLM', () => {
  it('nenhum adaptador de provedor nem o contrato do gateway declara tools/function calling', () => {
    const files = [
      join(SRC, 'core', 'ai', 'vendors.ts'),
      join(SRC, 'core', 'ai', 'ai.types.ts'),
      join(SRC, 'core', 'ai', 'model-gateway.ts'),
    ];
    const offenders = files.filter((file) => {
      const code = stripComments(readFileSync(file, 'utf8'));
      return TOOL_MARKERS.some((re) => re.test(code));
    });
    expect(
      offenders,
      `tool calling introduzido sem camada de autorização por chamada: ${offenders.join(', ')}`,
    ).toEqual([]);
  });

  it('nenhum módulo do backend monta chamada de tool/MCP para um modelo', () => {
    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      if (REVIEWED_TOOL_SURFACES.some((allowed) => file.endsWith(allowed))) continue;
      const code = stripComments(readFileSync(file, 'utf8'));
      if (TOOL_MARKERS.some((re) => re.test(code))) offenders.push(file);
    }
    expect(
      offenders,
      `uso de tools/MCP fora do contrato revisado: ${offenders.join(', ')}`,
    ).toEqual([]);
  });
});
