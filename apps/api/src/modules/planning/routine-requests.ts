import { and, desc, eq, gt, isNotNull } from 'drizzle-orm';

import { DECLARED_GOAL_LABELS, declaredGoalKindSchema } from '@movivo/shared';

import { coachingProposals, domainEvents } from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';
import { modalityName } from './manual-protocol';

const ROUTINE_CHANGE_DELAY_MS = 10 * 60_000;
const OPEN_REQUESTS_MAX = 10;
const OPEN_REQUESTS_MAX_CHARS = 2_000;

type Payload = Readonly<Record<string, unknown>>;

export interface RoutineRequest {
  id: string;
  payload: Payload;
}

const askedByTeam = (payload: Payload) => payload.requestedBy === 'PROFESSIONAL';

const listed = (value: unknown): string[] =>
  typeof value === 'string' ? value.split(',').filter(Boolean) : [];

export function routineChangeDelay(payload: Payload): number {
  return askedByTeam(payload) ? 0 : ROUTINE_CHANGE_DELAY_MS;
}

function goalOf({ payload }: RoutineRequest): string | null {
  const goal = declaredGoalKindSchema.safeParse(payload.goalChangedTo);
  return goal.success ? DECLARED_GOAL_LABELS[goal.data] : null;
}

function requestText(request: RoutineRequest): string {
  const { payload } = request;
  const goal = goalOf(request);
  const added = listed(payload.modalityAdded).map(modalityName);
  const removed = listed(payload.modalitiesRemoved).map(modalityName);
  return [
    String(payload.instruction ?? '').trim(),
    added.length > 0 ? `(modalidade incluída: ${added.join(', ')})` : '',
    removed.length > 0 ? `(modalidade que saiu: ${removed.join(', ')})` : '',
    goal ? `(objetivo novo: ${goal})` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

const byWhom = (request: RoutineRequest) =>
  askedByTeam(request.payload) ? 'Profissional' : 'Aluno';

function newestThatFit(lines: readonly string[]): string[] {
  const kept: string[] = [];
  let size = 0;
  for (const line of [...lines].reverse()) {
    size += line.length;
    if (kept.length > 0 && size > OPEN_REQUESTS_MAX_CHARS) break;
    kept.unshift(line);
  }
  return kept;
}

export function routineRequestLines(requests: readonly RoutineRequest[]): string[] {
  const lines = requests
    .filter((request) => requestText(request) !== '')
    .map((request) => `${byWhom(request)}: ${requestText(request)}`);
  return newestThatFit([...new Set(lines.reverse())].reverse());
}

export function routineInstruction(requests: readonly RoutineRequest[]): string | undefined {
  const lines = routineRequestLines(requests);
  if (lines.length === 0) return undefined;
  return [
    'Mudanças pedidas para o treino e ainda não entregues, da mais antiga para a mais nova (se duas se contradizem, vale a mais nova):',
    ...lines.map((line) => `- ${line}`),
    'Atenda a todas. O que o plano atual já tem e não se relaciona com elas continua: fases, exercícios principais e o que o aluno já vinha progredindo.',
  ].join('\n');
}

export function nutritionInstructionFor(requests: readonly RoutineRequest[]): string {
  const goal = requests.map(goalOf).filter(Boolean).at(-1);
  return goal
    ? `O objetivo do aluno agora é "${goal}": energia, macronutrientes e cardápio seguem o objetivo novo. Mantenha os horários das refeições e os alimentos que já funcionam para ele.`
    : 'Mantenha a base do plano alimentar atual; ajuste só o que o novo volume de treino pedir.';
}

export async function openRoutineRequests(
  tx: TenantTransaction,
  userId: string,
): Promise<RoutineRequest[]> {
  const [delivered] = await tx
    .select({ at: coachingProposals.createdAt })
    .from(coachingProposals)
    .where(
      and(
        eq(coachingProposals.userId, userId),
        eq(coachingProposals.actionType, 'PUBLISH_TRAINING_PLAN'),
        eq(coachingProposals.status, 'ACCEPTED'),
        isNotNull(coachingProposals.modelRunId),
      ),
    )
    .orderBy(desc(coachingProposals.createdAt))
    .limit(1);
  const requests = await tx
    .select({ id: domainEvents.id, payload: domainEvents.payload })
    .from(domainEvents)
    .where(
      and(
        eq(domainEvents.userId, userId),
        eq(domainEvents.type, 'RoutineChangeRequested'),
        delivered ? gt(domainEvents.occurredAt, delivered.at) : undefined,
      ),
    )
    .orderBy(desc(domainEvents.occurredAt))
    .limit(OPEN_REQUESTS_MAX);
  return requests.reverse();
}
