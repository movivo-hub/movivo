import { Injectable, Logger } from '@nestjs/common';

import { AppConfigService } from '../../../core/config';

const RESEND_URL = 'https://api.resend.com/emails';
const SEND_TIMEOUT_MS = 10_000;

export type EmailSendResult =
  { ok: true; providerMessageId: string | null } | { ok: false; error: string };

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function textToHtml(text: string): string {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((block) => `<p style="margin:0 0 14px">${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
    .join('');
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#06302a">${paragraphs}</div>`;
}

@Injectable()
export class ResendEmailClient {
  private readonly logger = new Logger(ResendEmailClient.name);

  constructor(private readonly config: AppConfigService) {}

  get configured(): boolean {
    return this.config.email.apiKey !== null;
  }

  async send(input: { to: string; subject: string; text: string }): Promise<EmailSendResult> {
    const { apiKey, from, replyTo } = this.config.email;
    if (!apiKey) {
      return { ok: false, error: 'O envio de e-mail ainda não foi configurado na plataforma.' };
    }
    let response: Response;
    try {
      response = await fetch(RESEND_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from,
          to: [input.to],
          subject: input.subject,
          text: input.text,
          html: textToHtml(input.text),
          ...(replyTo ? { reply_to: replyTo } : {}),
        }),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
    } catch (error) {
      const timedOut = error instanceof DOMException && error.name === 'TimeoutError';
      this.logger.warn(`Resend ${timedOut ? 'sem resposta' : 'inacessível'}.`);
      return {
        ok: false,
        error: timedOut
          ? 'O serviço de e-mail não respondeu a tempo. Tente de novo.'
          : 'Não foi possível falar com o serviço de e-mail.',
      };
    }
    const body = (await response.json().catch(() => null)) as {
      id?: string;
      message?: string;
    } | null;
    if (!response.ok) {
      this.logger.warn(`Resend devolveu HTTP ${response.status}.`);
      const reason =
        response.status === 401 || response.status === 403
          ? 'O serviço de e-mail recusou a chave ou o remetente (confira o domínio verificado).'
          : response.status === 422
            ? 'O serviço de e-mail recusou a mensagem (confira o endereço do destinatário).'
            : response.status === 429
              ? 'Limite de envios atingido. Tente de novo em alguns minutos.'
              : `O serviço de e-mail devolveu erro ${response.status}.`;
      return { ok: false, error: reason };
    }
    return { ok: true, providerMessageId: body?.id ?? null };
  }
}
