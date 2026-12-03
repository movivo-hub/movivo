import {
  ERGOGENIC_LABELS,
  FUELING_TRIAL_FOCUS_LABELS,
  formatRaceDistance,
  formatRaceTime,
  type FuelingProtocol,
  type FuelingProtocolStage,
  type FuelingTrialPlan,
  type RaceDetails,
} from '@movivo/shared';

const NOTHING_NEW =
  'Regra de ouro: nada novo no dia da prova. Tudo o que você vai usar é testado antes nos treinos.';

function dateLabel(date: string): string {
  const [y, m, d] = date.split('-');
  return `${d}/${m}/${y}`;
}

export function raceTitle(details: Pick<RaceDetails, 'name' | 'distanceMeters' | 'date'>): string {
  return `${details.name} (${formatRaceDistance(details.distanceMeters)}, ${dateLabel(details.date)})`;
}

function targetsLine(protocol: FuelingProtocol): string {
  const t = protocol.targets;
  const parts = [
    t.carbGPerHour > 0 ? `${t.carbGPerHour} g de carboidrato` : null,
    t.fluidMlPerHour > 0 ? `${t.fluidMlPerHour} ml de líquido` : null,
    t.sodiumMgPerHour > 0 ? `${t.sodiumMgPerHour} mg de sódio` : null,
  ].filter(Boolean);
  return parts.length > 0 ? `Por hora de prova: ${parts.join(', ')}.` : '';
}

export function trialLine(trial: FuelingTrialPlan): string {
  const what = [
    trial.carbGPerHour > 0 ? `${trial.carbGPerHour} g/h de carboidrato` : null,
    trial.fluidMlPerHour > 0 ? `${trial.fluidMlPerHour} ml/h de líquido` : null,
    trial.sodiumMgPerHour > 0 ? `${trial.sodiumMgPerHour} mg/h de sódio` : null,
    trial.ergogenic ? ERGOGENIC_LABELS[trial.ergogenic].toLowerCase() : null,
  ].filter(Boolean);
  return `${FUELING_TRIAL_FOCUS_LABELS[trial.focus]}${what.length > 0 ? `: ${what.join(', ')}` : ''}.`;
}

export function fuelingDeliveryText(input: {
  firstName: string | null;
  details: RaceDetails;
  protocol: FuelingProtocol;
  stage: FuelingProtocolStage;
}): string[] {
  const { protocol, details } = input;
  const hi = input.firstName ? `${input.firstName}, ` : '';
  if (input.stage === 'FINAL') {
    return [
      `${hi}o seu protocolo de suplementação para ${raceTitle(details)} está pronto, ajustado pelo que os testes nos treinos mostraram.`,
      [protocol.summary, targetsLine(protocol)].filter(Boolean).join(' '),
      `${NOTHING_NEW} O passo a passo completo está no PDF.`,
    ];
  }
  const first = protocol.trials[0];
  return [
    `${hi}preparei o seu protocolo de suplementação para ${raceTitle(details)}.`,
    [protocol.summary, targetsLine(protocol)].filter(Boolean).join(' '),
    protocol.trials.length > 0 && first
      ? `${NOTHING_NEW} Vamos testar em ${protocol.trials.length} treino(s), um passo de cada vez. O primeiro é ${trialLine(first).toLowerCase()} Eu te aviso na véspera, e depois do treino você me conta como foi.`
      : `${NOTHING_NEW} Como a prova está perto, use só o que você já está acostumado nos treinos.`,
  ];
}

export function trialReminderText(input: {
  trial: FuelingTrialPlan;
  sessionTitle: string;
  totalTrials: number;
}): string {
  const { trial } = input;
  return [
    `Amanhã, no treino "${input.sessionTitle}", é dia de testar a suplementação da prova (teste ${trial.stage} de ${input.totalTrials}).`,
    trialLine(trial),
    trial.instructions,
    'Se puder, pese-se antes e depois do treino (com pouca roupa) e anote quanto bebeu: assim medimos o seu suor e acertamos a hidratação.',
  ].join(' ');
}

export function feedbackRequestText(trial: FuelingTrialPlan): string {
  return `Como foi o teste da suplementação no treino de hoje (${FUELING_TRIAL_FOCUS_LABELS[trial.focus].toLowerCase()})? Me conta: conseguiu seguir o plano, como ficou o estômago (de 0 a 10), como estava a energia no fim e, se pesou, o peso antes e depois e quanto bebeu.`;
}

export function feedbackAckText(notes: readonly string[], next: FuelingTrialPlan | null): string {
  return [
    'Obrigado pelo retorno, já registrei.',
    ...notes,
    next
      ? `Próximo teste: ${trialLine(next).toLowerCase()}`
      : 'Os testes terminaram: agora eu monto o protocolo final da prova com tudo o que aprendemos.',
  ].join(' ');
}

export function raceResultText(
  details: RaceDetails,
  resultSeconds: number,
  plannedSeconds: number | null,
): string {
  const compare =
    plannedSeconds === null
      ? ''
      : resultSeconds <= plannedSeconds
        ? ` Ficou dentro da meta realista que traçamos (${formatRaceTime(plannedSeconds)}).`
        : ` A meta realista era ${formatRaceTime(plannedSeconds)}: a diferença vira aprendizado para a próxima.`;
  return `Parabéns por completar ${raceTitle(details)} em ${formatRaceTime(resultSeconds)}!${compare} Agora vêm alguns dias de recuperação e o seu plano é ajustado para a próxima fase. Esse tempo vira a nova referência para as próximas metas.`;
}

export function raceCanceledText(details: RaceDetails): string {
  return `Tudo bem, tirei ${raceTitle(details)} do seu planejamento. O seu plano volta a focar na sua evolução, e quando quiser marcar outra prova é só me contar.`;
}

export function raceUpdatedText(details: RaceDetails): string {
  return `Atualizei os dados de ${raceTitle(details)} e refiz a análise da sua preparação.`;
}

export function calibrationReminderText(sessionTitle: string): string {
  return [
    `Amanhã, no treino "${sessionTitle}", vamos fazer um teste rápido para calibrar a sua preparação para a prova.`,
    'Aqueça 10 a 15 minutos trotando, depois corra 3 km no melhor ritmo que você consegue manter do início ao fim (forte, mas sem tiro no final), e desaqueça 10 minutos.',
    'Registre com o relógio, o Strava ou na página do treino: com esse tempo eu acerto os seus ritmos e a meta realista. Se sentir dor, pare e me conte.',
  ].join(' ');
}

export function calibrationResultText(meters: number, seconds: number): string {
  return `Teste registrado: ${formatRaceDistance(meters)} em ${formatRaceTime(seconds)}. Com esse dado eu refiz a análise da sua preparação e os ritmos dos treinos.`;
}
