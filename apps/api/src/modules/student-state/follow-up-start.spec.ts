import { describe, expect, it } from 'vitest';

import {
  declaredStartOf,
  followUpAllowed,
  followUpStartsOn,
  localDateOf,
  protocolDeliveredAt,
  trainingStartsOn,
  type FollowUpFacts,
} from './follow-up-start';

const SATURDAY_EVENING = new Date('2026-12-12T22:54:13Z');
const delivered: FollowUpFacts = { deliveredOn: '2026-12-12', declaredStart: null };

describe('início do acompanhamento', () => {
  it('a data local da entrega respeita o fuso do aluno', () => {
    expect(localDateOf(SATURDAY_EVENING, 'America/Sao_Paulo')).toBe('2026-12-12');
    expect(localDateOf(SATURDAY_EVENING, 'Asia/Tokyo')).toBe('2026-12-13');
    expect(localDateOf(SATURDAY_EVENING, 'Fuso/Inexistente')).toBe('2026-12-12');
  });

  it('o protocolo só conta como entregue quando cada parte teve a primeira versão publicada', () => {
    const training = new Date('2026-12-12T22:54:00Z');
    const nutrition = new Date('2026-12-12T22:55:00Z');
    expect(protocolDeliveredAt([])).toBeNull();
    expect(
      protocolDeliveredAt([
        { domain: 'TRAINING', publishedAt: training },
        { domain: 'NUTRITION', publishedAt: null },
      ]),
    ).toBeNull();
    expect(
      protocolDeliveredAt([
        { domain: 'TRAINING', publishedAt: training },
        { domain: 'TRAINING', publishedAt: new Date('2026-12-20T10:00:00Z') },
        { domain: 'NUTRITION', publishedAt: nutrition },
        { domain: 'NUTRITION', publishedAt: null },
      ]),
    ).toEqual(nutrition);
    expect(protocolDeliveredAt([{ domain: 'TRAINING', publishedAt: training }])).toEqual(training);
  });

  it('a data declarada pelo aluno só vale no formato de data', () => {
    expect(declaredStartOf('2026-12-14')).toBe('2026-12-14');
    expect(declaredStartOf('segunda')).toBeNull();
    expect(declaredStartOf(14)).toBeNull();
    expect(declaredStartOf(undefined)).toBeNull();
  });

  it('o acompanhamento começa no dia seguinte à entrega; o treino, no dia que o aluno disser', () => {
    expect(followUpStartsOn({ deliveredOn: null, declaredStart: null })).toBeNull();
    expect(trainingStartsOn({ deliveredOn: null, declaredStart: '2026-12-14' })).toBeNull();
    expect(followUpStartsOn(delivered)).toBe('2026-12-13');
    expect(trainingStartsOn(delivered)).toBe('2026-12-13');
    expect(trainingStartsOn({ ...delivered, declaredStart: '2026-12-14' })).toBe('2026-12-14');
    expect(trainingStartsOn({ ...delivered, declaredStart: '2026-12-10' })).toBe('2026-12-13');
  });

  it('recebeu no sábado: domingo tem cardápio, mas nada de cobrança de treino nem semanal', () => {
    const sunday = '2026-12-13';
    expect(followUpAllowed(delivered, 'DAILY', '2026-12-12')).toBe(false);
    expect(followUpAllowed(delivered, 'DAILY', sunday)).toBe(true);
    expect(followUpAllowed(delivered, 'MISSED_SESSION', sunday)).toBe(false);
    expect(followUpAllowed(delivered, 'MISSED_SESSION', '2026-12-14')).toBe(true);
    expect(followUpAllowed(delivered, 'WEEKLY', sunday)).toBe(false);
    expect(followUpAllowed(delivered, 'WEEKLY', '2026-12-20')).toBe(true);
  });

  it('disse que começa na segunda: treino só a partir dela', () => {
    const facts = { ...delivered, declaredStart: '2026-12-14' };
    expect(followUpAllowed(facts, 'DAILY', '2026-12-13')).toBe(true);
    expect(followUpAllowed(facts, 'TRAINING_DAY', '2026-12-13')).toBe(false);
    expect(followUpAllowed(facts, 'TRAINING_DAY', '2026-12-14')).toBe(true);
    expect(followUpAllowed(facts, 'MISSED_SESSION', '2026-12-14')).toBe(false);
    expect(followUpAllowed(facts, 'MISSED_SESSION', '2026-12-15')).toBe(true);
  });

  it('sem protocolo entregue não há acompanhamento', () => {
    const none = { deliveredOn: null, declaredStart: null };
    for (const scope of ['DAILY', 'TRAINING_DAY', 'MISSED_SESSION', 'WEEKLY'] as const) {
      expect(followUpAllowed(none, scope, '2026-12-20')).toBe(false);
    }
  });
});
