import { describe, expect, it, vi } from 'vitest';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import { checkIns, sessionExecutions } from '../../core/database/schema';
import { composeQuestions } from '../checkin-v2/questions';
import { FormMessageService } from './form-message.service';

const USER = '11111111-1111-4111-8111-111111111111';
const QUESTIONS = composeQuestions({
  adherenceRate: null,
  lowAdherenceRate: 0.6,
  strengthSessionsLastWeek: 0,
  rpeAbovePlanned: null,
  foodLogDaysLast7: 0,
  hasNutritionPlan: true,
  daysSinceWeight: null,
});

function setup(table: unknown, row: object | null) {
  const push = vi.fn(async (_userId: string, _message: { text: string }) => 'ENQUEUED');
  const { db } = fakeTransaction([[table, row ? [row] : []]]);
  return { service: new FormMessageService(db, { push } as never), push };
}
const workout = (over: object = {}) => ({
  comment: 'Foi tranquilo hoje',
  status: 'COMPLETED',
  title: 'Força A',
  ...over,
});

describe('o que o aluno escreve no formulário chega à conversa', () => {
  it('mudança pedida no check-in vira mensagem dele, com a pergunta que respondeu', async () => {
    const { service, push } = setup(checkIns, {
      questions: QUESTIONS,
      answers: { help_with: ' Quero treinar 4 dias ' },
    });
    await service.changeRequest(USER, 'c1');
    expect(push).toHaveBeenCalledWith(USER, {
      text: 'Quero treinar 4 dias',
      ts: expect.any(Number),
      messageId: 'check-in_c1',
      replyTo: expect.stringContaining('alguma alteração no seu protocolo'),
    });
  });

  it('check-in sem pedido, ou que não existe, não abre conversa', async () => {
    for (const row of [{ questions: QUESTIONS, answers: { help_with: 'não' } }, null]) {
      const { service, push } = setup(checkIns, row);
      await service.changeRequest(USER, 'c1');
      expect(push).not.toHaveBeenCalled();
    }
  });

  it('dor ou condição nova da reavaliação chega à conversa com a pergunta que ele respondeu', async () => {
    const { service, push } = setup(checkIns, null);
    const none = { newPainOrInjury: false, newCondition: false, notes: '' };
    await service.health(USER, 'r1', none);
    expect(push).not.toHaveBeenCalled();
    await service.health(USER, 'r1', { ...none, newPainOrInjury: true, notes: 'Dói o joelho' });
    await service.health(USER, 'r1', { ...none, newPainOrInjury: true });
    await service.health(USER, 'r1', { ...none, newCondition: true });
    expect(push).toHaveBeenNthCalledWith(1, USER, {
      text: 'Dói o joelho',
      ts: expect.any(Number),
      messageId: 'reassessment_r1',
      replyTo: 'Teve alguma dor ou lesão nova?',
    });
    expect(push.mock.calls.slice(1).map(([, message]) => message.text)).toEqual([
      'Sim, tive dor ou lesão nova.',
      'Sim, surgiu uma condição de saúde ou mudança de medicação.',
    ]);
  });

  it('treino interrompido ou com sinal de risco no texto é respondido na hora', async () => {
    const stopped = setup(
      sessionExecutions,
      workout({ status: 'ABANDONED', comment: 'Sem tempo' }),
    );
    expect(await stopped.service.urgentComment(USER, 'e1')).toBe(true);
    expect(stopped.push).toHaveBeenCalledWith(
      USER,
      expect.objectContaining({
        text: 'Sem tempo',
        messageId: 'workout_e1',
        replyTo: expect.stringContaining('interrompeu o treino "Força A"'),
      }),
    );
    const risky = setup(sessionExecutions, workout({ comment: 'Senti aperto no peito' }));
    expect(await risky.service.urgentComment(USER, 'e1')).toBe(true);
    expect(risky.push).toHaveBeenCalledOnce();
  });

  it('comentário comum espera o retorno do treino', async () => {
    for (const row of [workout(), workout({ comment: null }), null]) {
      const { service, push } = setup(sessionExecutions, row);
      expect(await service.urgentComment(USER, 'e1')).toBe(false);
      expect(push).not.toHaveBeenCalled();
    }
  });

  it('depois do retorno segue o trecho do pedido, ou o comentário inteiro', async () => {
    const { service, push } = setup(sessionExecutions, workout({ title: null }));
    await service.comment(USER, 'e1', 'Dá pra trocar?');
    await service.comment(USER, 'e1');
    expect(push.mock.calls.map(([, message]) => message.text)).toEqual([
      'Dá pra trocar?',
      'Foi tranquilo hoje',
    ]);
    expect(push).toHaveBeenCalledWith(
      USER,
      expect.objectContaining({ replyTo: 'Como você se sentiu no treino?' }),
    );
    const silent = setup(sessionExecutions, workout({ comment: null }));
    await silent.service.comment(USER, 'e1');
    expect(silent.push).not.toHaveBeenCalled();
  });
});
