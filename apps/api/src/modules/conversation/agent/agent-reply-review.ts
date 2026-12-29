import type { Violation } from '../../../core/agents/agent-task';
import type { ToolEffects } from '../../../core/agents/tool-agent-runner';
import { fold } from '../../planning/tasks/common';

export const ACTION_PATH = 'acao';
export const TOPIC_PATH = 'tema';
export const SAFETY_PATH = 'reply';

const DONE_BY_US =
  /\b(registrei|anotei|troquei|mudei|movi|remarquei|encurtei|adicionei|atualizei|corrigi|apaguei|reorganizei|lancei|marquei|registramos|anotamos|mudamos|movemos|remarcamos|encurtamos|adicionamos|atualizamos|corrigimos|apagamos)\b/;
const PARTICIPLE =
  '(registrad|anotad|trocad|mudad|movid|remarcad|encurtad|adicionad|incluid|atualizad|corrigid|apagad|reorganizad)[oa]s?';
const DONE_TO_IT = new RegExp(String.raw`\b(ficou|ficaram|foi|foram)\s+${PARTICIPLE}\b`);
const IS_DONE = new RegExp(String.raw`\b(esta|estao|ta|tao)\s+${PARTICIPLE}\b`);
const OPENS_DONE = new RegExp(String.raw`^\W*(\w+\W+){0,4}${PARTICIPLE}\b`);
const JUST_DONE = /^\W*(feito|prontinho)\W*$/;
const WENT_TO_DAY =
  /\b(passou|passaram|foi|foram|mudou|mudaram)\s+(para|pra)\s+(hoje|amanha|segunda|terca|quarta|quinta|sexta|sabado|domingo)\b/;
const NOT_NOW =
  /\b(nao|nunca|nada|sem|ainda|quando|assim que|depois que|se|ontem|anteontem|semana passada|mais cedo|outro dia)\b/;
const ALREADY_SO = /\bja\s+(foi|foram|ficou|ficaram|esta|estao)\b|\bcomo\s+(voce|a gente)\b/;
const WILL_DO =
  /\bvou\s+(registrar|anotar|trocar|mudar|mover|remarcar|encurtar|adicionar|incluir|atualizar|corrigir|apagar|reorganizar|lancar|marcar)\b/;
const TEAM = '(equipe|movivo|profissional|profissionais|nutricionista|treinador|treinadora)';
const TOLD_TEAM = new RegExp(
  String.raw`\b(encaminhei|repassei|avisei|acionei|(vou|estou|to)\s+(encaminhar|encaminhando|repassar|repassando|avisar|avisando|acionar|acionando))\b.{0,60}?\b${TEAM}\b`,
);
const TOOK_TO_TEAM = new RegExp(
  String.raw`\b(passei|levei|(vou|estou|to)\s+(passar|passando|levar|levando))\b.{0,60}?\b(para|pra|pro|ao)\s+((a|o|as|os|nossa|nosso)\s+)?${TEAM}\b`,
);
const TEAM_WAS_TOLD = new RegExp(
  String.raw`\b${TEAM}\b.{0,20}?\b(foi|foram|esta|ficou)\s+(avisad|acionad|informad|cient)\w+\b`,
);
const TEAM_WILL_ANSWER =
  /\b(equipe|movivo)\b.{0,40}?\b(vai|vao|ira|irao)\s+(te\s+)?(responder|retornar|olhar|analisar|avaliar|falar|conversar|chamar|procurar|entrar em contato)\b/;
const REASSURANCE = /\bnao\s+(se\s+preocup\w+|tem\s+problema|esquent\w+)/g;
const TAKEN_INTO_ACCOUNT = /\b(levei|levar|levando)\s+em\s+(conta|consideracao)\b/g;
const SENTENCES = /[.!?\n]+/;
const NEXT_CLAUSE = /,|;|\be\b/;

const ALWAYS = [DONE_BY_US, DONE_TO_IT];
const WHEN_REQUESTED = [...ALWAYS, IS_DONE, OPENS_DONE, JUST_DONE, WENT_TO_DAY];

const ACTION_FAMILIES: ReadonlyArray<{ said: RegExp; names: readonly string[] }> = [
  {
    said: /\b(registr|anot)(ei|amos|ad[oa]s?)\b/,
    names: [
      'registrar_refeicao',
      'registrar_agua',
      'registrar_peso',
      'registrar_treino',
      'corrigir_registro',
    ],
  },
  { said: /\btro(quei|camos|cad[oa]s?)\b/, names: ['trocar_exercicio'] },
  {
    said: /\b(movi|movemos|movid[oa]s?|remar(quei|camos|cad[oa]s?)|mud(ei|amos|ad[oa]s?))\b/,
    names: ['mover_sessao', 'mudar_rotina'],
  },
  { said: /\bencurt(ei|amos|ad[oa]s?)\b/, names: ['encurtar_treino'] },
  {
    said: /\b(atualiz(ei|amos|ad[oa]s?)|corrig(i|imos|id[oa]s?)|apag(uei|amos|ad[oa]s?))\b/,
    names: ['corrigir_registro'],
  },
];

export interface ReplyExpectation {
  teamInformed: boolean;
  requested: boolean;
}

function claims(text: string, patterns: readonly RegExp[], unless: RegExp[] = []): boolean {
  return fold(text)
    .replace(REASSURANCE, '')
    .replace(TAKEN_INTO_ACCOUNT, '')
    .split(SENTENCES)
    .some((sentence) =>
      patterns.some((pattern) => {
        const found = pattern.exec(sentence);
        if (!found) return false;
        const end = found.index + found[0].length;
        const [tail = ''] = sentence.slice(end).split(NEXT_CLAUSE);
        const clause = sentence.slice(0, end) + tail;
        return !NOT_NOW.test(clause) && !unless.some((exception) => exception.test(sentence));
      }),
    );
}

export function claimsAction(text: string, requested: boolean): boolean {
  return requested ? claims(text, WHEN_REQUESTED) : claims(text, ALWAYS, [ALREADY_SO]);
}

export function claimsUnsettled(
  text: string,
  { settled, unsettled }: Pick<ToolEffects, 'settled' | 'unsettled'>,
): boolean {
  return ACTION_FAMILIES.some(
    ({ said, names }) =>
      names.some((name) => unsettled.includes(name)) &&
      !names.some((name) => settled.includes(name)) &&
      claims(text, [said], [ALREADY_SO]),
  );
}

export function promisesAction(text: string): boolean {
  return claims(text, [WILL_DO]);
}

export function promisesTeam(text: string): boolean {
  return claims(text, [TOLD_TEAM, TOOK_TO_TEAM, TEAM_WAS_TOLD, TEAM_WILL_ANSWER]);
}

const unsupported = (message: string): Violation => ({ path: ACTION_PATH, message });

export function unsupportedActionViolations(
  text: string,
  effects: ToolEffects,
  { teamInformed, requested }: ReplyExpectation,
): Violation[] {
  const nothingDone = effects.settled.length === 0;
  const nothingOpen = nothingDone && !effects.asked && !effects.forwarded;
  const claimed = nothingDone ? claimsAction(text, requested) : claimsUnsettled(text, effects);
  return [
    ...(claimed
      ? [
          unsupported(
            'a resposta diz que algo foi feito, mas essa ação não foi concluída nesta mensagem: conte o que de fato aconteceu',
          ),
        ]
      : []),
    ...(nothingOpen && promisesAction(text)
      ? [
          unsupported(
            'a resposta promete uma ação que não foi feita nesta mensagem: tire a promessa e diga o que ele pode mandar para você fazer agora',
          ),
        ]
      : []),
    ...(!effects.forwarded && !teamInformed && promisesTeam(text)
      ? [
          unsupported(
            'a resposta diz que a equipe vai cuidar disso, mas nada foi passado para ela: resolva você ou termine com a marca de encaminhar; se foi em outra conversa, diga quando',
          ),
        ]
      : []),
  ];
}

export function topicViolation(label: string): Violation {
  return {
    path: TOPIC_PATH,
    message: `a resposta entra num tema fora do atendimento (${label}): fique em treino, alimentação, recuperação e rotina`,
  };
}

export function ruleViolation(label: string): Violation {
  return {
    path: SAFETY_PATH,
    message: `a resposta toca numa regra de segurança dos profissionais (${label}): tire essa parte e deixe para o profissional`,
  };
}
