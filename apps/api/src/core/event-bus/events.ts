export const SUBSCRIPTION_INBOUND_EVENT = 'subscription.inbound.received';

export const CYCLE_INBOUND_EVENT = 'cycle.inbound.received';

export const WEARABLE_INBOUND_EVENT = 'wearable.inbound.received';

export interface InboundTextEvent {
  userId: string;
  text: string;
  messageKey: string;
}

export const MEDIA_INBOUND_EVENT = 'media.inbound.received';

export const MEDIA_EXAM_EVENT = 'media.exam.received';

export interface InboundMediaEvent {
  userId: string;
  messageKey: string;
  mediaType: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
  bytes: Buffer;
  caption?: string | null;
}

export const RACE_INBOUND_EVENT = 'race.inbound.received';

export interface RaceInboundEvent {
  userId: string;
  text: string;
  kind: 'INTAKE' | 'FEEDBACK' | 'PENDING';
  persona: 'PERSONA_FEMALE' | 'PERSONA_MALE';
  now: string;
}

export interface RaceInboundResult {
  handled: boolean;
  status: 'ASKED' | 'INFORMED' | 'ANSWERED' | 'EXECUTED';
  reply: string | null;
  intent: 'RACE_PLANNING' | 'FUELING_FEEDBACK';
}

export const FUELING_FEEDBACK_EVENT = 'race.fueling-feedback.received';
