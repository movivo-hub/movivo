import { describe, expect, it } from 'vitest';

import { specialistAnswerTasks } from './tasks';

const context = { state: {}, methodology: {} } as never;
type Found = { message: string };
const violationsOf = (reply: string, mustInclude: string[]): Found[] =>
  specialistAnswerTasks.HEALTH.validators.flatMap((validate) => {
    const result = validate(
      {
        message: 'garganta coçando depois do camarão',
        topic: 'HEALTH',
        situation: { kind: 'ALLERGIC_REACTION', facts: {}, mustInclude },
      },
      { reply, needsProfessional: false },
      context,
    );
    return Array.isArray(result) ? (result as Found[]) : [];
  });

describe('conferência do essencial nas situações', () => {
  it('resposta de alergia sem o SAMU 192 é reprovada', () => {
    expect(
      violationsOf('Pare de comer agora e observe como você fica.', ['192']).some((v) =>
        v.message.includes('"192"'),
      ),
    ).toBe(true);
  });

  it('com o 192 escrito, passa', () => {
    expect(
      violationsOf('Pare de comer agora. Se a garganta fechar, ligue para o SAMU (192).', [
        '192',
      ]).some((v) => v.message.includes('"192"')),
    ).toBe(false);
  });
});
