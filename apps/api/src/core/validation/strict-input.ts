import { ZodError, type ZodType } from 'zod';
import type { $ZodIssue } from 'zod/v4/core';

interface ZodDef {
  type: string;
  shape?: Record<string, ZodType>;
  catchall?: ZodType;
  element?: ZodType;
  innerType?: ZodType;
  options?: readonly ZodType[];
  left?: ZodType;
  right?: ZodType;
  in?: ZodType;
  out?: ZodType;
  keyType?: ZodType;
  valueType?: ZodType;
  items?: readonly ZodType[];
  rest?: ZodType | null;
  getter?: () => ZodType;
}

type Path = readonly (string | number)[];

const MAX_DEPTH = 32;

const TRANSPARENT_WRAPPERS: ReadonlySet<string> = new Set([
  'optional',
  'nullable',
  'default',
  'prefault',
  'nonoptional',
  'readonly',
  'promise',
]);

function defOf(schema: ZodType): ZodDef {
  return (schema as unknown as { _zod: { def: ZodDef } })._zod.def;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function join(path: Path, key: string | number): Path {
  return [...path, key];
}

export function findUnknownKeys(schema: ZodType, value: unknown): Path[] {
  return walk(schema, value, [], 0);
}

function walk(schema: ZodType, value: unknown, path: Path, depth: number): Path[] {
  if (depth > MAX_DEPTH || value === null || value === undefined) return [];
  const def = defOf(schema);

  if (TRANSPARENT_WRAPPERS.has(def.type) && def.innerType) {
    return walk(def.innerType, value, path, depth + 1);
  }

  switch (def.type) {
    case 'object':
      return walkObject(def, value, path, depth);
    case 'array':
      return Array.isArray(value) && def.element
        ? value.flatMap((item, i) => walk(def.element as ZodType, item, join(path, i), depth + 1))
        : [];
    case 'tuple':
      return Array.isArray(value) ? walkTuple(def, value, path, depth) : [];
    case 'record':
      return isPlainObject(value) && def.valueType
        ? Object.entries(value).flatMap(([k, v]) =>
            walk(def.valueType as ZodType, v, join(path, k), depth + 1),
          )
        : [];
    case 'lazy':
      return def.getter ? walk(def.getter(), value, path, depth + 1) : [];
    case 'pipe':
      return walkPipe(def, value, path, depth);
    case 'union':
      return walkUnion(def, value, path, depth);
    case 'intersection':
      return walkIntersection(def, value, path, depth);
    default:
      return [];
  }
}

function walkObject(def: ZodDef, value: unknown, path: Path, depth: number): Path[] {
  if (!isPlainObject(value)) return [];
  const shape = def.shape ?? {};
  const catchall = def.catchall;
  const unknown: Path[] = [];
  for (const [key, child] of Object.entries(value)) {
    const known = Object.prototype.hasOwnProperty.call(shape, key) ? shape[key] : undefined;
    if (known) {
      unknown.push(...walk(known, child, join(path, key), depth + 1));
    } else if (catchall && defOf(catchall).type !== 'never') {
      unknown.push(...walk(catchall, child, join(path, key), depth + 1));
    } else {
      unknown.push(join(path, key));
    }
  }
  return unknown;
}

function walkTuple(def: ZodDef, value: readonly unknown[], path: Path, depth: number): Path[] {
  const items = def.items ?? [];
  return value.flatMap((item, i) => {
    const child = items[i] ?? def.rest ?? undefined;
    return child ? walk(child, item, join(path, i), depth + 1) : [];
  });
}

function walkPipe(def: ZodDef, value: unknown, path: Path, depth: number): Path[] {
  if (!def.in || !def.out) return [];
  const entry = defOf(def.in).type === 'transform' ? def.out : def.in;
  return walk(entry, value, path, depth + 1);
}

function walkUnion(def: ZodDef, value: unknown, path: Path, depth: number): Path[] {
  const options = def.options ?? [];
  const matching = options.filter((option) => option.safeParse(value).success);
  if (matching.length === 0) return [];
  const candidates = matching.map((option) => walk(option, value, path, depth + 1));
  return candidates.reduce((best, current) => (current.length < best.length ? current : best));
}

function walkIntersection(def: ZodDef, value: unknown, path: Path, depth: number): Path[] {
  if (!def.left || !def.right) return [];
  const left = walk(def.left, value, path, depth + 1).map((p) => p.join('\u0000'));
  const right = new Set(walk(def.right, value, path, depth + 1).map((p) => p.join('\u0000')));
  return left.filter((key) => right.has(key)).map((key) => key.split('\u0000'));
}

function toIssues(unknown: readonly Path[]): $ZodIssue[] {
  const byParent = new Map<string, { path: Path; keys: string[] }>();
  for (const full of unknown) {
    const parent = full.slice(0, -1);
    const id = JSON.stringify(parent);
    const entry = byParent.get(id) ?? { path: parent, keys: [] };
    entry.keys.push(String(full[full.length - 1]));
    byParent.set(id, entry);
  }
  return [...byParent.values()].map(({ path, keys }) => ({
    code: 'unrecognized_keys' as const,
    keys,
    path: [...path],
    input: undefined,
    message: `Campo não permitido: ${keys.map((k) => `"${k}"`).join(', ')}`,
  }));
}

export function findNullBytes(value: unknown, path: Path = [], depth = 0): Path[] {
  if (depth > MAX_DEPTH) return [];
  if (typeof value === 'string') return value.includes('\u0000') ? [path] : [];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => findNullBytes(item, join(path, index), depth + 1));
  }
  if (isPlainObject(value)) {
    return Object.entries(value).flatMap(([key, item]) => [
      ...(key.includes('\u0000') ? [join(path, key)] : []),
      ...findNullBytes(item, join(path, key), depth + 1),
    ]);
  }
  return [];
}

export type StrictParseResult<T> =
  { success: true; data: T } | { success: false; error: ZodError<unknown> };

export function strictSafeParse<T>(schema: ZodType<T>, data: unknown): StrictParseResult<T> {
  const unknownKeys = findUnknownKeys(schema, data);
  const nullBytes = findNullBytes(data);
  const result = schema.safeParse(data);
  if (result.success && unknownKeys.length === 0 && nullBytes.length === 0) {
    return { success: true, data: result.data };
  }
  const issues: $ZodIssue[] = result.success ? [] : [...result.error.issues];
  issues.push(...toIssues(unknownKeys));
  issues.push(
    ...nullBytes.map((path) => ({
      code: 'custom' as const,
      path: [...path],
      input: undefined,
      message: 'Texto contém caractere inválido.',
    })),
  );
  return { success: false, error: new ZodError(issues) };
}

export function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const result = strictSafeParse(schema, body);
  if (!result.success) throw result.error;
  return result.data;
}
