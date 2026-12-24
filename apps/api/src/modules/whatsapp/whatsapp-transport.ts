export interface QuickReplyButton {
  id: string;
  title: string;
}

export interface OutboundMessage {
  to: string;
  text: string;
  buttons?: readonly QuickReplyButton[];
}

export interface WhatsappTransport {
  send(message: OutboundMessage): Promise<void>;
  sendTemplate(to: string, templateName: string, variables?: readonly string[]): Promise<void>;
  sendDocument?(to: string, documentUrl: string, caption: string, fileName?: string): Promise<void>;
  sendDocumentFile?(to: string, base64: string, caption: string, fileName: string): Promise<void>;
  sendTyping?(to: string, durationMs?: number): Promise<void>;
  hasCredentials(): boolean;
}

export const WHATSAPP_TRANSPORT = Symbol('MOVIVO_WHATSAPP_TRANSPORT');
