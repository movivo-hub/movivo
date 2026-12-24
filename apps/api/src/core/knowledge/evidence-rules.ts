import { z } from 'zod';

import { fold } from './rag-text';

export const evidenceChunkSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().max(200),
  text: z.string().min(1).max(2_000),
});

export const evidenceListSchema = z.array(evidenceChunkSchema).max(3).optional();

const CITATION_PATTERNS = [
  /\bet al\b/,
  /\b10\.\d{4,9}\//,
  /https?:|www\./,
  /\b(segundo|de acordo com|conforme)\b[^.]{0,40}\b(estudos?|pesquisas?|artigos?|meta[- ]?analises?|revisao|revisoes|consensos?|literatura|autores?|cientistas?|ciencia)\b/,
  /\b(estudos?|pesquisas?|artigos?|revisao|revisoes|meta[- ]?analises?)\b[^.]{0,25}\b(mostram?|indicam?|apontam?|comprovam?|demonstram?|sugerem?|diz|dizem)\b/,
];

export const CITATION_BAN_MESSAGE =
  'não cite estudo, pesquisa, autor, revista, ano nem link: use o conteúdo sem dizer de onde veio';

export function citesSource(text: string): boolean {
  const folded = fold(text);
  return CITATION_PATTERNS.some((pattern) => pattern.test(folded));
}

export function citationViolations(
  text: string,
  path: string,
): { path: string; message: string }[] {
  const folded = fold(text);
  return CITATION_PATTERNS.filter((pattern) => pattern.test(folded)).map(() => ({
    path,
    message: CITATION_BAN_MESSAGE,
  }));
}
