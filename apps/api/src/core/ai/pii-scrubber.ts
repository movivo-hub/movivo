export interface StudentIdentity {
  fullName?: string | null;
  email?: string | null;
  phoneNumber?: string | null;
}

const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const CPF = /(?<![\w.,-])\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?![\w-]|[.,]\d)/g;
const PHONE =
  /(?<![\w.,:/-])(?:\+?55[\s.-]?)?\(?0?[1-9]\d\)?[\s.-]?9?\d{4}[\s.-]?\d{4}(?![\w-]|[.,:/]\d)/g;

const ACCESS_LINK = /https?:\/\/\S*\/[A-HJ-NP-Za-km-z2-9]{24}(?![A-Za-z0-9])/g;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_OR_DATE_TIME =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const ENUM_VALUE = /^[A-Z][A-Z0-9_]*$/;
const NUMERIC = /^[-+]?\d+(?:[.,]\d+)?$/;
const OPAQUE_VALUES = [UUID, DATE_OR_DATE_TIME, ENUM_VALUE, NUMERIC];

const NAME_PARTICLES = ['de', 'da', 'do', 'das', 'dos', 'e'];
const MIN_NAME_TOKEN = 2;
const NOT_LETTER_BEFORE = '(?<![\\p{L}\\p{N}])';
const NOT_LETTER_AFTER = '(?![\\p{L}\\p{N}])';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function capitalized(token: string): string {
  return token.charAt(0).toLocaleUpperCase('pt-BR') + token.slice(1);
}

export function scrubContacts(text: string): string {
  return text.replace(EMAIL, '[email]').replace(PHONE, '[telefone]').replace(CPF, '[cpf]');
}

export function withoutAccessLinks(text: string): string {
  return text.replace(ACCESS_LINK, '[link]');
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function scrubName(text: string, fullName: string): string {
  const tokens = fullName.trim().split(/\s+/);
  const [firstName] = tokens;
  const nameTokens = tokens.filter(
    (token) =>
      token.length >= MIN_NAME_TOKEN && !NAME_PARTICLES.includes(token.toLocaleLowerCase('pt-BR')),
  );
  if (!firstName || nameTokens.length < MIN_NAME_TOKEN) return text;
  const whole = tokens.map(escapeRegExp).join('\\s+');
  const anyToken = `(?:${nameTokens.map((t) => escapeRegExp(capitalized(t))).join('|')})`;
  const particle = `(?:${NAME_PARTICLES.join('|')})\\s+`;
  const sequence = `${anyToken}(?:\\s+(?:${particle})?${anyToken})+`;
  return text
    .replace(new RegExp(`${NOT_LETTER_BEFORE}${whole}${NOT_LETTER_AFTER}`, 'giu'), firstName)
    .replace(new RegExp(`${NOT_LETTER_BEFORE}${sequence}${NOT_LETTER_AFTER}`, 'gu'), firstName);
}

export function scrubFreeText(text: string, identity: StudentIdentity): string {
  let out = text;
  if (identity.email) out = out.replaceAll(identity.email, '[email]');
  if (identity.phoneNumber) out = out.replaceAll(identity.phoneNumber, '[telefone]');
  if (identity.fullName) out = scrubName(out, identity.fullName);
  return scrubContacts(out);
}

export function scrubStructured(value: unknown, identity: StudentIdentity): unknown {
  if (typeof value === 'string') {
    return OPAQUE_VALUES.some((pattern) => pattern.test(value))
      ? value
      : scrubFreeText(value, identity);
  }
  if (Array.isArray(value)) return value.map((item) => scrubStructured(item, identity));
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, scrubStructured(child, identity)]),
    );
  }
  return value;
}
