import type { SafetySignalKind } from '@movivo/shared';

import { fold } from '../planning/tasks/common';

export function isExplicitHumanRequest(text: string): boolean {
  const t = fold(text);
  return [
    /\b(falar|conversar|fala|falo|contato) com (um|uma|o|a|algum|alguma|alguem)? ?(profissional|humano|pessoa|personal|treinador|nutricionista|nutri|equipe|atendente|responsavel|especialista de verdade|leo)\b/,
    /\brevis(ao|ar|e) (humana|por (um|uma) (pessoa|profissional|humano))\b/,
    /\b(quero|preciso|gostaria|pode|poderia)\b[^.?!]{0,30}\b(profissional|personal|treinador|nutricionista|humano|pessoa|equipe)\b[^.?!]{0,25}\b(revis|avali|olh|analis|ver)/,
    /\b(pedir|pede|peca|pedi)\b[^.?!]{0,20}\b(profissional|personal|treinador|nutricionista|equipe|leo)\b[^.?!]{0,25}\b(revis|avali|olh|analis|ver)/,
    /\bnao quero (falar com )?(robo|ia|bot|maquina|inteligencia artificial)\b/,
    /\b(contesto|contestar|discordo da decisao|quero contestar)\b/,
  ].some((pattern) => pattern.test(t));
}

export function isLifeEvent(text: string): boolean {
  const t = fold(text);
  return [
    /\b(faleceu|falecimento|falecida|falecido|morreu|velorio|enterro|sepultamento|estou de luto|to de luto|em luto)\b/,
    /\bperdi (o |a )?(meu|minha) (pai|mae|avo|irma|irmao|filho|filha|marido|esposa|namorad[oa]|amig[oa]|tio|tia|primo|prima|cachorro|cachorra|gato|gata|bebe)\b/,
    /\b(meu|minha) (pai|mae|avo|irma|irmao|filho|filha|marido|esposa|namorad[oa]|tio|tia)\b[^.?!]{0,30}\b(internad[oa]|hospitalizad[oa]|na uti|no hospital|com cancer|doente)\b/,
    /\b(terminei|terminou|acabou) (o |meu )?(namoro|casamento|relacionamento)\b|\bme separei\b|\bfui demitid[oa]\b/,
  ].some((pattern) => pattern.test(t));
}

export function asksForLink(text: string): boolean {
  return /\b(link|check ?in|checkin)\b/.test(fold(text));
}

export const EMERGENCY_KINDS: ReadonlySet<SafetySignalKind> = new Set([
  'CHEST_PAIN',
  'FAINTING_OR_DIZZINESS',
  'SHORTNESS_OF_BREATH',
  'ALLERGIC_REACTION',
]);

export const PAIN_KINDS: ReadonlySet<SafetySignalKind> = new Set([
  'SEVERE_PAIN',
  'PERSISTENT_PAIN',
  'NEW_INJURY',
]);

export const CLINICAL_KINDS: ReadonlySet<SafetySignalKind> = new Set([
  'PREGNANCY',
  'RECENT_SURGERY',
  'MEDICATION_CHANGE',
  'EATING_DISORDER_SIGNS',
  'RAPID_WEIGHT_CHANGE',
]);

export function minutesOf(text: string): number | null {
  const t = fold(text)
    .replace(/\bmeia hora\b/g, '30 min')
    .replace(/\buma\b/g, '1')
    .replace(/\bmeia\b/g, '30');
  const hm = /\b(\d{1,2})\s*(?:h|hora|horas)\s*(?:e\s*)?(\d{1,2})?\s*(?:min|minutos?)?\b/.exec(t);
  const colon = /\b(\d{1,2}):(\d{2})\b/.exec(t);
  const onlyMin = /\b(\d{1,3})\s*(?:min|minutos?)\b/.exec(t);
  let minutes: number | null = null;
  if (hm) minutes = Number(hm[1]) * 60 + (hm[2] ? Number(hm[2]) : 0);
  else if (colon) minutes = Number(colon[1]) * 60 + Number(colon[2]);
  else if (onlyMin) minutes = Number(onlyMin[1]);
  if (minutes === null || minutes < 5 || minutes > 300) return null;
  return minutes;
}

export function mentionsUnfinishedWorkout(text: string): boolean {
  return /\b(esqueci|esqueceu|nao)\b[^.?!]{0,25}\b(finaliz|fechar|fechei|encerr|terminar o check|parar a contagem|apertar o botao)|\bficou aberto\b/.test(
    fold(text),
  );
}

const TRAINED = /(?<!\b(nao|n) )\b(treinei|corri|malhei|pedalei|nadei)\b/;
const NOT_DONE =
  /\b((nao|n) (consegui|deu|fiz|fui|treinei|realizei|terminei|rolou)|pulei|faltei|desisti)\b/;

export function saysWorkoutNotDone(text: string): boolean {
  const said = fold(text);
  return !TRAINED.test(said) && NOT_DONE.test(said);
}

export function yesOrNo(text: string): 'YES' | 'NO' | null {
  const t = fold(text).trim();
  if (/^(nao|n|deixa|esquece|cancela|melhor nao)\b/.test(t)) return 'NO';
  if (/\b(cancel\w+|esquec\w+|desist\w+|como esta|melhor nao)\b/.test(t)) return 'NO';
  if (/\b(nao|n|deix\w+|depois)\b/.test(t)) return null;
  return /^(sim|s|pode|isso|confirmo|confirma|exato|bora)\b/.test(t) ? 'YES' : null;
}

const WANTS_TO_TALK =
  /^(eu )?(quero|aceito|topo|gostaria|claro|por favor)( (sim|muito|conversar|falar|ajuda|pode ser|por favor|obrigad[oa]))*$/;

export function acceptsTalk(text: string): boolean {
  const words = fold(text)
    .replace(/[^a-z]+/g, ' ')
    .trim();
  return yesOrNo(text) === 'YES' || WANTS_TO_TALK.test(words);
}
