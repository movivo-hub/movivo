export { WHATSAPP_BUBBLE_SEPARATOR } from '@movivo/shared';
import type { PlanDocumentKind } from './plan-document.registry';

export interface WhatsappQuickReplyButton {
  id: string;
  title: string;
}

export type WhatsappJobType =
  | 'CONFIRMATION'
  | 'CONFIRMATION_CARE'
  | 'CONVERSATION_MESSAGE'
  | 'CHECKIN_MESSAGE'
  | 'TRAINING_LINK'
  | 'CONSENT_STATUS'
  | 'MANUAL_MESSAGE'
  | 'PHONE_VERIFICATION'
  | 'STAFF_QUEUE_ALERT'
  | 'TYPING';

export type WhatsappDocument = {
  caption: string;
} & (
  | { plan: PlanDocumentKind; fileName?: never; url?: never }
  | { url: string; fileName: string; plan?: never }
);

export interface WhatsappOutboundJob {
  userId: string | null;
  type: WhatsappJobType;
  text?: string;
  dedupeId?: string;
  feedback?: boolean;
  buttons?: readonly WhatsappQuickReplyButton[];
  phoneNumber?: string;
  code?: string;
  documents?: readonly WhatsappDocument[];
  closingText?: string;
  recorded?: boolean;
  sourceType?: string;
  typingMs?: number;
}
