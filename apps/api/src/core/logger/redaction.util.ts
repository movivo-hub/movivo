import { IncomingMessage, ServerResponse } from 'node:http';

import { SECRET_KEYS } from '../config/resolve-file-secrets';

export const REDACTED = '[REDACTED]';

const PII_FIELDS = [
  'phone',
  'phoneNumber',
  'phone_number',
  'telefone',
  'whatsapp',
  'whatsappId',
  'wa_id',
  'msisdn',
  'email',
  'cpf',
  'fullName',
  'full_name',
  'nome',
  'birthDate',
  'birth_date',
  'dataNascimento',
  'address',
  'endereco',
  'biologicalSex',
  'biological_sex',
  'targetSex',
  'target_sex',
  'personaSlot',
  'persona_slot',
  'borrowedFromSlot',
  'anamnesis',
  'parq',
  'parqAnswers',
  'healthConditions',
  'medications',
  'injuries',
  'weight',
  'height',
  ...SECRET_KEYS,
  'password',
  'senha',
  'token',
  'accessToken',
  'refreshToken',
  'authorization',
  'apiKey',
  'apikey',
  'secret',
  'signature',
  'rawPayload',
  'raw_payload',
] as const;

const PII_CONTAINERS = ['', '*.', 'req.body.', 'res.body.', 'body.', 'payload.', 'user.', 'data.'];

export const REDACT_PATHS: readonly string[] = [
  ...new Set(
    PII_CONTAINERS.flatMap((container) => PII_FIELDS.map((field) => `${container}${field}`)),
  ),
  'req.headers.authorization',
  'req.headers.apikey',
  'req.headers["asaas-access-token"]',
  'req.headers["x-movivo-webhook-token"]',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'req.headers["x-hub-signature-256"]',
  'res.headers["set-cookie"]',
];

export function maskPhone(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (digits.length < 6) return REDACTED;

  const head = digits.slice(0, 4);
  const tail = digits.slice(-2);
  const stars = '*'.repeat(Math.max(digits.length - head.length - tail.length, 1));
  return `${value.trimStart().startsWith('+') ? '+' : ''}${head}${stars}${tail}`;
}

const PHONE_PATTERN = /(\+?\d{1,3}[\s.-]?)?\(?\d{2,3}\)?[\s.-]?\d{4,5}[\s.-]?\d{4}/g;
const EMAIL_PATTERN = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const CPF_PATTERN = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g;
const ACCESS_TOKEN_PATTERN =
  /(\/(?:anamnesis\/session|protocols?\/by-token|protocol-renewal\/session|checkin\/session|subscription(?:\/(?:checkout|cancel|pause|resume))?|short-links|protocolo|mesociclo|assinar|conta|cancelar|checkout|check-in|checkin-semanal|renovacao|renovacao-protocolo|semana)\/)[^/?\s"']+/g;

const CREDENTIAL_PATTERN =
  /\bsk-[A-Za-z0-9_-]{16,}|\bgsk_[A-Za-z0-9_-]{16,}|\$aact_[A-Za-z0-9_$+./:=_-]{16,}|\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi;

export function redactPii(input: string): string {
  return input
    .replace(CREDENTIAL_PATTERN, REDACTED)
    .replace(ACCESS_TOKEN_PATTERN, `$1${REDACTED}`)
    .replace(EMAIL_PATTERN, REDACTED)
    .replace(CPF_PATTERN, REDACTED)
    .replace(PHONE_PATTERN, (match) => maskPhone(match));
}

const SENSITIVE_KEYS: ReadonlySet<string> = new Set(
  PII_FIELDS.map((key) => key.replace(/[_-]/g, '').toLowerCase()),
);

const MAX_LOGGED_ENTRIES = 200;

export function redactObject(value: unknown, depth = 0): unknown {
  if (depth > 6) return REDACTED;
  if (typeof value === 'string') return redactPii(value);
  if (value === null || typeof value !== 'object') return value;
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    return `[binário ${value.byteLength} bytes]`;
  }
  if (value instanceof IncomingMessage) {
    const { id, method, url } = value as IncomingMessage & { id?: unknown };
    return { id, method, url };
  }
  if (value instanceof ServerResponse) return { statusCode: value.statusCode };
  if (value instanceof Error) {
    return redactObject(
      { ...value, type: value.name, message: value.message, stack: value.stack },
      depth + 1,
    );
  }
  if (Array.isArray(value)) {
    const kept = value.slice(0, MAX_LOGGED_ENTRIES).map((item) => redactObject(item, depth + 1));
    return value.length > MAX_LOGGED_ENTRIES
      ? [...kept, `[+${value.length - MAX_LOGGED_ENTRIES} itens omitidos]`]
      : kept;
  }

  const out: Record<string, unknown> = {};
  let count = 0;
  for (const [key, item] of Object.entries(value)) {
    if (++count > MAX_LOGGED_ENTRIES) {
      out['[omitidos]'] = true;
      break;
    }
    out[key] = SENSITIVE_KEYS.has(key.replace(/[_-]/g, '').toLowerCase())
      ? REDACTED
      : redactObject(item, depth + 1);
  }
  return out;
}
