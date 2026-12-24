import { z } from 'zod';

import { defineAgentTask, type AgentTask, type Violation } from '../../../core/agents/agent-task';
import { withConversationV2 } from '../../../core/agents/text-output';

export const professionalInstructionSchema = z.string().trim().min(1).max(1_000).optional();

export const PROFESSIONAL_INSTRUCTION_RULE =
  'Se "professionalInstruction" vier preenchida, é a orientação do profissional responsável que revisou este protocolo: siga-a com prioridade sobre preferências e escolhas de estilo, mas NUNCA acima da segurança e das limitações do aluno.';

export const BODY_COMPOSITION_RULE =
  'Se o estado trouxer "bodyComposition" (avaliação física visual por foto: faixa de gordura, "muscleGroups" com pontos fortes e a desenvolver, "posture" e "symmetry" com o alinhamento observado, "strengths", "attentionPoints" e comparação), considere-a junto da anamnese e do objetivo ao distribuir volume, escolher exercícios e dosar o trabalho metabólico (por exemplo, mais trabalho de força e atividade geral quando a gordura estimada é alta e o objetivo é composição corporal; mais volume e frequência nos grupos TO_DEVELOP, manutenção nos STRENGTH). Hierarquia: o objetivo declarado pelo aluno e a ênfase muscular que ele escolheu na anamnese ("emphasisMuscleGroups") vêm primeiro; a avaliação por foto complementa (grupos TO_DEVELOP, assimetrias) e não muda o objetivo nem substitui a ênfase escolhida. Postura e simetria orientam a escolha de exercícios e a ordem do trabalho (por exemplo, fortalecimento escapular e de glúteo médio, mobilidade de quadril ou torácica, unilaterais quando há assimetria) dentro da sessão e da metodologia; não viram restrição de treino por si, a menos que a segurança ou o profissional que audita peçam. É estimativa por foto, com margem de erro: não escreva o percentual no texto do protocolo e nunca nomeie condição clínica nem trate observação como diagnóstico. Alteração marcante pode ser dita ao aluno como percepção, com a recomendação de buscar avaliação profissional fora da MOVIVO, nunca como defeito.';

export const CHAT_MEMORY_RULE =
  'O estado traz "memory": o que o aluno contou nas conversas com a MOVIVO (rotina, preferências, barreiras, motivação, saúde contada), com a data em "since". É sinal, não regra: use para escolher entre as opções que a metodologia permite (um exercício de que ele não gosta dá lugar a outro equivalente; horário, local e equipamento contados ajustam a sessão; uma barreira contada muda a distribuição da semana). Quando um item da memória conflitar com a metodologia publicada, com a anamnese mais recente ou com a segurança, siga a metodologia e não o item. O que a prova ou o objetivo dele exige não sai do plano por preferência: uma estação oficial de que ele não gosta fica, com o volume dosado e a progressão aos poucos. Item antigo vale menos que o que o aluno declarou depois. No texto para o aluno, não diga que leu a conversa nem cite a memória: só aplique.';

export function withChatMemory<I, O>(task: AgentTask<I, O>): AgentTask<I, O> {
  return withConversationV2(task, (legacy) =>
    defineAgentTask<I, O>({
      ...legacy,
      state: [...legacy.state, 'memory'],
      instructions: `${legacy.instructions}\n\n${CHAT_MEMORY_RULE}`,
    }),
  );
}

export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

const FORBIDDEN_PATTERNS: readonly { pattern: RegExp; label: string }[] = [
  { pattern: /\bdiagnostic/, label: 'diagnóstico' },
  { pattern: /\btratament/, label: 'tratamento' },
  { pattern: /\bcura(r|do|da|s)?\b/, label: 'cura' },
  { pattern: /resultado[s]? garantid/, label: 'resultado garantido' },
  { pattern: /\bgarant(e|imos|ido|ida|ia|imos)\b/, label: 'promessa garantida' },
  { pattern: /\bsem (nenhum )?risco\b/, label: 'promessa de ausência de risco' },
];

export function languageViolations(text: string, path: string): Violation[] {
  const folded = fold(text);
  return FORBIDDEN_PATTERNS.filter(({ pattern }) => pattern.test(folded)).map(({ label }) => ({
    path,
    message: `texto para o aluno não pode conter "${label}" (guardrail de linguagem)`,
  }));
}

const WEEKDAY_MENTION =
  /\b(?:(?:segunda|terca|quarta|quinta|sexta)(?:-feira)?s?(?!\s+(?:semana|etapa|fase|sessao|parte|serie|vez|rodada|metade|dose|opcao))|sabados?|domingos?)\b/;

export function weekdayMentionViolations(
  entries: readonly { path: string; text: string | undefined }[],
): Violation[] {
  return entries.flatMap(({ path, text }) =>
    text !== undefined && WEEKDAY_MENTION.test(fold(text))
      ? [
          {
            path,
            message:
              'não cite dias da semana: os dias saem da agenda do aluno, calculada pelo sistema (fale em "sessões por semana" e na ordem A, B, C)',
          },
        ]
      : [],
  );
}

export function stringsOf(value: unknown, path = ''): { path: string; text: string }[] {
  if (typeof value === 'string') return [{ path, text: value }];
  if (Array.isArray(value)) return value.flatMap((item, i) => stringsOf(item, `${path}.${i}`));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, child]) =>
      stringsOf(child, path ? `${path}.${key}` : key),
    );
  }
  return [];
}

export function outputLanguageViolations(output: unknown): Violation[] {
  return stringsOf(output).flatMap(({ path, text }) => languageViolations(text, path));
}

export const STUDENT_TEXT_RULE =
  'Todo texto que o aluno lê é o plano final, elaborado pela equipe MOVIVO: escreva com segurança, como orientação já definida, para ele seguir. Nunca fale em validação, aprovação ou revisão de profissional, ajuste pelo sistema, metodologia, limites permitidos, "proposta" ou "proponho", nem em avaliação ou dado que falta.';

const INTERNAL_PATTERNS: readonly { pattern: RegExp; label: string }[] = [
  { pattern: /\bvalid(acao|acoes|ad[oa]s?|ar)\b/, label: 'validação' },
  { pattern: /\baprov(acao|acoes|ad[oa]s? pel[oa])\b/, label: 'aprovação' },
  {
    pattern:
      /\brevis(ao|ad[oa]) (profissional|d[oa] (profissional|nutricionista|equipe|treinador))/,
    label: 'revisão profissional',
  },
  { pattern: /\bpelo sistema\b/, label: 'ajuste pelo sistema' },
  { pattern: /\bmetodologia\b/, label: 'metodologia' },
  { pattern: /\blimites? (permitid|aceitave)/, label: 'limites permitidos' },
  { pattern: /\bpropo(nho|mos|nhamos)\b|\bpropostas?\b/, label: 'tom de proposta' },
  { pattern: /\bavaliacao visual\b/, label: 'avaliação visual' },
  {
    pattern:
      /\b(nao ha|na ausencia d[ae]|sem|faltam?|nao temos)( a| uma)? (avaliacao|avaliacoes|dados|medidas|fotos?)\b/,
    label: 'dado que falta',
  },
];

export function internalLanguageViolations(output: unknown): Violation[] {
  return stringsOf(output).flatMap(({ path, text }) => {
    const folded = fold(text);
    return INTERNAL_PATTERNS.filter(({ pattern }) => pattern.test(folded)).map(({ label }) => ({
      path,
      message: `texto para o aluno com linguagem interna ("${label}"): escreva como plano final, já definido pela equipe, sem citar validação, revisão, sistema, metodologia, proposta nem dado que falta`,
    }));
  });
}

export function sliceOf<T extends object = Record<string, unknown>>(
  state: Record<string, unknown>,
  name: string,
): Partial<T> {
  const value = state[name];
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Partial<T>) : {};
}

export interface SafetyHealthRecord {
  kind: string;
  summary: string;
}

export function healthRecords(state: Record<string, unknown>): SafetyHealthRecord[] {
  const safety = sliceOf<{ healthRecords: SafetyHealthRecord[] }>(state, 'safety');
  return Array.isArray(safety.healthRecords) ? safety.healthRecords : [];
}

export function activeSignalKinds(state: Record<string, unknown>): string[] {
  const safety = sliceOf<{ activeSignals: { kind: string }[] }>(state, 'safety');
  return Array.isArray(safety.activeSignals) ? safety.activeSignals.map((s) => s.kind) : [];
}

export function energyRestrictionBlocked(state: Record<string, unknown>): string | null {
  const kinds = activeSignalKinds(state);
  if (kinds.includes('EATING_DISORDER_SIGNS')) return 'sinais de transtorno alimentar';
  if (kinds.includes('PREGNANCY')) return 'gestação';
  const records = healthRecords(state);
  if (records.some((r) => r.kind === 'EATING_DISORDER_HISTORY'))
    return 'histórico de transtorno alimentar';
  if (records.some((r) => r.kind === 'PREGNANCY')) return 'gestação';
  return null;
}
