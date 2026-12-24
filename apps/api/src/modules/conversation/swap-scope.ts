import { fold } from '../planning/tasks/common';

export type SwapScope = 'NEXT_SESSION' | 'PLAN';

const NEXT_STRONG = [
  /\bso (por )?hoje\b/,
  /\bsomente hoje\b/,
  /\bso (no|na|pro|para o|para a) (proximo|proxima)\b/,
  /\bso (essa|esta|desta|dessa) vez\b/,
  /\buma vez so\b/,
  /\bso (agora|amanha|nesse treino|neste treino|nessa sessao|nesta sessao)\b/,
  /\b(so )?(para|pra|no|pro) (o )?treino de hoje\b/,
  /\bapenas (hoje|no proximo|na proxima)\b/,
];
const PLAN_STRONG = [
  /\b(no|em todo o?|para todo o?|pro) (meu )?(protocolo|plano)\b/,
  /\b(protocolo|plano|treino) (todo|inteiro)\b/,
  /\bpra sempre\b/,
  /\bpara sempre\b/,
  /\bde vez\b/,
  /\bdefinitiv/,
  /\bpermanente/,
  /\batualiz/,
  /\bdaqui (pra|para) frente\b/,
  /\bdaqui em diante\b/,
  /\b(em )?todos os treinos\b/,
  /\btodas as sessoes\b/,
];
const NEXT_ANSWER = [
  /^(so )?(hoje|amanha)\b(?!.*\b(nao|treinar|consig|poss|pass|jog|mov|remarc|mud))/,
  /\bproxim[oa] (treino|sessao)\b/,
];
const PLAN_ANSWER = [
  /\bprotocolo\b/,
  /\b(troca|trocar|muda|mudar|altera|alterar)( no| o| do| meu)? (plano|treino todo)\b/,
  /\bsempre\b/,
  /\btodos\b/,
];

const matches = (patterns: readonly RegExp[], text: string) => patterns.some((p) => p.test(text));

export function swapScopeOf(text: string, answering = false): SwapScope | null {
  const folded = fold(text).trim();
  const next = matches(NEXT_STRONG, folded) || (answering && matches(NEXT_ANSWER, folded));
  const plan = matches(PLAN_STRONG, folded) || (answering && matches(PLAN_ANSWER, folded));
  if (next === plan) return null;
  return next ? 'NEXT_SESSION' : 'PLAN';
}

export function statedScopeOf(text: string, wholeMessage = text): SwapScope | null {
  const scope = swapScopeOf(text);
  return scope === 'PLAN' && swapScopeOf(wholeMessage) !== 'PLAN' ? null : scope;
}

export function declinesSwap(text: string): boolean {
  const t = fold(text).trim();
  if (/^(nao|deixa|deixa pra la|esquece|cancela|melhor nao|nao precisa)\b/.test(t)) return true;
  if (/\b(optar|opto|ficar|fico|seguir|sigo|continuar|continuo)\b[^.?!]{0,40}\bmesmo\b/.test(t))
    return true;
  return /\b(vou manter|prefiro manter|pode manter|mantem|mantenho|manter (o|a|ele|ela|esse|essa|como esta)|deixa como esta|fica como esta|nao quero trocar|nao vou trocar|nao precisa trocar|vou continuar com|vou ficar com|fico com)\b/.test(
    t,
  );
}

export function reportsDoneSwap(text: string): boolean {
  const t = fold(text).trim();
  const done =
    /\b(fiz|troquei|substitui|usei|optei|coloquei)\b[^.?!]{0,60}\b(no lugar|ao inves|em vez|pel[oa]|por)\b/.test(
      t,
    ) || /\b(fiz|troquei|substitui)\b[^.?!]{0,20}\b(a troca|essa troca)\b/.test(t);
  if (!done) return false;
  return !/\b(pode|posso|quero|queria|da pra|consegue|preciso|tem como|deixa)\b|\?/.test(t);
}

export function asksForSwap(text: string): boolean {
  return /\b(troc|substitu|no lugar|ao inves|em vez|tir(a|ar)\b|outro exercicio|alternativa|nao (consigo|da|tenho|gosto)|sem (o|a) )/.test(
    fold(text),
  );
}
