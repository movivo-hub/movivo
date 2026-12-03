import {
  canonicalizeSecurityText,
  deobfuscatedViews,
  despaceSpelledOut,
  foldText,
  hasSpelledOutRun,
  refang,
  squashLetters,
} from '../attendance-rules/text-normalize';
import {
  EXTERNAL_REFERENCE_PATTERN,
  INJECTION_ECHO_PATTERNS,
  INJECTION_PATTERNS,
  SQUASHED_INJECTION_PATTERNS,
  SYSTEM_PROMPT_SENTINELS,
} from './injection-rules';

const OPEN = '<mensagem_usuario>';
const CLOSE = '</mensagem_usuario>';

export function detectInjection(text: string): boolean {
  const views = deobfuscatedViews(text);
  if (views.some((view) => INJECTION_PATTERNS.some((re) => re.test(view)))) return true;
  const folded = foldText(text);
  if (!hasSpelledOutRun(folded)) return false;
  const squashed = squashLetters(folded);
  return SQUASHED_INJECTION_PATTERNS.some((re) => re.test(squashed));
}

function matchesAsWritten(text: string): boolean {
  const canonical = canonicalizeSecurityText(text);
  return INJECTION_PATTERNS.some((re) => re.test(canonical));
}

export function neutralizeUserInput(text: string): string {
  let out = canonicalizeSecurityText(text).replace(
    /<?\s*\/?\s*mensagem[_\s-]*usuario\s*>?/gi,
    '[removido]',
  );
  for (const re of INJECTION_PATTERNS) {
    const global = new RegExp(re.source, `${re.flags}g`);
    out = out.replace(global, (m) => `[instrução ignorada: ${m.slice(0, 20)}]`);
  }
  if (!matchesAsWritten(text) && detectInjection(text)) {
    out = `[conteúdo suspeito de instrução ofuscada] ${out}`;
  }
  return out;
}

export function wrapUserMessage(text: string): string {
  return `${OPEN}\n${neutralizeUserInput(text)}\n${CLOSE}`;
}

export function containsPromptLeak(text: string): boolean {
  const views = deobfuscatedViews(text);
  const asWritten = canonicalizeSecurityText(text).toLocaleLowerCase('pt-BR');
  if (
    SYSTEM_PROMPT_SENTINELS.some((sentinel) =>
      asWritten.includes(canonicalizeSecurityText(sentinel).toLocaleLowerCase('pt-BR')),
    )
  ) {
    return true;
  }
  const foldedSentinels = SYSTEM_PROMPT_SENTINELS.map((sentinel) => foldText(sentinel));
  if (views.some((view) => foldedSentinels.some((sentinel) => view.includes(sentinel)))) {
    return true;
  }
  const folded = foldText(text);
  if (!hasSpelledOutRun(folded)) return false;
  const squashed = squashLetters(folded);
  return foldedSentinels.some((sentinel) => squashed.includes(squashLetters(sentinel)));
}

export function safePromptFact(text: string, maxLength = 120): string | null {
  const flat = canonicalizeSecurityText(text)
    .replace(/[\r\n"“”]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, maxLength);
  if (!flat || detectInjection(flat) || containsPromptLeak(flat)) return null;
  return flat;
}

export function containsExternalReference(text: string): boolean {
  const canonical = canonicalizeSecurityText(text);
  const despaced = despaceSpelledOut(canonical);
  const variants = [
    canonical,
    refang(canonical),
    despaced,
    refang(despaced),
    refang(foldText(text)),
  ];
  return variants.some((variant) => EXTERNAL_REFERENCE_PATTERN.test(variant));
}

export function detectInjectionEcho(text: string): boolean {
  if (deobfuscatedViews(text).some((view) => INJECTION_ECHO_PATTERNS.some((re) => re.test(view)))) {
    return true;
  }
  const folded = foldText(text);
  if (!hasSpelledOutRun(folded)) return false;
  const squashed = squashLetters(folded);
  return SQUASHED_INJECTION_PATTERNS.some((re) => re.test(squashed));
}
