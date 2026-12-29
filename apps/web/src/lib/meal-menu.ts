export const OPTION_LETTERS = ['A', 'B', 'C'] as const;

export const brl = (value: number): string =>
  value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
