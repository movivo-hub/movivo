import { phoneE164Schema } from '@movivo/shared';

export function normalizeBrazilianPhone(digits: string): string | null {
  const clean = digits.replace(/\D/g, '');
  const withCountry =
    clean.length === 10 || clean.length === 11
      ? `55${clean}`
      : (clean.length === 12 || clean.length === 13) && clean.startsWith('55')
        ? clean
        : null;
  if (!withCountry) return null;
  const e164 = `+${withCountry}`;
  return phoneE164Schema.safeParse(e164).success ? e164 : null;
}

const BILLING_WORDS = '(assinatura|plano|cobranca|mensalidade|pagamento|renovacao|conta)';

function canonical(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const INTENT_PATTERNS: readonly RegExp[] = [
  new RegExp(`\\bcancel\\w*\\b.*\\b${BILLING_WORDS}\\b`),
  new RegExp(`\\b${BILLING_WORDS}\\b.*\\bcancel\\w*\\b`),
  new RegExp(`\\b(gerenciar|encerrar|parar|interromper)\\b.*\\b${BILLING_WORDS}\\b`),
  /\b(nao quero mais pagar|parar de pagar|para de me cobrar|parem de me cobrar)\b/,
  /\b(reembolso|estorno|estornar|arrependimento|arrependi)\b/,
  /^(quero )?(cancelar|sair)( por favor| pf| pfv)?$/,
];

export function isSubscriptionManagementIntent(text: string): boolean {
  const normalized = canonical(text);
  if (!normalized || normalized.length > 200) return false;
  return INTENT_PATTERNS.some((pattern) => pattern.test(normalized));
}

const SUBSCRIBE_PATTERNS: readonly RegExp[] = [
  /\b(assinar|reassinar|assinatura)\b.*\b(de novo|novamente|outra vez)\b/,
  /\b(quero|queria|gostaria de|vou|posso|bora|como faco para|como eu faco para) (voltar a )?(assinar|reassinar)\b/,
  /\b(reativar|renovar|retomar)\b.*\b(assinatura|plano|mensalidade)\b/,
  /\b(assinatura|plano|mensalidade)\b.*\b(reativar|renovar|retomar)\b/,
  /\bvoltar a (assinar|pagar)\b/,
  /\blink (de|do|para) (pagamento|checkout|assinatura|assinar)\b/,
  /\bcomo (eu )?(pago|assino|faco o pagamento)\b/,
];

export function isSubscribeIntent(text: string): boolean {
  const normalized = canonical(text);
  if (!normalized || normalized.length > 200) return false;
  return SUBSCRIBE_PATTERNS.some((pattern) => pattern.test(normalized));
}
