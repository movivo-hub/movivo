const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SEGMENT_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

export class RedisKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RedisKeyError';
  }
}

function assertSegments(segments: readonly string[]): void {
  if (segments.length === 0) {
    throw new RedisKeyError('a chave precisa de ao menos um segmento.');
  }
  for (const segment of segments) {
    if (!SEGMENT_PATTERN.test(segment)) {
      throw new RedisKeyError(
        `segmento de chave inválido: "${segment}". ` +
          'Use apenas [A-Za-z0-9._-] (1-64 chars); ":" é reservado ao separador de namespace.',
      );
    }
  }
}

export class RedisKeyBuilder {
  constructor(private readonly prefix: string) {
    if (!SEGMENT_PATTERN.test(prefix)) {
      throw new RedisKeyError(`prefixo raiz inválido: "${prefix}".`);
    }
  }

  forUser(userId: string, ...segments: string[]): string {
    if (!UUID_PATTERN.test(userId)) {
      throw new RedisKeyError(
        'userId precisa ser um UUID. Nunca use telefone, e-mail ou CPF em nome de chave ' +
          '(aparece em MONITOR/SLOWLOG e o Redis não é cifrado em repouso no MVP).',
      );
    }
    assertSegments(segments);
    return [this.prefix, 'u', userId.toLowerCase(), ...segments].join(':');
  }

  global(...segments: string[]): string {
    assertSegments(segments);
    return [this.prefix, 'g', ...segments].join(':');
  }

  userScanPattern(userId: string): string {
    if (!UUID_PATTERN.test(userId)) {
      throw new RedisKeyError('userId precisa ser um UUID.');
    }
    return `${this.prefix}:u:${userId.toLowerCase()}:*`;
  }
}

export const REDIS_KEY_BUILDER = Symbol('MOVIVO_REDIS_KEY_BUILDER');
