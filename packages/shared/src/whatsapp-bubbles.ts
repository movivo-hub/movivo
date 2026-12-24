export const WHATSAPP_BUBBLE_SEPARATOR = '\n---\n';

export const WHATSAPP_TEXT_MAX_CHARS = 4096;

export function splitWhatsappBubbles(text: string): string[] {
  return text.split(WHATSAPP_BUBBLE_SEPARATOR).filter((bubble) => bubble.trim());
}
