import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..', '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    const isSource = full.endsWith('.ts') && !/\.(spec|test|d)\.ts$/.test(full);
    return isSource ? [full] : [];
  });
}

const RAW_BODY_PARSE = /\b\w*[sS]chema\.(?:safeParse|parse)\(\s*(?:body|raw|rawBody|req\.body)\b/;
const RAW_INPUT_HELPER = /=\s*schema\.safeParse\(input\)/;

const NOT_A_CLIENT_BODY: Readonly<Record<string, string>> = {
  'modules/admin/ai-config.controller.ts': 'query string `targetSex` (GET), não escreve estado',
  'modules/protocol/protocol-generator.service.ts': 'saída do LLM, não entrada do cliente',
  'modules/whatsapp/inbound/evolution-inbound.edge.ts':
    'webhook de provedor autenticado por token; o envelope de terceiro evolui sem aviso',
  'modules/training/strava/strava.service.ts':
    'webhook do Strava: envelope de terceiro com campos extras; só dispara a busca na API dele',
  'modules/mcp/mcp-oauth.service.ts':
    'registro dinâmico OAuth (RFC 7591): o padrão manda ignorar metadados desconhecidos (logo, site, contatos) que Claude/ChatGPT mandam; só os campos lidos são gravados',
};

describe('validação de corpo de request', () => {
  const offenders = (pattern: RegExp) =>
    sourceFiles(join(SRC, 'modules'))
      .filter((file) => pattern.test(readFileSync(file, 'utf8')))
      .map((file) => file.slice(SRC.length + 1))
      .filter((file) => !(file in NOT_A_CLIENT_BODY));

  it('nenhum módulo valida o corpo cru com schema.parse/safeParse direto', () => {
    expect(offenders(RAW_BODY_PARSE)).toEqual([]);
  });

  it('nenhum helper `parse` privado usa schema.safeParse(input) (deve ser strictSafeParse)', () => {
    expect(offenders(RAW_INPUT_HELPER)).toEqual([]);
  });
});
