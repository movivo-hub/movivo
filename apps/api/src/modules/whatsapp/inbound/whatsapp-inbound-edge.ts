import type {
  MirrorCapture,
  NormalizedInbound,
  RawDelivery,
  VerifyResult,
} from './inbound-message';

export type InboundProvider = 'EVOLUTION';

export interface WhatsappInboundEdge {
  readonly provider: InboundProvider;

  verify(delivery: RawDelivery): VerifyResult;

  normalize(body: unknown): NormalizedInbound[] | null;

  capture(body: unknown): MirrorCapture | null;
}

export const WHATSAPP_INBOUND_EDGES = Symbol('MOVIVO_WHATSAPP_INBOUND_EDGES');

export type WhatsappInboundEdges = Readonly<Record<InboundProvider, WhatsappInboundEdge>>;
