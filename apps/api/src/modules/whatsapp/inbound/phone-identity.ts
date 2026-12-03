import { phoneE164Schema } from '@movivo/shared';

const INDIVIDUAL_SUFFIX = '@s.whatsapp.net';

const LID_SUFFIX = '@lid';

const LOCAL_PART_PATTERN = /^[1-9]\d{7,14}$/;

export function normalizeWhatsappJid(remoteJid: string, participant?: string): string | null {
  if (typeof remoteJid !== 'string') return null;
  if (typeof participant === 'string' && participant.trim().length > 0) return null;

  const jid = remoteJid.trim().toLowerCase();
  if (!jid.endsWith(INDIVIDUAL_SUFFIX)) return null;

  const local = jid.slice(0, -INDIVIDUAL_SUFFIX.length);
  const digits = local.split(':')[0] ?? '';
  if (!LOCAL_PART_PATTERN.test(digits)) return null;

  const e164 = `+${digits}`;
  return phoneE164Schema.safeParse(e164).success ? e164 : null;
}

export interface WhatsappSenderKey {
  readonly remoteJid: string;
  readonly remoteJidAlt?: string;
  readonly participant?: string;
}

export function resolveSenderPhone(key: WhatsappSenderKey): string | null {
  if (typeof key.remoteJid !== 'string') return null;
  if (typeof key.participant === 'string' && key.participant.trim().length > 0) return null;

  const jid = key.remoteJid.trim().toLowerCase();
  if (jid.endsWith(INDIVIDUAL_SUFFIX)) return normalizeWhatsappJid(key.remoteJid);
  if (jid.endsWith(LID_SUFFIX)) {
    return typeof key.remoteJidAlt === 'string' ? normalizeWhatsappJid(key.remoteJidAlt) : null;
  }
  return null;
}
