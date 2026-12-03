import type { ChurnRisk } from '@movivo/shared';

export const CHURN_RISK_THRESHOLDS = {
  silentDays: 7,
  unansweredCheckinDays: 3,
  renewalWindowDays: 7,
} as const;

export interface ChurnRiskInput {
  lastInboundAt: Date | null;
  unansweredCheckinSentAt: Date | null;
  renewalAt: Date | null;
}

function daysSince(value: Date, now: number): number {
  return Math.floor((now - value.getTime()) / 86_400_000);
}

function days(value: number): string {
  return value === 1 ? '1 dia' : `${value} dias`;
}

export function assessChurnRisk(input: ChurnRiskInput, now = Date.now()): ChurnRisk {
  const signals: ChurnRisk['signals'] = [];

  const silentFor = input.lastInboundAt ? daysSince(input.lastInboundAt, now) : null;
  if (silentFor !== null && silentFor >= CHURN_RISK_THRESHOLDS.silentDays) {
    signals.push({ code: 'SEM_MENSAGEM', label: `Sem mensagem do aluno há ${days(silentFor)}` });
  }

  const waitingFor = input.unansweredCheckinSentAt
    ? daysSince(input.unansweredCheckinSentAt, now)
    : null;
  if (waitingFor !== null && waitingFor >= CHURN_RISK_THRESHOLDS.unansweredCheckinDays) {
    signals.push({
      code: 'CHECKIN_SEM_RESPOSTA',
      label: `Check-in enviado há ${days(waitingFor)} e ainda sem resposta`,
    });
  }

  if (input.renewalAt) {
    const daysToRenewal = Math.ceil((input.renewalAt.getTime() - now) / 86_400_000);
    if (daysToRenewal >= 0 && daysToRenewal <= CHURN_RISK_THRESHOLDS.renewalWindowDays) {
      signals.push({
        code: 'RENOVACAO_PROXIMA',
        label: `Trial ou período pago termina em ${days(daysToRenewal)}`,
      });
    }
  }

  return { score: signals.length, signals };
}
