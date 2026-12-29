export const LINK_DESTINATIONS = [
  '/hoje',
  '/alimentacao',
  '/evolucao',
  '/check-in',
  '/reavaliacao',
] as const;

export type LinkDestination = (typeof LINK_DESTINATIONS)[number];
