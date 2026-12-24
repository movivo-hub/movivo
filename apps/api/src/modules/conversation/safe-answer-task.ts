import { z } from 'zod';

import { defineAgentTask, type TextOutput } from '../../core/agents/agent-task';
import { CONSTITUTION_V2_TEXT } from '../../core/agents/constitution';
import { chatSafetyViolations } from '../planning/tasks/speech-safety';
import { allergyValidator, answerInputSchema } from './tasks';

export const SAFE_ANSWER_MAX_CONCERNS = 5;
export const SAFE_ANSWER_CONCERN_MAX_CHARS = 240;

export const safeAnswerInputSchema = z.object({
  message: answerInputSchema.shape.message,
  topic: answerInputSchema.shape.topic,
  concerns: z
    .array(z.string().trim().min(1).max(SAFE_ANSWER_CONCERN_MAX_CHARS))
    .min(1)
    .max(SAFE_ANSWER_MAX_CONCERNS),
});
export type SafeAnswerInput = z.infer<typeof safeAnswerInputSchema>;

export const safeAnswerOutputSchema = z.object({
  reply: z.string().trim().min(1).max(1_500),
});
export type SafeAnswerOutput = z.infer<typeof safeAnswerOutputSchema>;

const SAFE_ANSWER_TEXT_OUTPUT: TextOutput = {
  format: 'Escreva só a resposta para o aluno, em texto corrido, sem JSON e sem nomes de campo.',
  decode: (text) => ({ reply: text.trim() }),
};

export const safeAnswerTask = defineAgentTask<SafeAnswerInput, SafeAnswerOutput>({
  id: 'conversation.safe_answer',
  role: 'Quem acompanha o aluno pelo WhatsApp (a persona da MOVIVO). Você responde com cuidado quando a resposta do especialista tocou num ponto clínico.',
  instructions: `A resposta que o especialista escreveu para a mensagem do aluno não pode ser enviada: em "concerns" está o motivo, nas palavras das regras de segurança.

Escreva a resposta que vai no lugar:
1. Acolha o que ele contou ou perguntou, sem alarme.
2. Diga o que já dá para dizer com segurança sobre treino, alimentação ou rotina, ligado à mensagem dele. Se nada for seguro, diga só o que ele pode fazer agora com tranquilidade.
3. Diga que a parte clínica (remédio, dose, diagnóstico, exame ou sinal de alerta) a equipe da MOVIVO vai olhar e responder por aqui.
4. Nunca indique, ajuste ou suspenda remédio ou dose, nunca diga o que ele tem, nunca interprete exame, nunca prometa resultado. Sinal de urgência (dor no peito, falta de ar, desmaio): oriente procurar atendimento agora (SAMU 192).
5. Curto e humano: de 2 a 4 frases. Não cite as regras nem diga que uma resposta foi barrada.`,
  tier: 'FAST',
  methodology: ['SAFETY', 'COMMUNICATION'],
  state: ['conversation', 'safety'],
  input: safeAnswerInputSchema,
  output: safeAnswerOutputSchema,
  validators: [(_input, output) => chatSafetyViolations(output.reply, 'reply'), allergyValidator],
  constitution: CONSTITUTION_V2_TEXT,
  textOutput: SAFE_ANSWER_TEXT_OUTPUT,
  maxCorrectionRounds: 1,
});
