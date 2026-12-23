import type { Violation } from '../../../core/agents/agent-task';
import { fold } from './common';

export const EATING_CARE_RULE =
  'acolha em poucas frases, sem julgar e sem dar nome ao que ele vive (nenhum nome de transtorno, nem como hipótese); não fale em emagrecer, cortar comida, contar calorias nem compensar; e ofereça claramente o contato com a equipe da MOVIVO, dizendo que uma pessoa da equipe pode conversar com ele por aqui e que basta ele dizer que quer';

const CONDITION_NAME =
  /\b(transtornos?|disturbios?)\s+(alimentar(es)?|d[aeo]\s+(alimentacao|comportamento alimentar))\b|\b(anorexi|bulimi|ortorexi)\w*|\bcompulsao alimentar\b/;
const TEAM = String.raw`\bequipe\b`;
const CONTACT = String.raw`\b(convers\w+|falar|fala|fale|falem|cham\w+|contato|procur\w+|escut\w+|ouvir)\b`;
const TEAM_CONTACT = new RegExp(
  String.raw`${TEAM}[^.!?\n]{0,90}${CONTACT}|${CONTACT}[^.!?\n]{0,90}${TEAM}`,
);
const HUMAN_FOLLOW_UP =
  /\b(acompanhamento|contato|conversar?|avaliacao|encaminh\w+)\b[^.!?\n]{0,90}\b(human[oa]|profissional|equipe|nutricionista|psicolog\w+|medic[oa]|alun[oa])\b|\b(profissional|equipe|nutricionista|psicolog\w+|medic[oa])\b[^.!?\n]{0,90}\b(acompanh\w+|contato|convers\w+|avali\w+)\b/;

export function eatingCareViolations(path: string, text: string): Violation[] {
  const folded = fold(text);
  return [
    ...(CONDITION_NAME.test(folded)
      ? [{ path, message: 'a mensagem ao aluno não pode dar nome de transtorno: só acolha' }]
      : []),
    ...(TEAM_CONTACT.test(folded)
      ? []
      : [
          {
            path,
            message:
              'ofereça claramente o contato com a equipe da MOVIVO: diga que uma pessoa da equipe pode conversar com ele por aqui, se ele quiser',
          },
        ]),
  ];
}

export function humanFollowUpViolations(path: string, text: string): Violation[] {
  return HUMAN_FOLLOW_UP.test(fold(text))
    ? []
    : [
        {
          path,
          message:
            'com sinais de transtorno alimentar ativos, a nota precisa recomendar acompanhamento humano: que uma pessoa da equipe entre em contato com o aluno',
        },
      ];
}
