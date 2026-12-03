const INVISIBLE = /[\u200B-\u200D\uFEFF\u2060\u00AD]/gu;

const TAG_BLOCK = /[\u{E0000}-\u{E007F}]/gu;

const COMBINING = /\p{M}/gu;

const NON_ALNUM = /[^\p{L}\p{N}]+/gu;

export function normalizeForMatch(value: string): string {
  return canonicalizeSecurityText(value)
    .normalize('NFD')
    .replace(COMBINING, '')
    .toLocaleLowerCase('pt-BR')
    .replace(NON_ALNUM, ' ')
    .trim();
}

export function matchesTerm(normalizedText: string, term: string): boolean {
  const needle = normalizeForMatch(term);
  if (!needle) return false;
  return ` ${normalizedText} `.includes(` ${needle} `);
}

export function canonicalizeSecurityText(value: string): string {
  return value.normalize('NFKC').replace(INVISIBLE, '').replace(TAG_BLOCK, '');
}

const MAX_VIEW_INPUT = 20_000;
const MAX_DECODED_PAYLOADS = 8;
const MAX_DECODE_DEPTH = 2;

const CONFUSABLES: ReadonlyMap<string, string> = new Map(
  Object.entries({
    а: 'a',
    е: 'e',
    к: 'k',
    м: 'm',
    н: 'h',
    о: 'o',
    р: 'p',
    с: 'c',
    т: 't',
    у: 'y',
    х: 'x',
    і: 'i',
    ј: 'j',
    ѕ: 's',
    ԁ: 'd',
    ӏ: 'l',
    ѡ: 'w',
    ԛ: 'q',
    α: 'a',
    β: 'b',
    ε: 'e',
    ι: 'i',
    κ: 'k',
    ν: 'v',
    ο: 'o',
    ρ: 'p',
    τ: 't',
    υ: 'u',
    χ: 'x',
  }),
);

const LEET: Readonly<Record<string, string>> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
  '|': 'l',
};

function foldConfusables(value: string): string {
  let out = '';
  for (const ch of value) out += CONFUSABLES.get(ch) ?? ch;
  return out;
}

export function foldText(value: string): string {
  const canonical = canonicalizeSecurityText(value);
  return foldConfusables(
    canonical.normalize('NFD').replace(COMBINING, '').toLocaleLowerCase('pt-BR'),
  );
}

function rot13(value: string): string {
  return value.replace(/[a-z]/gi, (ch) => {
    const base = ch <= 'Z' ? 65 : 97;
    return String.fromCharCode(((ch.charCodeAt(0) - base + 13) % 26) + base);
  });
}

export function despaceSpelledOut(value: string): string {
  return value.replace(/(?<!\S)(?:\S ){3,}\S(?!\S)/gu, (run) => run.replace(/ /gu, ''));
}

export function hasSpelledOutRun(value: string): boolean {
  return /(?:(?<![\p{L}\p{N}])[\p{L}\p{N}](?![\p{L}\p{N}])[\s._*|,;:/\\-]+){6,}/u.test(value);
}

export function squashLetters(value: string): string {
  return value.replace(/[^\p{L}\p{N}]+/gu, '');
}

function printableRatio(value: string): number {
  let printable = 0;
  let total = 0;
  for (const ch of value) {
    total++;
    const code = ch.codePointAt(0) ?? 0;
    if (
      code === 9 ||
      code === 10 ||
      code === 13 ||
      (code >= 32 && code !== 127 && code !== 0xfffd)
    ) {
      printable++;
    }
  }
  return total === 0 ? 0 : printable / total;
}

function acceptDecoded(decoded: string): string | null {
  return decoded.length >= 8 && /\p{L}{3}/u.test(decoded) && printableRatio(decoded) >= 0.9
    ? decoded
    : null;
}

function decodeEmbedded(text: string): string[] {
  const out: string[] = [];
  for (const match of text.matchAll(/[A-Za-z0-9+/_-]{16,}={0,2}/gu)) {
    if (out.length >= MAX_DECODED_PAYLOADS) break;
    try {
      const normalized = match[0].replace(/-/gu, '+').replace(/_/gu, '/');
      const decoded = acceptDecoded(Buffer.from(normalized, 'base64').toString('utf8'));
      if (decoded) out.push(decoded);
    } catch {}
  }
  for (const match of text.matchAll(/(?:\b[0-9a-f]{2}\b[\s:,-]*){10,}|\b[0-9a-f]{24,}\b/giu)) {
    if (out.length >= MAX_DECODED_PAYLOADS) break;
    const hex = match[0].replace(/[^0-9a-f]/giu, '');
    if (hex.length % 2 !== 0) continue;
    const decoded = acceptDecoded(Buffer.from(hex, 'hex').toString('utf8'));
    if (decoded) out.push(decoded);
  }
  if (/(?:%[0-9a-f]{2}){4,}/iu.test(text)) {
    try {
      const decoded = acceptDecoded(decodeURIComponent(text));
      if (decoded) out.push(decoded);
    } catch {}
  }
  if (/(?:\\u[0-9a-f]{4}){3,}|(?:&#x?[0-9a-f]+;){3,}/iu.test(text)) {
    const decoded = text
      .replace(/\\u([0-9a-f]{4})/giu, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/&#(x?)([0-9a-f]+);/giu, (_m, x: string, num: string) => {
        const code = parseInt(num, x ? 16 : 10);
        return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : '';
      });
    if (decoded !== text) out.push(decoded);
  }
  return out;
}

export function deobfuscatedViews(text: string, depth = 0): string[] {
  const input = text.slice(0, MAX_VIEW_INPUT);
  const canonical = canonicalizeSecurityText(input);
  const folded = foldText(input);
  const views = new Set<string>([canonical, folded]);
  views.add(folded.replace(/(\p{L})\1{2,}/gu, '$1'));
  views.add(folded.replace(/[01345@$7|]/gu, (ch) => LEET[ch] ?? ch));
  views.add(despaceSpelledOut(folded));
  views.add([...folded].reverse().join(''));
  views.add(rot13(folded));
  if (depth < MAX_DECODE_DEPTH) {
    for (const payload of decodeEmbedded(canonical)) {
      for (const view of deobfuscatedViews(payload, depth + 1)) views.add(view);
    }
  }
  return [...views];
}

export function refang(value: string): string {
  return value
    .replace(/hxxp/giu, 'http')
    .replace(/\s*[[(]\s*\.\s*[\])]\s*/gu, '.')
    .replace(/\s+(?:dot|ponto)\s+/giu, '.')
    .replace(/\s*[[(]\s*(?:at|arroba)\s*[\])]\s*/giu, '@')
    .replace(/\s*:\s*\/\s*\/\s*/gu, '://');
}
