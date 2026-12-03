export interface ScrubUser {
  name?: string | null;
  phoneNumber?: string | null;
  email?: string | null;
  birthDate?: string | null;
}

const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const PHONE = /\+?\d{0,3}[\s.-]?\(?\d{2,3}\)?[\s.-]?\d{4,5}[\s.-]?\d{4}/g;
const CPF = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g;
const DATE = /\b(\d{2}[/.]\d{2}[/.]\d{2,4}|\d{4}-\d{2}-\d{2})\b/g;

const BODY_PARTS = [
  'ombro',
  'joelho',
  'coluna',
  'lombar',
  'cervical',
  'punho',
  'cotovelo',
  'tornozelo',
  'quadril',
  'pescoço',
  'costas',
  'panturrilha',
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const NAME_PARTICLES = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);

function normalizeInjury(text: string): string {
  return text.replace(/les(?:ã|a)o[^.\n]*/gi, (segment) => {
    const lower = segment.toLowerCase();
    const part = BODY_PARTS.find((p) => lower.includes(p));
    if (!part) return segment;
    const side = /\bdireit[oa]\b/.test(lower) ? ' D' : /\besquerd[oa]\b/.test(lower) ? ' E' : '';
    return `lesão: ${part}${side}`;
  });
}

export function scrubPII(text: string, user: ScrubUser): string {
  if (!text) return text;
  let out = normalizeInjury(text);

  if (user.email) out = out.replaceAll(user.email, '[email]');
  if (user.phoneNumber) out = out.replaceAll(user.phoneNumber, '[telefone]');
  if (user.birthDate) out = out.replaceAll(user.birthDate, '[data]');
  if (user.name) {
    for (const token of user.name.split(/\s+/).filter((t) => t.length >= 2)) {
      if (NAME_PARTICLES.has(token.toLowerCase())) continue;
      out = out.replace(new RegExp(`\\b${escapeRegExp(token)}\\b`, 'gi'), 'o usuário');
    }
  }

  out = out.replace(EMAIL, '[email]');
  out = out.replace(CPF, '[cpf]');
  out = out.replace(DATE, '[data]');
  out = out.replace(PHONE, (m) => (/\d{8,}/.test(m.replace(/\D/g, '')) ? '[telefone]' : m));

  return out;
}
