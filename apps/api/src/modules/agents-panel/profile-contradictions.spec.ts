import { describe, expect, it } from 'vitest';

import { profileContradictions } from './profile-contradictions';

const rulesOf = (text: string) => profileContradictions(text).map((c) => c.rule);

describe('profileContradictions', () => {
  it('acusa limite fixo de frases', () => {
    expect(rulesOf('Respondo no máximo 3 ou 4 frases curtas.')).toEqual(['SENTENCE_LIMIT']);
    expect(rulesOf('Mensagens curtas: de 3 a 4 frases curtas no dia a dia.')).toEqual([
      'SENTENCE_LIMIT',
    ]);
  });

  it('acusa a negação de ser profissional, mas aceita não substituir a consulta', () => {
    expect(rulesOf('Não sou médica nem profissional de Educação Física.')).toEqual([
      'NOT_A_PROFESSIONAL',
    ]);
    expect(rulesOf('Não sou médico e não substituo a consulta.')).toEqual([]);
  });

  it('acusa encaminhamento fora dos casos clínicos e aceita os clínicos', () => {
    expect(rulesOf('Aluno com dor: acolho e encaminho ao profissional.')).toEqual([
      'NON_CLINICAL_REFERRAL',
    ]);
    expect(rulesOf('Dúvida de treino eu passo para a equipe e ela encaminha.')).toEqual([
      'NON_CLINICAL_REFERRAL',
    ]);
    expect(rulesOf('Pergunta sobre medicamento ou dose: vou encaminhar para a equipe.')).toEqual(
      [],
    );
  });

  it('devolve o trecho, cortado em 160 caracteres', () => {
    const long = `Respondo em 3 ou 4 frases ${'curtas e claras '.repeat(20)}.`;
    const [found] = profileContradictions(long);
    expect(found?.excerpt.startsWith('Respondo em 3 ou 4 frases')).toBe(true);
    expect(found?.excerpt.length).toBe(160);
  });

  it('texto sem contradição passa limpo', () => {
    expect(profileContradictions('Respondo do tamanho que a pergunta pede.')).toEqual([]);
  });
});
