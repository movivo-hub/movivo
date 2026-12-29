type JsonSchema = {
  type?: string | string[];
  maxLength?: number;
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema | JsonSchema[];
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  const?: unknown;
};

const SENTENCE_END = /[.!?…](?=\s|$)/g;
const MIN_KEPT_RATIO = 0.4;
const LABEL_MAX_CHARS = 120;
const DANGLING_END =
  /(?:\s?\([^()]*|[\s,;:–—-](?:e|ou|de|d[ao]s?|com|sem|em|n[ao]s?|para|por|[ao]s?|uma?)?)+$/iu;

export function cutAtSentence(text: string, max: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  const window = trimmed.slice(0, max);
  let lastSentence = -1;
  for (const match of window.matchAll(SENTENCE_END)) lastSentence = match.index + 1;
  if (lastSentence >= max * MIN_KEPT_RATIO) return window.slice(0, lastSentence).trim();
  const room = window.slice(0, Math.max(1, max - 1));
  const lastSpace = room.lastIndexOf(' ');
  const words = lastSpace > max * MIN_KEPT_RATIO ? room.slice(0, lastSpace) : room;
  const base = words.replace(DANGLING_END, '') || words;
  return max <= LABEL_MAX_CHARS ? base : `${base}…`;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function propertySchema(schema: JsonSchema, value: Record<string, unknown>, key: string) {
  if (schema.properties?.[key]) return schema.properties[key];
  for (const branch of [...(schema.anyOf ?? []), ...(schema.oneOf ?? [])]) {
    const fits = Object.entries(branch.properties ?? {}).every(
      ([name, property]) => property.const === undefined || value[name] === property.const,
    );
    if (fits && branch.properties?.[key]) return branch.properties[key];
  }
  return undefined;
}

export function fitLongTexts(value: unknown, schema: JsonSchema | undefined): unknown {
  if (!schema) return value;
  if (typeof value === 'string') {
    return typeof schema.maxLength === 'number' && value.trim().length > schema.maxLength
      ? cutAtSentence(value, schema.maxLength)
      : value;
  }
  if (Array.isArray(value)) {
    const items = Array.isArray(schema.items) ? undefined : schema.items;
    return value.map((item) => fitLongTexts(item, items));
  }
  if (isObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [
        key,
        fitLongTexts(child, propertySchema(schema, value, key)),
      ]),
    );
  }
  return value;
}
