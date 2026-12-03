export const ExpenseCategory = {
  INFRA: 'INFRA',
  IA_LLM: 'IA_LLM',
  WHATSAPP: 'WHATSAPP',
  GATEWAY_PAGAMENTO: 'GATEWAY_PAGAMENTO',
  MARKETING: 'MARKETING',
  JURIDICO_CONTABIL: 'JURIDICO_CONTABIL',
  FERRAMENTAS: 'FERRAMENTAS',
  PESSOAS: 'PESSOAS',
  IMPOSTOS: 'IMPOSTOS',
  OUTROS: 'OUTROS',
} as const;
export type ExpenseCategory = (typeof ExpenseCategory)[keyof typeof ExpenseCategory];

export const ExpenseRecurrencePeriod = {
  MONTHLY: 'MONTHLY',
  QUARTERLY: 'QUARTERLY',
  YEARLY: 'YEARLY',
} as const;
export type ExpenseRecurrencePeriod =
  (typeof ExpenseRecurrencePeriod)[keyof typeof ExpenseRecurrencePeriod];
