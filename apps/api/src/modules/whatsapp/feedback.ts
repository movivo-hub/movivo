import type { QuickReplyButton } from './whatsapp-transport';

export const FEEDBACK_UP_ID = 'fb_up';
export const FEEDBACK_DOWN_ID = 'fb_down';

export const FEEDBACK_BUTTONS: readonly QuickReplyButton[] = [
  { id: FEEDBACK_UP_ID, title: '👍 Ajudou' },
  { id: FEEDBACK_DOWN_ID, title: '👎 Não ajudou' },
];

export function parseFeedback(buttonId: string | undefined): 'UP' | 'DOWN' | null {
  if (buttonId === FEEDBACK_UP_ID) return 'UP';
  if (buttonId === FEEDBACK_DOWN_ID) return 'DOWN';
  return null;
}
