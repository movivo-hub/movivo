import { existsSync, readdirSync, readFileSync } from 'node:fs';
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
  /\btoolCalls?\b/,
  /\btoolCallId\b/,
  /role:\s*['"]tool['"]/,
  /\bToolSpec\b/,
  /\breasoning_content\b/,
];

const REVIEWED_TOOL_SURFACES = [
  join('core', 'ai', 'ai.types.ts'),
  join('core', 'ai', 'vendors.ts'),
  join('core', 'ai', 'tool-wire.ts'),
  join('core', 'ai', 'chat-completion-stream.ts'),
  join('core', 'ai', 'anthropic-stream.ts'),
  join('core', 'ai', 'model-gateway.ts'),
  join('core', 'agents', 'agent-tool.ts'),
  join('core', 'agents', 'tool-gate.ts'),
  join('core', 'agents', 'tool-loop.ts'),
  join('core', 'agents', 'tool-agent-runner.ts'),
  join('modules', 'conversation', 'agent', 'conversation-agent.service.ts'),
  join('modules', 'mcp', 'mcp-server.service.ts'),
];

const TOOL_CHOICE = /\btoolChoice\s*:/;
const TOOLS_FIELD = /\btools\s*:/;
const MODEL_CALL = /\.complete\(/;

function buildsRequestWithTools(code: string): boolean {
  return TOOL_CHOICE.test(code) || (TOOLS_FIELD.test(code) && MODEL_CALL.test(code));
}
const TOOL_PERFORM = /\.perform\(/;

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
  it('a lista de superfícies revisadas só tem arquivos que existem', () => {
    const missing = REVIEWED_TOOL_SURFACES.filter((file) => !existsSync(join(SRC, file)));
    expect(missing, `superfície revisada que não existe mais: ${missing.join(', ')}`).toEqual([]);
  });

  it('nenhum módulo do backend monta chamada de tool/MCP para um modelo', () => {
    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      if (REVIEWED_TOOL_SURFACES.some((allowed) => file === join(SRC, allowed))) continue;
      const code = stripComments(readFileSync(file, 'utf8'));
      if (TOOL_MARKERS.some((re) => re.test(code))) offenders.push(file);
    }
    expect(
      offenders,
      `uso de tools/MCP fora do contrato revisado: ${offenders.join(', ')}`,
    ).toEqual([]);
  });

  it('só o laço do agente monta pedido ao modelo com ferramentas', () => {
    const builders = walk(SRC)
      .filter((file) => !file.startsWith(join(SRC, 'core', 'ai')))
      .filter((file) => buildsRequestWithTools(stripComments(readFileSync(file, 'utf8'))))
      .map((file) => file.slice(SRC.length + 1));
    expect(builders).toEqual([join('core', 'agents', 'tool-loop.ts')]);
  });

  it('só o portão de ferramentas executa uma ferramenta', () => {
    const callers = walk(SRC)
      .filter((file) => TOOL_PERFORM.test(stripComments(readFileSync(file, 'utf8'))))
      .map((file) => file.slice(SRC.length + 1));
    expect(callers).toEqual([join('core', 'agents', 'tool-gate.ts')]);
  });
});
