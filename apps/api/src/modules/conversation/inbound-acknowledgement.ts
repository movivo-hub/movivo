const MAX_ACK_CHARS = 40;

const ACK_EMOJI = new Set(
  [
    0x1f44d, 0x1f44c, 0x1fae1, 0x1f64f, 0x1f44a, 0x1f4aa, 0x2705, 0x1f60a, 0x1f642, 0x1f609,
    0x1f600, 0x1f601, 0x1f603, 0x1f604, 0x1f60e, 0x1f91d, 0x1f64c, 0x1f44f, 0x1f919, 0x270c,
    0x1faf6, 0x2764, 0x1f49a, 0x1f499, 0x1f525, 0x1f197, 0x263a, 0x1f970, 0x1f60d, 0x1f917, 0x1f618,
    0x1f605, 0x1f602, 0x1f923, 0x1f49b, 0x1f49c, 0x1f9e1, 0x1f90d, 0x1f496, 0x1f495, 0x2728,
    0x1f973,
  ].map((codePoint) => String.fromCodePoint(codePoint)),
);

const EMOJI_MODIFIERS = new Set([0x200d, 0xfe0f, 0x1f3fb, 0x1f3fc, 0x1f3fd, 0x1f3fe, 0x1f3ff]);

const CORE_WORDS = [
  'ok',
  'okay',
  'blz',
  'beleza',
  'valeu',
  'vlw',
  'obrigado',
  'obrigada',
  'obg',
  'brigado',
  'brigada',
  'grato',
  'grata',
  'certo',
  'entendi',
  'entendido',
  'show',
  'top',
  'fechado',
  'combinado',
  'perfeito',
  'otimo',
  'legal',
  'joia',
  'firmeza',
  'massa',
  'tmj',
  'boa',
  'uhum',
  'aham',
  'tabom',
  'amei',
  'adorei',
  'maravilha',
  'excelente',
  'otima',
  'k',
  'haha',
  'hahaha',
  'rs',
  'rsrs',
];

const MODIFIER_WORDS = ['tudo', 'muito', 'mt', 'demais', 'entao', 'muitissimo', 'novamente'];

function squash(word: string): string {
  return word.replace(/(.)\1+/g, '$1');
}

const CORE = new Set(CORE_WORDS.map(squash));
const MODIFIERS = new Set(MODIFIER_WORDS.map(squash));

export function isAcknowledgementOnly(text: string): boolean {
  const raw = text.trim();
  if (!raw || raw.length > MAX_ACK_CHARS || raw.includes('?')) return false;

  let emojiCount = 0;
  let rest = '';
  for (const char of raw) {
    if (EMOJI_MODIFIERS.has(char.codePointAt(0) ?? 0)) continue;
    if (ACK_EMOJI.has(char)) emojiCount += 1;
    else rest += char;
  }
  if (/\p{Extended_Pictographic}/u.test(rest)) return false;

  const words = rest
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\bta bom\b/g, 'tabom')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map(squash);

  if (words.length === 0) return emojiCount > 0;
  if (!words.every((word) => CORE.has(word) || MODIFIERS.has(word))) return false;
  return emojiCount > 0 || words.some((word) => CORE.has(word));
}

export function isOnlyAcknowledgements(items: readonly string[]): boolean {
  return items.length > 0 && items.every(isAcknowledgementOnly);
}

export function withoutAcknowledgements(items: readonly string[]): string[] {
  if (isOnlyAcknowledgements(items)) return [...items];
  return items.filter((item) => !isAcknowledgementOnly(item));
}
