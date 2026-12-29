import type { StudentNow } from '../time/student-clock';
import type { StateSlice } from './agent-task';

type SheetSection = 'profile' | 'plan' | 'health' | 'preferences' | 'memory';
type DaySection = 'schedule' | 'meals' | 'recent';

interface Placement {
  label: string;
  sheet?: SheetSection;
  day?: DaySection;
  dayFields?: readonly string[];
}

const CONVERSATION_PLACEMENT: Placement = {
  label: 'Conversa',
  sheet: 'memory',
  day: 'recent',
  dayFields: ['replyingTo'],
};

const PLACEMENT: Readonly<Record<StateSlice, Placement>> = {
  identity: { label: 'Identidade', sheet: 'profile' },
  goals: { label: 'Objetivo', sheet: 'profile' },
  body: { label: 'Medidas', sheet: 'profile' },
  bodyComposition: { label: 'Avaliação física', sheet: 'profile' },
  training: {
    label: 'Treino',
    sheet: 'plan',
    day: 'schedule',
    dayFields: ['next7Days', 'notDoneLast7Days', 'last21Days', 'lastLoads'],
  },
  nutrition: { label: 'Nutrição', sheet: 'plan', day: 'meals', dayFields: ['today', 'last7Days'] },
  restrictions: { label: 'Restrições', sheet: 'health' },
  availability: { label: 'Disponibilidade', sheet: 'health' },
  safety: { label: 'Saúde', sheet: 'health' },
  cycle: { label: 'Ciclo menstrual', sheet: 'health' },
  preferences: { label: 'Preferências', sheet: 'preferences' },
  memory: { label: 'Memória', sheet: 'memory' },
  recentDecisions: { label: 'Decisões recentes', sheet: 'memory' },
  followUp: { label: 'Acompanhamento da semana', sheet: 'memory' },
  conversation: CONVERSATION_PLACEMENT,
  conversationWindow: CONVERSATION_PLACEMENT,
  adherence: { label: 'Adesão', day: 'recent' },
  observations: { label: 'Observações', day: 'recent' },
  commitments: { label: 'Compromissos', day: 'recent' },
  outreach: { label: 'Mensagens enviadas pela MOVIVO', day: 'recent' },
  dayDigests: { label: 'Resumo dos últimos dias', day: 'recent' },
};

const SHEET_SECTIONS: readonly (readonly [SheetSection, string])[] = [
  ['profile', 'Perfil e objetivo'],
  ['plan', 'Plano ativo'],
  ['health', 'Restrições e saúde'],
  ['preferences', 'Preferências'],
  ['memory', 'Memória'],
];

const DAY_SECTIONS: readonly (readonly [DaySection, string])[] = [
  ['schedule', 'Agenda e treinos'],
  ['meals', 'Refeições'],
  ['recent', 'Observações recentes'],
];

export const SHEET_TITLE = '# Ficha do aluno';
export const DAY_TITLE = '# Hoje';
export const NOTHING_RECORDED = 'nada registrado';
const INDENT = '  ';
const FIELD_SEPARATOR = '; ';

type Slices = Readonly<Partial<Record<StateSlice, unknown>>>;
type Fields = Record<string, unknown>;

function isRecord(value: unknown): value is Fields {
  return (
    value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)
  );
}

function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined || value === '') return true;
  if (Array.isArray(value)) return value.every(isEmpty);
  if (isRecord(value)) return Object.values(value).every(isEmpty);
  return false;
}

function scalar(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

function isToken(value: unknown): boolean {
  return typeof value !== 'object' && !/\s/.test(String(value));
}

function entryLines(key: string, value: unknown, depth: number): string[] {
  if (isEmpty(value)) return [];
  const pad = INDENT.repeat(depth);
  if (Array.isArray(value)) {
    const items = value.filter((item) => !isEmpty(item));
    if (items.every(isToken)) return [`${pad}${key}: ${items.map(scalar).join(', ')}`];
    return [`${pad}${key}:`, ...items.flatMap((item) => itemLines(item, depth))];
  }
  if (isRecord(value)) return [`${pad}${key}:`, ...recordLines(value, depth + 1)];
  return [`${pad}${key}: ${scalar(value)}`];
}

function isFlat(value: unknown): boolean {
  return Array.isArray(value) ? value.every(isToken) : !isRecord(value);
}

function flatLine(value: Fields): string {
  return Object.entries(value)
    .filter(([, child]) => !isEmpty(child))
    .map(
      ([key, child]) =>
        `${key}: ${Array.isArray(child) ? child.map(scalar).join(', ') : scalar(child)}`,
    )
    .join(FIELD_SEPARATOR);
}

function itemLines(item: unknown, depth: number): string[] {
  const pad = INDENT.repeat(depth);
  if (!isRecord(item)) return [`${pad}- ${scalar(item)}`];
  if (Object.values(item).every(isFlat)) return [`${pad}- ${flatLine(item)}`];
  const [first = '', ...rest] = recordLines(item, depth + 1);
  return [`${pad}- ${first.trimStart()}`, ...rest];
}

function recordLines(value: Fields, depth: number): string[] {
  return Object.entries(value).flatMap(([key, child]) => entryLines(key, child, depth));
}

function bodyOf(value: unknown): string {
  if (isEmpty(value)) return NOTHING_RECORDED;
  if (isRecord(value)) return recordLines(value, 0).join('\n');
  if (Array.isArray(value)) return value.flatMap((item) => itemLines(item, 0)).join('\n');
  return scalar(value);
}

function split(value: unknown, fields: readonly string[]): { kept: unknown; moved: Fields } {
  if (!isRecord(value)) return { kept: value, moved: {} };
  const kept: Fields = {};
  const moved: Fields = {};
  for (const [key, child] of Object.entries(value)) {
    if (fields.includes(key)) moved[key] = child;
    else kept[key] = child;
  }
  return { kept, moved };
}

interface Part {
  label: string;
  value: unknown;
}

function partsBySection(slices: Slices) {
  const sheet = new Map<SheetSection, Part[]>();
  const day = new Map<DaySection, Part[]>();
  const add = <S>(map: Map<S, Part[]>, section: S, part: Part) =>
    map.set(section, [...(map.get(section) ?? []), part]);
  for (const [slice, placement] of Object.entries(PLACEMENT) as [StateSlice, Placement][]) {
    if (!(slice in slices)) continue;
    const value = slices[slice];
    const { kept, moved } = split(value, placement.dayFields ?? []);
    if (placement.sheet) add(sheet, placement.sheet, { label: placement.label, value: kept });
    if (placement.day && (!placement.sheet || !isEmpty(moved))) {
      add(day, placement.day, { label: placement.label, value: placement.sheet ? moved : value });
    }
  }
  return { sheet, day };
}

function sectionsText<S>(
  title: string,
  order: readonly (readonly [S, string])[],
  parts: Map<S, Part[]>,
  lead: readonly string[] = [],
): string {
  const blocks = [...lead];
  for (const [section, heading] of order) {
    const inSection = parts.get(section);
    if (!inSection) continue;
    blocks.push(
      `## ${heading}`,
      ...inSection.map((part) => `### ${part.label}\n${bodyOf(part.value)}`),
    );
  }
  return [title, ...blocks].join('\n\n');
}

export function studentSheet(slices: Slices, now?: StudentNow): { sheet: string; day: string } {
  const { sheet, day } = partsBySection(slices);
  const lead = now ? [`## Agora\n${bodyOf(now)}`] : [];
  return {
    sheet: sectionsText(SHEET_TITLE, SHEET_SECTIONS, sheet),
    day: sectionsText(DAY_TITLE, DAY_SECTIONS, day, lead),
  };
}
