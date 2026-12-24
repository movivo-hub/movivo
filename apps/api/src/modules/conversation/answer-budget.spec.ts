import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { methodologyDomainSpec, type MethodologyParameters } from '@movivo/shared';
import { describe, expect, it } from 'vitest';

import { composeSystem } from '../../core/agents/prompt-context';
import type { AgentTask } from '../../core/agents/agent-task';
import { renderMethodology } from '../methodology/methodology-render';
import { answerTaskFor, type AnswerTask } from './answer-variants';
import type { QuestionTopic } from './question-domains';
import { SITUATION_GUIDANCE, type Situation } from './tasks';

const SYSTEM_BUDGET_CHARS = 28_000;
const MAX_NEGATIONS = 40;
const SEED = resolve(process.cwd(), 'drizzle/0099_metodologia_padrao_v1.sql');
const SEED_ROW =
  /SELECT '(\w+)', (\d+), 'PUBLISHED', \$mv\$([\s\S]*?)\$mv\$::jsonb, \$mv\$([\s\S]*?)\$mv\$::jsonb/g;

interface Seed {
  version: number;
  parameters: MethodologyParameters;
  guidance: Record<string, string>;
}

const seeds = new Map<string, Seed>(
  [...readFileSync(SEED, 'utf8').matchAll(SEED_ROW)].map((m) => [
    m[1] ?? '',
    {
      version: Number(m[2]),
      parameters: JSON.parse(m[3] ?? '{}') as MethodologyParameters,
      guidance: JSON.parse(m[4] ?? '{}') as Record<string, string>,
    },
  ]),
);

function methodologyOf(task: AnswerTask): string {
  return task.methodology
    .map((domain) => {
      const seed = seeds.get(domain);
      return seed
        ? renderMethodology(
            methodologyDomainSpec(domain),
            seed.version,
            seed.parameters,
            seed.guidance,
            task.methodologyFocus?.[domain],
          )
        : '';
    })
    .join('\n\n');
}

const TOPICS: readonly QuestionTopic[] = [
  'GENERAL',
  'TRAINING',
  'NUTRITION',
  'MOTIVATION',
  'HEALTH',
  'RECOVERY',
];
const MESSAGES = [
  'oi',
  'quanto tempo de corrida?',
  'treino de hyrox',
  'séries de musculação',
  'hyrox e musculação no mesmo dia?',
  'corrida e hyrox na semana',
  'como funciona o link?',
];
const SITUATIONS = [undefined, ...(Object.keys(SITUATION_GUIDANCE) as Situation['kind'][])];

const everyV2Answer = TOPICS.flatMap((topic) =>
  MESSAGES.flatMap((message) =>
    SITUATIONS.map((situation) => answerTaskFor('v2', { topic, message, situation })),
  ),
);

const negations = (text: string) => (text.match(/\b(não|nunca)\b/gi) ?? []).length;

describe('orçamento do system das respostas v2', () => {
  it('as sementes da metodologia foram lidas', () => {
    expect(seeds.has('COMMUNICATION')).toBe(true);
    expect(seeds.has('STRENGTH')).toBe(true);
  });

  it(`toda combinação de tema, domínio, situação e cartão fica abaixo de ${SYSTEM_BUDGET_CHARS} caracteres`, () => {
    const largest = Math.max(
      ...everyV2Answer.map(
        (task) => composeSystem(task as AgentTask<unknown, unknown>, methodologyOf(task)).length,
      ),
    );

    expect(largest).toBeLessThan(SYSTEM_BUDGET_CHARS);
  });

  it(`as regras fixas têm no máximo ${MAX_NEGATIONS} negações`, () => {
    const most = Math.max(
      ...everyV2Answer.map((task) =>
        negations(composeSystem(task as AgentTask<unknown, unknown>, '')),
      ),
    );

    expect(most).toBeLessThanOrEqual(MAX_NEGATIONS);
  });
});
