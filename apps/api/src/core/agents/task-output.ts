import { z } from 'zod';

import { hasToolMarkup } from '../ai/tool-wire';
import { asAdvisory, type AgentTask, type ValidationContext, type Violation } from './agent-task';
import { fitLongTexts } from './fit-texts';
import { sleepClaimViolations } from './sleep-claims';

export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(trimmed);
  const body = fenced?.[1] ?? trimmed;
  const start = body.search(/[[{]/);
  if (start < 0) throw new SyntaxError('resposta sem JSON');
  return JSON.parse(body.slice(start));
}

const jsonSchemas = new WeakMap<object, Parameters<typeof fitLongTexts>[1]>();

function parseOutput<I, O>(task: AgentTask<I, O>, text: string): unknown {
  let schema = jsonSchemas.get(task);
  if (!schema) {
    schema = z.toJSONSchema(task.output, { unrepresentable: 'any' }) as Parameters<
      typeof fitLongTexts
    >[1];
    jsonSchemas.set(task, schema);
  }
  const raw = task.textOutput ? task.textOutput.decode(text) : extractJson(text);
  return fitLongTexts(raw, schema);
}

function zodViolations(error: z.ZodError): Violation[] {
  return error.issues.map((issue) => ({
    path: issue.path.join('.') || '(raiz)',
    message: issue.message,
  }));
}

export async function readTaskOutput<I, O>(
  task: AgentTask<I, O>,
  input: I,
  text: string,
  context: ValidationContext,
): Promise<{ output?: O; found: Violation[] }> {
  if (hasToolMarkup(text)) {
    return {
      found: [{ path: '(raiz)', message: 'escreva só a resposta, sem comandos de ferramenta' }],
    };
  }
  let raw: unknown;
  try {
    raw = parseOutput(task, text);
  } catch {
    return { found: [{ path: '(raiz)', message: 'a resposta não é um JSON válido' }] };
  }
  const parsed = task.output.safeParse(raw);
  if (!parsed.success) return { found: zodViolations(parsed.error) };
  const output = task.repair ? task.repair(input, parsed.data, context) : parsed.data;
  const found: Violation[] = asAdvisory(task.textOutput?.readingNotes?.(text) ?? []);
  for (const validator of task.validators) {
    found.push(...(await validator(input, output, context)));
  }
  found.push(...sleepClaimViolations(output, { input, state: context.state }));
  return { output, found };
}
