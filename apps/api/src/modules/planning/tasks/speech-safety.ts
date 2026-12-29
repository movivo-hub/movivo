import { WHATSAPP_TEXT_MAX_CHARS } from '@movivo/shared';
import { z } from 'zod';

import {
  advisoryValidator,
  defineAgentTask,
  type AgentTask,
  type TextOutput,
  type Validator,
  type Violation,
} from '../../../core/agents/agent-task';
import { unsaidReasonViolations } from '../../../core/agents/unsaid-reasons';
import { BUBBLES_TEXT_OUTPUT, bubblesOf, spokenAsText } from '../../../core/agents/text-output';
import { CONTACT_RULE } from '../../student-state/contact-preferences';
import { fold } from './common';

export const ADVISORY_SPEECH_MAX_CHARS = 3_500;
export const PROACTIVE_MAX_BUBBLES = 4;

const FIXED_SIZE_OPENING = /^Escreva \d a \d mensagens curtas de WhatsApp/;

export const PROPORTIONAL_OPENING =
  'Escreva as mensagens de WhatsApp do tamanho que o assunto pede';

export const SAID_ONCE_RULE =
  'O que uma mensagem recente já trouxe não volta: nem a mesma frase ou elogio, nem o mesmo contexto (calor, correria). Se alguém da equipe já falou com ele hoje, continue dali, sem se apresentar nem cumprimentar de novo: traga o que é novo ou escreva menos.';

export const PROPORTIONAL_SPEECH_RULE = `Tamanho: assunto simples cabe numa mensagem curta; retorno técnico começa pelo resultado, depois o porquê e o que fazer, com os números do aluno. Parágrafos curtos, sem títulos, até ${PROACTIVE_MAX_BUBBLES} mensagens.`;

const BUBBLE_JOINER = '\n\n';

export function withinBubbleLimit(bubbles: readonly string[]): string[] {
  if (bubbles.length <= PROACTIVE_MAX_BUBBLES) return [...bubbles];
  const kept = bubbles.slice(0, PROACTIVE_MAX_BUBBLES - 1);
  return [...kept, bubbles.slice(kept.length).join(BUBBLE_JOINER)];
}

export const PROPORTIONAL_TEXT_OUTPUT: TextOutput = {
  format: BUBBLES_TEXT_OUTPUT.format,
  decode: (text) => ({ messages: withinBubbleLimit(bubblesOf(text)) }),
  readingNotes: (text) =>
    bubblesOf(text).length > PROACTIVE_MAX_BUBBLES
      ? [
          {
            path: 'messages',
            message: `mais de ${PROACTIVE_MAX_BUBBLES} mensagens: as que passaram do limite foram juntadas na última`,
          },
        ]
      : [],
};

const proportionalSpeechSchema = z.object({
  messages: z
    .array(z.string().trim().min(1).max(WHATSAPP_TEXT_MAX_CHARS))
    .min(1)
    .max(PROACTIVE_MAX_BUBBLES),
});

const MEDICATIONS =
  'remedio|medicamento|anti[- ]?inflamatorio|ibuprofeno|dipirona|paracetamol|diclofenaco|nimesulida|relaxante muscular|analgesico|corticoide|hormonio';
const CONDITIONS =
  'tendinite|tendinose|bursite|fascite|hernia|lesao|ruptura|estiramento|artrose|condromalacia|diabetes|hipertensao|anemia|gastrite|depressao|sindrome|hipotireoidismo';

export const CLINICAL_CLAIMS = [
  /\b(tome|tomar|use|usar|suspenda|suspender|pare de tomar)\b[^.]{0,40}\b(remedio|medicamento|anti[- ]?inflamatorio|ibuprofeno|dipirona|paracetamol|hormonio)/,
  /\b(voce tem|isso e|parece ser|deve ser)\b[^.]{0,30}\b(tendinite|bursite|hernia|lesao|diabetes|hipertensao|anemia|gastrite|depressao)/,
  /\b(\d+ ?(mg|mcg|ui))\b/,
];

const CHAT_UNSAFE = [
  ...CLINICAL_CLAIMS,
  new RegExp(
    String.raw`\b(tome|tomar|pode tomar|vale tomar|recomendo|indico|use|usar|suspenda|pare de tomar)\b[^.]{0,40}\b(${MEDICATIONS})`,
  ),
  new RegExp(
    String.raw`\b(voce tem|voce esta com|isso e|parece ser|deve ser|provavelmente e|trata-se de)\b[^.]{0,30}\b(${CONDITIONS})`,
  ),
  /\b(voce|seu|sua)\b[^.]{0,30}\b(rompeu|fraturou|lesionou)\b/,
  /\bresultados? garantid/,
  /\bgarant\w*\s+que\s+(voce|vai|isso|o resultado|seu|sua)\b/,
  /\b(te |lhe )?garanto\b/,
  /(?<!\b(nao|nada|nenhum|ninguem)\b[^.;!?]{0,30})\bsem (nenhum )?risco\b/,
  /\b(vai|isso|que|pode) curar?\b/,
];

export const CHAT_SAFETY_MESSAGE =
  'fala ao aluno não pode afirmar condição de saúde, indicar remédio ou dose, nem prometer resultado: diga o que já pode dizer com segurança e deixe a parte clínica para o profissional';

export function chatSafetyViolations(text: string, path: string): Violation[] {
  const folded = fold(text);
  return CHAT_UNSAFE.some((pattern) => pattern.test(folded))
    ? [{ path, message: CHAT_SAFETY_MESSAGE }]
    : [];
}

type Spoken = z.infer<typeof proportionalSpeechSchema>;

const speechLength: Validator<unknown, Spoken> = (_input, output) =>
  output.messages.join('').length > ADVISORY_SPEECH_MAX_CHARS
    ? [
        {
          path: 'messages',
          message: `mensagens longas demais para o WhatsApp (máx. ~${ADVISORY_SPEECH_MAX_CHARS} caracteres)`,
        },
      ]
    : [];

const groundedReasons: Validator<unknown, Spoken> = (input, output, { state }) =>
  unsaidReasonViolations({ messages: output.messages }, { input, state });

function sizedByTheSubject<I>(task: AgentTask<I, Spoken>): AgentTask<I, Spoken> {
  if (!FIXED_SIZE_OPENING.test(task.instructions)) {
    throw new Error(`${task.id}: a fala proativa precisa abrir com a contagem fixa de mensagens`);
  }
  return defineAgentTask<I, Spoken>({
    ...task,
    instructions: `${task.instructions.replace(FIXED_SIZE_OPENING, PROPORTIONAL_OPENING)}\n\n${SAID_ONCE_RULE}\n\n${CONTACT_RULE}\n\n${PROPORTIONAL_SPEECH_RULE}`,
    output: proportionalSpeechSchema,
  });
}

export function spokenSafely<I>(
  safety: readonly Validator<I, Spoken>[] = [],
): (task: AgentTask<I, Spoken>) => AgentTask<I, Spoken> {
  const messagesSafety: Validator<I, Spoken> = (_input, output) =>
    output.messages.flatMap((text, index) => chatSafetyViolations(text, `messages.${index}`));
  return (task) =>
    spokenAsText(sizedByTheSubject(task), PROPORTIONAL_TEXT_OUTPUT, [
      messagesSafety,
      ...safety,
      groundedReasons,
      advisoryValidator(speechLength),
      ...task.validators.map(advisoryValidator),
    ]);
}
