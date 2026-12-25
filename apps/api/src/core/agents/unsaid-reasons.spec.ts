import { describe, expect, it } from 'vitest';

import { UNSAID_REASON_MESSAGE, unsaidReasonViolations } from './unsaid-reasons';

const found = (text: string, data: unknown = {}) =>
  unsaidReasonViolations({ messages: ['Oi!', text] }, data);

describe('motivo que o aluno não contou', () => {
  it.each([
    'Mesmo com a semana corrida, você treinou duas vezes.',
    'Com a correria, isso já conta.',
    'Sei que os dias foram corridos por aí.',
    'Acontece, ainda mais quando falta tempo.',
    'A rotina está muito puxada, eu sei.',
  ])('barra quando nada nos dados sustenta: %s', (text) => {
    expect(found(text)).toEqual([{ path: 'messages.1', message: UNSAID_REASON_MESSAGE }]);
  });

  it.each([
    'A corrida da semana ficou para sábado.',
    'Nos próximos 7 dias corridos, foque no sono.',
    'Quantos dias você consegue treinar nesta semana?',
    'Oi! A semana foi corrida por aí? Me conta.',
    'Talvez a rotina corrida tenha pesado.',
    'Se a semana ficar puxada, faça só a sessão principal.',
  ])('não confunde com pergunta, possibilidade ou outro sentido: %s', (text) => {
    expect(found(text)).toEqual([]);
  });

  it.each([
    [
      'mensagem do aluno',
      { state: { conversation: { turns: [{ from: 'student', text: 'foi uma correria' }] } } },
    ],
    ['barreira do check-in', { input: { weeks: [{ checkIn: { barrier: 'Falta de tempo' } }] } }],
    ['memória', { state: { memory: [{ text: 'Faz plantão à noite.', weight: 3 }] } }],
  ])('aceita quando há %s', (_name, data) => {
    expect(found('Com a correria, isso já conta.', data)).toEqual([]);
  });

  it('a própria fala da MOVIVO não vira prova', () => {
    const data = { state: { conversation: { turns: [{ from: 'coach', text: 'que correria' }] } } };
    expect(found('Com a correria, isso já conta.', data)).toHaveLength(1);
  });
});
