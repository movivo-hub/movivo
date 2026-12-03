function digitsOnly(value: string): string {
  return value.replace(/\D/g, '');
}

function localDigits(value: string): string {
  const digits = digitsOnly(value);
  const withoutCountryCode =
    digits.startsWith('55') && digits.length > 11 ? digits.slice(2) : digits;
  return withoutCountryCode.slice(0, 11);
}

export function maskBrazilianPhone(value: string): string {
  const digits = localDigits(value);
  if (digits.length === 0) return '';
  if (digits.length <= 2) return `(${digits}`;

  const ddd = digits.slice(0, 2);
  const rest = digits.slice(2);
  if (rest.length <= 4) return `(${ddd}) ${rest}`;
  if (rest.length <= 8) return `(${ddd}) ${rest.slice(0, 4)}-${rest.slice(4)}`;
  return `(${ddd}) ${rest.slice(0, 5)}-${rest.slice(5, 9)}`;
}

export function toE164BrazilianPhone(masked: string): string {
  return `+55${localDigits(masked)}`;
}

export function formatPhone(value: string): string {
  const match = /^\+55(\d{2})(\d{5})(\d{4})$/.exec(value);
  if (!match) return value;
  const [, ddd, first, second] = match;
  return `+55 (${ddd}) ${first}-${second}`;
}
