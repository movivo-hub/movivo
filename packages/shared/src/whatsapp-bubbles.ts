export const WHATSAPP_BUBBLE_SEPARATOR = '\n---\n';

export function splitWhatsappBubbles(text: string): string[] {
  return text.split(WHATSAPP_BUBBLE_SEPARATOR).filter((bubble) => bubble.trim());
}
