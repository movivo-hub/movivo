export const fold = (value: string): string =>
  value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export interface DocumentMeta {
  type: string | null;
  year: string | null;
  domains: string[];
  population: string | null;
}

const HEADER_LINE = /^([\p{L} ]{2,24}?)\s*:\s*(.+)$/u;
const HEADER_MAX_LINES = 16;

export function parseDocumentMeta(text: string): DocumentMeta {
  const meta: DocumentMeta = { type: null, year: null, domains: [], population: null };
  let fields = 0;
  for (const raw of text.split(/\r?\n/).slice(0, HEADER_MAX_LINES)) {
    const line = raw.replace(/[*_]/g, '').trim();
    if (line === '') {
      if (fields > 0) break;
      continue;
    }
    if (line.startsWith('#') && fields === 0) continue;
    const match = HEADER_LINE.exec(line);
    if (!match?.[1] || !match[2]) break;
    fields += 1;
    const value = match[2].trim();
    switch (fold(match[1].trim())) {
      case 'tipo':
        meta.type = value.slice(0, 80);
        break;
      case 'ano':
        meta.year = /(?:19|20)\d{2}/.exec(value)?.[0] ?? null;
        break;
      case 'dominio':
        meta.domains = value
          .split(/[,;/]/)
          .map((domain) => domain.trim())
          .filter(Boolean)
          .slice(0, 6);
        break;
      case 'populacao':
        meta.population = value.slice(0, 80);
        break;
      default:
        break;
    }
  }
  return meta;
}

export function contextHeader(title: string, meta: DocumentMeta): string {
  const kind = [meta.type, meta.year].filter(Boolean).join(', ');
  return [
    `Documento: ${title}${kind ? ` (${kind})` : ''}`,
    meta.domains.length > 0 ? `Domínio: ${meta.domains.join(', ')}` : null,
    meta.population ? `População: ${meta.population}` : null,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export const contextualizeChunk = (header: string, text: string): string => `${header}\n\n${text}`;

export const QUERY_HINTS = {
  MOTIVATION: 'Assunto: hábitos, motivação, constância e retomada da rotina de treino.',
} as const;
export type QueryHint = keyof typeof QUERY_HINTS;

const LEXICAL_TERM_LIMIT = 12;

export function lexicalQuery(question: string): string {
  const terms = question
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((term) => term.length >= 3);
  return [...new Set(terms)].slice(0, LEXICAL_TERM_LIMIT).join(' or ');
}

export function sanitizeEvidenceText(text: string): string {
  return text
    .replace(/[<>]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function pickDiverse<T extends { documentId: string | null }>(
  ranked: readonly T[],
  topK: number,
  perDocument: number,
): T[] {
  const taken = new Map<string, number>();
  const picked: T[] = [];
  for (const item of ranked) {
    if (picked.length >= topK) break;
    const key = item.documentId ?? `solto-${picked.length}`;
    const count = taken.get(key) ?? 0;
    if (count >= perDocument) continue;
    taken.set(key, count + 1);
    picked.push(item);
  }
  return picked;
}

export function interleaveUnique<T extends { id: string }>(
  lists: readonly (readonly T[])[],
  limit: number,
): T[] {
  const seen = new Set<string>();
  const merged: T[] = [];
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let rank = 0; rank < longest; rank++) {
    for (const list of lists) {
      if (merged.length >= limit) return merged;
      const item = list[rank];
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}
