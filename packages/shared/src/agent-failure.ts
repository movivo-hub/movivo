import { AGENT_TASK_LABELS } from './schemas/coaching/agent-profile.schema';
import { humanizeSystemText } from './system-text';

const SEGMENTS: Readonly<Record<string, { item: string; whole: string }>> = {
  meals: { item: 'Refeição', whole: 'Refeições' },
  options: { item: 'opção', whole: 'opções' },
  items: { item: 'alimento', whole: 'alimentos' },
  swaps: { item: 'substituição', whole: 'substituições' },
  sessions: { item: 'Sessão', whole: 'Sessões da semana' },
  exercises: { item: 'exercício', whole: 'exercícios' },
  segments: { item: 'bloco', whole: 'blocos' },
  guidelines: { item: 'Orientação', whole: 'Orientações' },
  notes: { item: 'Observação', whole: 'Observações' },
  milestones: { item: 'Marco', whole: 'Marcos' },
  supplements: { item: 'Suplemento', whole: 'Suplementos' },
  conflicts: { item: 'Conflito', whole: 'Conflitos' },
  tasks: { item: 'Tarefa', whole: 'Tarefas' },
  phases: { item: 'Fase', whole: 'Fases' },
  rationale: { item: 'justificativa', whole: 'justificativa' },
  indicators: { item: 'indicador', whole: 'indicadores' },
  adjustments: { item: 'Ajuste', whole: 'Ajustes' },
  byModality: { item: 'modalidade', whole: 'divisão por modalidade' },
  modalityFocus: { item: 'modalidade', whole: 'foco por modalidade' },
  avoidMuscleGroups: { item: 'grupo muscular', whole: 'grupos musculares a evitar' },
};

const FIELDS: Readonly<Record<string, string>> = {
  '(raiz)': 'Resposta do agente',
  summary: 'Resumo',
  strategy: 'Estratégia',
  energyStrategy: 'estratégia de energia',
  sessionPlan: 'plano de sessões',
  weekly: 'divisão semanal',
  reason: 'justificativa',
  reviewAfterWeeks: 'semanas até a revisão',
  freeMeals: 'Refeições livres',
  perWeek: 'vezes por semana',
  verdict: 'Parecer',
  studentMessage: 'Mensagem ao aluno',
  professionalNote: 'Nota ao profissional',
  content: '',
  modality: 'modalidade',
  estimatedMinutes: 'duração estimada',
  weeklyFrequency: 'frequência semanal',
  key: 'identificação',
  purpose: 'objetivo',
  title: 'título',
  durationSeconds: 'duração',
  exerciseId: 'exercício do catálogo',
  kind: 'tipo',
  loadKg: 'carga',
  reps: 'repetições',
  restSeconds: 'descanso',
  rir: 'repetições na reserva',
  target: 'alvo',
  terrain: 'terreno',
  workoutType: 'tipo de treino',
  energyKcal: 'calorias',
  proteinG: 'proteína',
  carbsG: 'carboidratos',
  fatG: 'gordura',
  fiberG: 'fibras',
  waterMl: 'água',
  min: 'mínimo',
  max: 'máximo',
  dueInWeeks: 'prazo',
  indicatorKey: 'indicador',
  name: 'nome',
  quantity: 'quantidade',
  unit: 'unidade',
};

const RAW_PATH = /^(?:\(raiz\)|[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*)$/;

export function describeFieldPath(path: string): string {
  const parts = path.split('.').filter(Boolean);
  const labels: string[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index] ?? '';
    const next = parts[index + 1];
    const segment = SEGMENTS[part];
    if (segment) {
      if (next !== undefined && /^\d+$/.test(next)) {
        labels.push(`${segment.item} ${Number(next) + 1}`);
        index += 1;
      } else {
        labels.push(segment.whole);
      }
      continue;
    }
    if (/^\d+$/.test(part)) {
      labels.push(`item ${Number(part) + 1}`);
      continue;
    }
    const field = FIELDS[part];
    if (field) labels.push(field);
  }
  const text = labels.join(' · ');
  if (!text) return 'Protocolo';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function describeAgentTask(taskId: string): string {
  return AGENT_TASK_LABELS[taskId] ?? 'Montagem automática do protocolo';
}

export function describeViolation(violation: { path: string; message: string }): string {
  return `${describeFieldPath(violation.path)}: ${violation.message.trim()}`;
}

const FAILURE_PREFIX = 'Não foi possível gerar o plano automaticamente:';
const LEGACY_MARKER = /o agente ([a-z_]+\.[a-z_]+) não produziu uma saída válida:?/;
const MARKER = 'não produziu uma proposta válida.';

export function formatAgentFailure(
  taskId: string,
  violations: readonly { path: string; message: string }[],
): string {
  const lines = violations.slice(0, 5).map((v) => `- ${describeViolation(v)}`);
  return [`${FAILURE_PREFIX} a etapa “${describeAgentTask(taskId)}” ${MARKER}`, ...lines].join(
    '\n',
  );
}

function humanizeProblem(problem: string): string {
  const colon = problem.indexOf(': ');
  if (colon > 0) {
    const head = problem.slice(0, colon);
    if (RAW_PATH.test(head)) {
      return describeViolation({ path: head, message: problem.slice(colon + 2) });
    }
  }
  return problem.trim();
}

export function splitAgentFailure(summary: string): { headline: string; problems: string[] } {
  const text = summary.trim();
  const legacy = LEGACY_MARKER.exec(text);
  if (legacy) {
    const headline = `${text.slice(0, legacy.index)}a etapa “${describeAgentTask(legacy[1] ?? '')}” ${MARKER}`;
    const rest = text.slice(legacy.index + legacy[0].length).trim();
    const problems = rest
      .split(/;\s+(?=(?:\(raiz\)|[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*): )/)
      .map((part) => part.trim().replace(/[;.]+$/, ''))
      .filter(Boolean)
      .map(humanizeProblem);
    return { headline, problems };
  }
  if (!text.startsWith(FAILURE_PREFIX)) return { headline: text, problems: [] };
  const [first = '', ...rest] = text.split('\n');
  return {
    headline: first.trim(),
    problems: rest
      .map((line) => line.replace(/^-\s*/, '').trim())
      .filter(Boolean)
      .map(humanizeProblem),
  };
}

export function humanizeCaseSummary(summary: string): string {
  if (!summary.trim().startsWith(FAILURE_PREFIX)) return humanizeSystemText(summary);
  const { headline, problems } = splitAgentFailure(summary);
  return problems.length > 0 ? `${headline} ${problems.join(' · ')}` : headline;
}
