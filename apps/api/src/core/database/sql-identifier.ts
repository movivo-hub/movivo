const SAFE_SQL_IDENTIFIER = /^[a-z_][a-z0-9_]{0,62}$/;

export function sqlIdentifier(name: string): string {
  if (!SAFE_SQL_IDENTIFIER.test(name)) {
    throw new Error(
      `Identificador SQL inválido (esperado ${String(SAFE_SQL_IDENTIFIER)}): ${JSON.stringify(name)}`,
    );
  }
  return name;
}
