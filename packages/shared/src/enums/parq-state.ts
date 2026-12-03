export const ParqState = {
  LIBERADO: 'LIBERADO',
  BLOQUEADO_AGUARDANDO_CLEARANCE: 'BLOQUEADO_AGUARDANDO_CLEARANCE',
  LIBERADO_COM_RESSALVA_RT: 'LIBERADO_COM_RESSALVA_RT',
} as const;

export type ParqState = (typeof ParqState)[keyof typeof ParqState];
