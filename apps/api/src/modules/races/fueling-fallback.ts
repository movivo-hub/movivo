import {
  ERGOGENIC_LABELS,
  type FuelingLimits,
  type FuelingProtocol,
  type FuelingProtocolStage,
  type FuelingStep,
  type FuelingTrialPlan,
} from '@movivo/shared';

import { scaleTrial, type FuelingTargets } from './fueling-adapt';

const mid = (range: { min: number; max: number }, step: number) =>
  Math.round((range.min + range.max) / 2 / step) * step;

const ERGOGENIC_TIMING = {
  CAFFEINE: '45 min antes da largada, com água',
  SODIUM_BICARBONATE: '90 a 120 min antes, dividido em 3 doses com a refeição',
  NITRATE: '2 a 3 h antes, em suco de beterraba concentrado',
} as const;

export function defaultTargets(limits: FuelingLimits): FuelingTargets {
  return {
    carbGPerHour: mid(limits.carbGPerHour, 5),
    fluidMlPerHour: mid(limits.fluidMlPerHour, 50),
    sodiumMgPerHour: mid(limits.sodiumMgPerHour, 50),
  };
}

export function fallbackProtocol(
  limits: FuelingLimits,
  stage: FuelingProtocolStage,
  previous: FuelingProtocol | null,
): FuelingProtocol {
  const targets = previous?.targets ?? defaultTargets(limits);
  const ergogenics =
    stage === 'FINAL'
      ? (previous?.ergogenics ?? []).filter((e) => limits.ergogenics.some((l) => l.kind === e.kind))
      : limits.ergogenics.map((e) => ({
          kind: e.kind,
          dose: `${e.dose.min} ${e.unit}`,
          timing: ERGOGENIC_TIMING[e.kind],
        }));
  const steps: FuelingStep[] = [];
  if (limits.carbLoading) {
    steps.push({
      phase: 'DAYS_BEFORE',
      when: `${limits.carbLoading.days} dia(s) antes`,
      instruction: `Aumente o carboidrato para ${limits.carbLoading.gPerKgPerDay.min} a ${limits.carbLoading.gPerKgPerDay.max} g por kg ao dia (arroz, massas, pães, batata, frutas), com menos fibra e gordura na véspera.`,
      items: [],
    });
  }
  steps.push({
    phase: 'RACE_MORNING',
    when: `${limits.preRaceMeal.hoursBefore.max} h antes da largada`,
    instruction: `Refeição pré-prova conhecida, com ${limits.preRaceMeal.carbGPerKg.min} a ${limits.preRaceMeal.carbGPerKg.max} g de carboidrato por kg, pouca fibra e pouca gordura, e água.`,
    items: [
      { name: 'Pão ou tapioca com mel', amount: '1 porção' },
      { name: 'Banana', amount: '1 unidade' },
      { name: 'Água', amount: '300 a 500 ml' },
    ],
  });
  if (targets.carbGPerHour > 0 || targets.fluidMlPerHour > 0) {
    steps.push({
      phase: 'DURING',
      when: 'a cada 20 a 30 min',
      instruction: `Divida a hora em pequenas doses: cerca de ${targets.carbGPerHour} g de carboidrato, ${targets.fluidMlPerHour} ml de líquido e ${targets.sodiumMgPerHour} mg de sódio por hora, sempre o que foi testado nos treinos.`,
      items:
        targets.carbGPerHour > 0
          ? [
              { name: 'Gel de carboidrato', amount: '1 a cada 30 min' },
              { name: 'Água ou bebida esportiva', amount: '150 a 250 ml por vez' },
            ]
          : [{ name: 'Água', amount: '150 a 250 ml por vez' }],
    });
  }
  steps.push({
    phase: 'AFTER',
    when: 'até 1 h depois',
    instruction:
      'Recupere com carboidrato e proteína (refeição ou lanche) e reponha o líquido aos poucos.',
    items: [],
  });
  const trials: FuelingTrialPlan[] = [];
  if (stage === 'INITIAL' && limits.trialsRequired > 0) {
    const focuses: FuelingTrialPlan['focus'][] = [];
    if (targets.carbGPerHour > 0) focuses.push('TOLERANCE');
    for (let i = 0; focuses.length < limits.trialsRequired - 1 && i < ergogenics.length; i += 1) {
      focuses.push('ERGOGENIC');
    }
    while (focuses.length < limits.trialsRequired - 1) focuses.push('TARGET');
    if (focuses.length < limits.trialsRequired) focuses.push('REHEARSAL');
    let ergogenicIndex = 0;
    focuses.slice(0, limits.trialsRequired).forEach((focus, index) => {
      const scaled = scaleTrial(targets, focus);
      const ergogenic = focus === 'ERGOGENIC' ? (ergogenics[ergogenicIndex++]?.kind ?? null) : null;
      trials.push({
        stage: index + 1,
        focus: limits.trialsRequired === 1 ? 'REHEARSAL' : focus,
        session: ergogenic === 'SODIUM_BICARBONATE' ? 'QUALITY' : 'LONG',
        ...scaled,
        ergogenic,
        instructions: ergogenic
          ? `Teste ${ERGOGENIC_LABELS[ergogenic].toLowerCase()} no início da faixa (${ergogenics.find((e) => e.kind === ergogenic)?.dose}), ${ERGOGENIC_TIMING[ergogenic]}.`
          : focus === 'TOLERANCE'
            ? 'Use metade do carboidrato da prova, em doses pequenas, para o estômago se acostumar.'
            : 'Faça tudo como no dia da prova: refeição antes, horários e as mesmas marcas de gel e bebida.',
      });
    });
    const tested = new Set(trials.map((t) => t.ergogenic));
    ergogenics.splice(0, ergogenics.length, ...ergogenics.filter((e) => tested.has(e.kind)));
  }
  return {
    summary:
      'Protocolo para a prova com base nas faixas da nossa metodologia e no seu peso. Ele é testado nos treinos e ajustado pelo que o seu corpo mostrar.',
    targets,
    steps,
    ergogenics,
    trials,
    cautions: [
      'Se o estômago incomodar, reduza a dose e divida em porções menores.',
      'Não beba além do que perde no suor.',
    ],
    professionalNote:
      'Protocolo de reserva montado pelo sistema (o agente de nutrição não entregou saída válida). Revise as escolhas de alimentos e doses.',
  };
}
