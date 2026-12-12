import type {
  AvailabilityWindow,
  CoachedModality,
  PlanSession,
  TrainingPlanStructure,
  Weekday,
} from '@movivo/shared';

import type { Violation } from '../../../core/agents/agent-task';
import { isHeavyLower, isIntense, loadedLowerGroups, weeklyLoad } from './load';
import { deviation, excess } from './methodology-guard';
import { hybridRulesFor, type HybridRules } from './params';
import { addDays, mondayOf, planWeek, type WeekOccurrence, type WindowOfDay } from './week-planner';

const WEEKDAYS: readonly Weekday[] = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

export interface PlanCheckContext {
  windows: readonly AvailabilityWindow[];
  maxSessionsPerWeek: number;
  externalFixedDays: Readonly<Record<string, readonly Weekday[]>>;
  focus: readonly CoachedModality[];
  rules: HybridRules;
  minEasyDaysBetweenIntense: number;
  recentWeeklyLoad: number | null;
  startsOn: string;
}

export function windowsByWeekday(
  windows: readonly AvailabilityWindow[],
): Partial<Record<Weekday, WindowOfDay[]>> {
  const out: Partial<Record<Weekday, WindowOfDay[]>> = {};
  for (const w of windows) {
    (out[w.weekday] ??= []).push({ slot: w.slot, maxMinutes: w.maxMinutes });
  }
  return out;
}

export function occurrencesOf(
  sessions: readonly PlanSession[],
  externalFixedDays: PlanCheckContext['externalFixedDays'],
  weekStart: string,
): WeekOccurrence[] {
  const out: WeekOccurrence[] = [];
  for (const session of sessions) {
    const fixedDays =
      externalFixedDays[session.key] ??
      (session.content.modality === 'EXTERNAL_SPORT' ? [] : session.weekdays) ??
      [];
    for (let i = 0; i < session.weeklyFrequency; i += 1) {
      const weekday = fixedDays[i];
      out.push({
        planSessionKey: session.key,
        occurrence: i + 1,
        priority: session.priority,
        minutes: session.estimatedMinutes,
        intense: isIntense(session),
        heavyLower: isHeavyLower(session),
        lowerGroups: loadedLowerGroups(session),
        intenseRun: session.content.modality === 'RUNNING' && isIntense(session),
        strength: session.content.modality === 'STRENGTH',
        fixedOn: weekday ? addDays(weekStart, WEEKDAYS.indexOf(weekday)) : undefined,
      });
    }
  }
  return out;
}

export function checkTrainingPlan(
  plan: TrainingPlanStructure,
  context: PlanCheckContext,
): Violation[] {
  const violations: Violation[] = [];
  const modalities = plan.sessions.map((s) => s.content.modality);
  const rules = hybridRulesFor(context.rules, modalities);
  const coached = plan.sessions.filter((s) => s.content.modality !== 'EXTERNAL_SPORT');
  const coachedPerWeek = coached.reduce((sum, s) => sum + s.weeklyFrequency, 0);

  if (coachedPerWeek > context.maxSessionsPerWeek) {
    violations.push({
      path: 'sessions',
      message: `${coachedPerWeek} sessões por semana passam do que o aluno sustenta (${context.maxSessionsPerWeek})`,
    });
  }
  for (const modality of context.focus) {
    if (!plan.sessions.some((s) => s.content.modality === modality)) {
      violations.push({
        path: 'sessions',
        message: `a modalidade ${modality} está no foco da estratégia, mas não tem nenhuma sessão`,
      });
    }
  }
  const keys = plan.sessions.filter((s) => s.priority === 'KEY').length;
  if (keys === 0)
    violations.push({ path: 'sessions', message: 'o plano precisa de ao menos uma sessão-chave' });
  if (keys > 4) {
    violations.push(deviation('sessions', `${keys} sessões-chave; a orientação é no máximo 4`));
  }

  const load = weeklyLoad(plan.sessions);
  if (
    context.recentWeeklyLoad !== null &&
    context.recentWeeklyLoad > 0 &&
    rules.weeklyLoadIncreaseMaxPct !== null
  ) {
    const ceiling = context.recentWeeklyLoad * (1 + rules.weeklyLoadIncreaseMaxPct / 100);
    if (load > ceiling) {
      violations.push(
        excess(
          'sessions',
          `carga semanal prevista (${load}) passa de ${rules.weeklyLoadIncreaseMaxPct}% sobre a média recente (${Math.round(context.recentWeeklyLoad)})`,
          load - context.recentWeeklyLoad,
          ceiling - context.recentWeeklyLoad,
        ),
      );
    }
  }

  violations.push(...pinnedDaysViolations(plan.sessions, { ...context, rules }));
  violations.push(...combinationViolations(plan, context));

  const weekStart = mondayOf(context.startsOn);
  const week = planWeek({
    weekStart,
    notBefore: weekStart,
    windows: windowsByWeekday(context.windows),
    occurrences: occurrencesOf(plan.sessions, context.externalFixedDays, weekStart),
    rules: context.rules,
    minEasyDaysBetweenIntense: context.minEasyDaysBetweenIntense,
    modalities,
    combinations: plan.combinations,
  });
  if (week.relaxedSpacing) {
    violations.push(
      deviation(
        'sessions',
        'para caber na semana do aluno, alguns treinos fortes ficaram mais próximos do que a metodologia indica (intensos ou inferiores pesados com menos descanso entre eles)',
      ),
    );
  }
  const byKey = new Map(plan.sessions.map((s) => [s.key, s]));
  for (const dropped of week.dropped) {
    const priority = byKey.get(dropped.planSessionKey)?.priority;
    if (priority === 'KEY' || priority === 'IMPORTANT') {
      violations.push({
        path: 'sessions',
        message: `a sessão ${dropped.planSessionKey} (${priority}) não cabe na semana do aluno: ${dropped.reason}`,
      });
    } else if (priority === 'COMPLEMENTARY') {
      violations.push({
        path: 'sessions',
        message: `a sessão complementar ${dropped.planSessionKey} nunca entraria na agenda (${dropped.reason}): tire-a do plano ou reduza a frequência dela`,
      });
    }
  }
  return violations;
}

function pinnedDaysViolations(
  sessions: readonly PlanSession[],
  context: PlanCheckContext,
): Violation[] {
  const violations: Violation[] = [];
  const windows = windowsByWeekday(context.windows);
  const perDay = new Map<Weekday, number>();
  for (const session of sessions) {
    if (session.content.modality === 'EXTERNAL_SPORT' || !session.weekdays) continue;
    for (const weekday of session.weekdays) {
      const fits = (windows[weekday] ?? []).some((w) => w.maxMinutes >= session.estimatedMinutes);
      if (!fits) {
        violations.push({
          path: 'sessions',
          message: `${session.title}: o aluno não tem horário livre de ${session.estimatedMinutes} min na ${WEEKDAY_NAME[weekday]}`,
        });
      }
      perDay.set(weekday, (perDay.get(weekday) ?? 0) + 1);
    }
  }
  for (const [weekday, count] of perDay) {
    if (count > MAX_SESSIONS_PER_DAY) {
      violations.push({
        path: 'sessions',
        message: `${count} treinos na ${WEEKDAY_NAME[weekday]}; o máximo seguro é ${MAX_SESSIONS_PER_DAY} por dia`,
      });
    } else if (count > 1 && !context.rules.allowTwoSessionsSameDay) {
      violations.push(
        deviation(
          'sessions',
          `${count} treinos na ${WEEKDAY_NAME[weekday]}; a metodologia indica um por dia`,
        ),
      );
    }
  }
  return violations;
}

const MAX_SESSIONS_PER_DAY = 2;

function combinationViolations(
  plan: TrainingPlanStructure,
  context: PlanCheckContext,
): Violation[] {
  const violations: Violation[] = [];
  const byKey = new Map(plan.sessions.map((s) => [s.key, s]));
  const longestWindow = Math.max(0, ...context.windows.map((w) => w.maxMinutes));
  (plan.combinations ?? []).forEach((combination, index) => {
    const path = `combinations.${index}`;
    const [first, second] = combination.keys.map((key) => byKey.get(key));
    if (!first || !second) {
      violations.push({
        path,
        message: `a combinação ${combination.keys.join(' + ')} cita sessão que não está no plano`,
      });
      return;
    }
    if (first.content.modality === second.content.modality) {
      violations.push({
        path,
        message: `${first.title} e ${second.title} são da mesma modalidade: a sessão combinada junta modalidades diferentes`,
      });
    }
    if (combination.weeklyFrequency > Math.min(first.weeklyFrequency, second.weeklyFrequency)) {
      violations.push({
        path: `${path}.weeklyFrequency`,
        message: `a combinação acontece ${combination.weeklyFrequency}× por semana, mais do que ${first.title} (${first.weeklyFrequency}×) ou ${second.title} (${second.weeklyFrequency}×)`,
      });
    }
    const minutes = first.estimatedMinutes + second.estimatedMinutes;
    if (minutes > longestWindow) {
      violations.push({
        path,
        message: `${first.title} + ${second.title} somam ${minutes} min e o aluno tem no máximo ${longestWindow} min por janela: encurte uma delas ou não combine`,
      });
    }
    const heavyWithIntenseRun =
      [first, second].some((s) => isHeavyLower(s)) &&
      [first, second].some((s) => s.content.modality === 'RUNNING' && isIntense(s));
    if (heavyWithIntenseRun) {
      violations.push(
        deviation(
          path,
          `${first.title} + ${second.title}: inferiores pesados e corrida intensa na mesma janela; a metodologia separa os dois`,
        ),
      );
    }
  });
  return violations;
}

const WEEKDAY_NAME: Readonly<Record<Weekday, string>> = {
  MON: 'segunda-feira',
  TUE: 'terça-feira',
  WED: 'quarta-feira',
  THU: 'quinta-feira',
  FRI: 'sexta-feira',
  SAT: 'sábado',
  SUN: 'domingo',
};
