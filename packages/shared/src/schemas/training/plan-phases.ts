import type { PlanPhase } from './plan.schema';

export interface PhaseRow {
  weeks: string;
  name: string;
  focus: string;
  lightWeek: string | null;
}

export function phasesHint(phases: readonly PlanPhase[]): string | undefined {
  return phases.length > 1
    ? 'Os treinos da semana são os mesmos do começo ao fim. O que muda em cada fase está aqui.'
    : undefined;
}

export function phaseRows(phases: readonly PlanPhase[]): PhaseRow[] {
  let done = 0;
  return phases.map((phase) => {
    const first = done + 1;
    done += phase.weeks;
    return {
      weeks: first === done ? `Semana ${first}` : `Semanas ${first} a ${done}`,
      name: phase.name,
      focus: phase.focus,
      lightWeek:
        phase.endsWithDeload && phase.mesocycle !== 'DELOAD'
          ? `A semana ${done} é mais leve: menos volume e mais folga em cada série. O link do dia já mostra o treino ajustado.`
          : null,
    };
  });
}
