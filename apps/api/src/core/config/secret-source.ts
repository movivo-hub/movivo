export type SecretSource = string | undefined | null | (() => string | undefined | null);

export function resolveSecret(source: SecretSource): string | undefined {
  const value = typeof source === 'function' ? source() : source;
  return value ?? undefined;
}
