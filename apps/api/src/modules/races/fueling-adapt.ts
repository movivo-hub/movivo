import type { Ergogenic, FuelingFeedback, FuelingLimits } from '@movivo/shared';

export interface FuelingTargets {
  carbGPerHour: number;
  fluidMlPerHour: number;
  sodiumMgPerHour: number;
}

export interface TrialAdaptation {
  targets: FuelingTargets;
  dropErgogenic: Ergogenic | null;
  repeatStage: boolean;
  sweatRateMlPerHour: number | null;
  notes: string[];
}

const SEVERE_GI = 6;
const MILD_GI = 3;
const CARB_STEP_DOWN = 15;
const CARB_STEP_UP = 10;
const SODIUM_STEP = 150;
const FLUID_STEP = 150;
const ERGOGENIC_INTOLERANCE = new Set(['JITTERS', 'HEADACHE', 'NAUSEA', 'DIARRHEA', 'URGENCY']);

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

export function sweatRateOf(feedback: FuelingFeedback): number | null {
  const { weightBeforeKg, weightAfterKg, durationMinutes } = feedback;
  if (!weightBeforeKg || !weightAfterKg || !durationMinutes) return null;
  const lostMl = (weightBeforeKg - weightAfterKg) * 1000 + (feedback.fluidTakenMl ?? 0);
  const rate = Math.round(lostMl / (durationMinutes / 60));
  return rate >= 100 && rate <= 3_500 ? rate : null;
}

export function adaptAfterTrial(input: {
  targets: FuelingTargets;
  limits: FuelingLimits;
  feedback: FuelingFeedback;
  testedErgogenic: Ergogenic | null;
  maxBodyMassLossPct: number;
}): TrialAdaptation {
  const { feedback, limits } = input;
  const targets = { ...input.targets };
  const notes: string[] = [];
  const sweatRate = sweatRateOf(feedback);

  if (feedback.followedPlan === 'NO') {
    return {
      targets,
      dropErgogenic: null,
      repeatStage: true,
      sweatRateMlPerHour: sweatRate,
      notes: ['O teste não foi feito como planejado: a etapa se repete no próximo treino longo.'],
    };
  }

  let dropErgogenic: Ergogenic | null = null;
  const severe =
    feedback.giDistress >= SEVERE_GI ||
    feedback.symptoms.some((s) => s === 'NAUSEA' || s === 'DIARRHEA' || s === 'URGENCY');
  if (
    input.testedErgogenic &&
    (feedback.giDistress >= SEVERE_GI ||
      feedback.symptoms.some((symptom) => ERGOGENIC_INTOLERANCE.has(symptom)))
  ) {
    dropErgogenic = input.testedErgogenic;
    notes.push('O recurso testado não caiu bem: ele sai do protocolo da prova.');
  } else if (severe) {
    const next = clamp(targets.carbGPerHour - CARB_STEP_DOWN, 0, limits.carbGPerHour.max);
    if (next !== targets.carbGPerHour) {
      notes.push(
        `Desconforto no estômago: carboidrato baixa de ${targets.carbGPerHour} para ${next} g por hora, em doses menores e mais frequentes, sempre com água.`,
      );
      targets.carbGPerHour = next;
    }
  } else if (feedback.giDistress >= MILD_GI) {
    notes.push(
      'Desconforto leve: a quantidade se mantém, dividida em doses menores e mais frequentes.',
    );
  } else if (feedback.energyLate <= 2 && feedback.followedPlan === 'FULL') {
    const next = clamp(targets.carbGPerHour + CARB_STEP_UP, 0, limits.carbGPerHour.max);
    if (next !== targets.carbGPerHour) {
      notes.push(
        `Estômago tranquilo e energia baixa no fim: carboidrato sobe de ${targets.carbGPerHour} para ${next} g por hora.`,
      );
      targets.carbGPerHour = next;
    }
  }

  if (feedback.muscleCramps) {
    const next = clamp(targets.sodiumMgPerHour + SODIUM_STEP, 0, limits.sodiumMgPerHour.max);
    if (next !== targets.sodiumMgPerHour) {
      notes.push(`Câimbra: sódio sobe para ${next} mg por hora.`);
      targets.sodiumMgPerHour = next;
    }
  }

  const { weightBeforeKg, weightAfterKg } = feedback;
  if (weightBeforeKg && weightAfterKg) {
    const lossPct = ((weightBeforeKg - weightAfterKg) / weightBeforeKg) * 100;
    if (lossPct > input.maxBodyMassLossPct) {
      const next = clamp(targets.fluidMlPerHour + FLUID_STEP, 0, limits.fluidMlPerHour.max);
      notes.push(
        `Perda de ${lossPct.toFixed(1).replace('.', ',')}% do peso: líquido sobe para ${next} ml por hora.`,
      );
      targets.fluidMlPerHour = next;
    } else if (lossPct < 0) {
      const next = clamp(targets.fluidMlPerHour - FLUID_STEP, 0, limits.fluidMlPerHour.max);
      notes.push(
        `Você terminou mais pesado do que começou: líquido baixa para ${next} ml por hora (beber além do suor também faz mal).`,
      );
      targets.fluidMlPerHour = next;
    }
  }

  if (sweatRate !== null) {
    notes.push(`Taxa de suor medida: cerca de ${sweatRate} ml por hora.`);
  }
  if (notes.length === 0) {
    notes.push('Tudo dentro do esperado: o protocolo segue como está.');
  }
  return { targets, dropErgogenic, repeatStage: false, sweatRateMlPerHour: sweatRate, notes };
}

export function scaleTrial(
  targets: FuelingTargets,
  focus: 'TOLERANCE' | 'TARGET' | 'ERGOGENIC' | 'REHEARSAL',
): FuelingTargets {
  const factor = focus === 'TOLERANCE' ? 0.5 : 1;
  return {
    carbGPerHour: Math.round((targets.carbGPerHour * factor) / 5) * 5,
    fluidMlPerHour: targets.fluidMlPerHour,
    sodiumMgPerHour: targets.sodiumMgPerHour,
  };
}
