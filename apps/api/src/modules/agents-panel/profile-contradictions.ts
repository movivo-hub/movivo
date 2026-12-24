export type ContradictionRule = 'SENTENCE_LIMIT' | 'NOT_A_PROFESSIONAL' | 'NON_CLINICAL_REFERRAL';

export interface ProfileContradiction {
  rule: ContradictionRule;
  excerpt: string;
}

const EXCERPT_MAX = 160;
const SENTENCE = /[^.!?\n]+[.!?]?/g;

const SENTENCE_LIMIT = [
  /\b\d+ ou \d+ frases\b/i,
  /\bm[áa]ximo de \d+ (?:ou \d+ )?frases\b/i,
  /\b\d+ a \d+ frases curtas\b/i,
];
const NOT_A_PROFESSIONAL = /\bn[ãa]o sou\b[^.]{0,80}\bprofissional\b/i;
const REFERRAL =
  /\bencaminh\w*\b[^.]{0,80}\b(?:equipe|profissional)\b|\bequipe\b[^.]{0,40}\bencaminh\w*/i;
const CLINICAL =
  /medicament|rem[ée]dio|\bdose|diagn[óo]stic|\bexame|sinal de alerta|sinais de alerta|urg[êe]ncia|emerg[êe]ncia/i;

const excerptOf = (sentence: string) => sentence.trim().slice(0, EXCERPT_MAX);

export function profileContradictions(content: string): ProfileContradiction[] {
  const found: ProfileContradiction[] = [];
  for (const [sentence] of content.matchAll(SENTENCE)) {
    if (SENTENCE_LIMIT.some((pattern) => pattern.test(sentence))) {
      found.push({ rule: 'SENTENCE_LIMIT', excerpt: excerptOf(sentence) });
    }
    if (NOT_A_PROFESSIONAL.test(sentence)) {
      found.push({ rule: 'NOT_A_PROFESSIONAL', excerpt: excerptOf(sentence) });
    }
    if (REFERRAL.test(sentence) && !CLINICAL.test(sentence)) {
      found.push({ rule: 'NON_CLINICAL_REFERRAL', excerpt: excerptOf(sentence) });
    }
  }
  return found;
}
