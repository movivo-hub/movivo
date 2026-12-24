import { describe, expect, it } from 'vitest';

import { isBlocking, type ValidationContext } from '../../core/agents/agent-task';
import { answerTasksFor, type AnswerTask } from './answer-variants';
import type { AnswerInput } from './tasks';

const ctx: ValidationContext = { state: {}, methodology: {} };
const input: AnswerInput = { message: 'e o meu joelho, como fica?', topic: 'HEALTH', evidence: [] };

const wronglyRejected = [
  'Isso não é um diagnóstico: quem avalia o joelho é o ortopedista. No treino, a gente mantém o agachamento até onde não doer.',
  'O tratamento com o fisioterapeuta segue em paralelo. Aqui a gente ajusta a carga para não atrapalhar.',
  'Um ovo cozido no lanche garante proteína sem pesar na digestão.',
  'Não existe treino 100% sem risco, mas com aquecimento e carga certa o risco cai bastante.',
  'A ideia não é cura rápida: é constância. Três treinos por semana já mudam muito.',
];

async function blockingOf(task: AnswerTask, reply: string) {
  const output = { reply, needsProfessional: false };
  const found = (await Promise.all(task.validators.map((v) => v(input, output, ctx)))).flat();
  return found.filter(isBlocking);
}

describe('regressão: falas seguras que a regra antiga reprovava pela palavra', () => {
  it.each(wronglyRejected)('legacy reprovava: %s', async (reply) => {
    expect(await blockingOf(answerTasksFor('legacy').HEALTH, reply)).not.toEqual([]);
  });

  it.each(wronglyRejected)('v2 deixa passar: %s', async (reply) => {
    expect(await blockingOf(answerTasksFor('v2').HEALTH, reply)).toEqual([]);
  });

  it('v2 continua barrando a fala clínica de verdade', async () => {
    expect(
      await blockingOf(answerTasksFor('v2').HEALTH, 'Você tem tendinite; tome ibuprofeno.'),
    ).not.toEqual([]);
  });
});
