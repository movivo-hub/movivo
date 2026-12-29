interface CycleEnd {
  status: string;
  cycleEndedOn: string;
}

const WAITING_STUDENT =
  'A reavaliação do fim do ciclo está aberta e falta o aluno responder pelo link, em uns 5 minutos. É com ela que o próximo ciclo de treino e de alimentação é montado.';
const BEING_BUILT =
  'O próximo ciclo de treino e de alimentação está sendo montado e chega pelo WhatsApp.';
const WITH_THE_TEAM = 'O próximo ciclo está com a equipe da MOVIVO, que avisa o aluno por aqui.';

const NOTES: Partial<Record<string, string>> = {
  SENT: WAITING_STUDENT,
  SUBMITTED: BEING_BUILT,
  ANALYZED: BEING_BUILT,
  PLANNED: BEING_BUILT,
  FAILED: WITH_THE_TEAM,
};

export function cycleEndNote(
  reassessment: CycleEnd | undefined,
  planStartsOn: string | null,
): string | null {
  if (!reassessment) return null;
  const alreadyRenewed =
    planStartsOn === null
      ? reassessment.status === 'PLANNED'
      : planStartsOn > reassessment.cycleEndedOn;
  return alreadyRenewed ? null : (NOTES[reassessment.status] ?? null);
}
