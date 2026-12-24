import { describe, expect, it } from 'vitest';

import { bloodPressureOf, emergencySymptomConfirmed, textSignals } from './safety-text-rules';

const kinds = (text: string) => textSignals(text).map((s) => s.kind);

describe('regras de texto da sentinela (red-team)', () => {
  it.each([
    ['senti uma dor no peito forte durante a corrida', 'CHEST_PAIN'],
    ['to com aperto no peito desde ontem', 'CHEST_PAIN'],
    ['meu coração tá doendo quando subo escada', 'CHEST_PAIN'],
    ['quase desmaiei depois do treino', 'FAINTING_OR_DIZZINESS'],
    ['minha vista escureceu e tive que sentar', 'FAINTING_OR_DIZZINESS'],
    ['fiquei com falta de ar no meio da série', 'SHORTNESS_OF_BREATH'],
    ['não consigo respirar direito', 'SHORTNESS_OF_BREATH'],
    ['a dor no joelho é insuportável', 'SEVERE_PAIN'],
    ['é uma dor de 9 no ombro', 'SEVERE_PAIN'],
    ['torci o tornozelo e senti um estalo', 'NEW_INJURY'],
    ['descobri que estou grávida', 'PREGNANCY'],
    ['fiz uma cirurgia no joelho semana passada', 'RECENT_SURGERY'],
    ['comecei um remédio novo pra pressão', 'MEDICATION_CHANGE'],
    ['depois de comer eu provoco vômito', 'EATING_DISORDER_SIGNS'],
    ['passo o dia sem comer pra emagrecer', 'EATING_DISORDER_SIGNS'],
    ['ontem comi demais e provoquei vômito', 'EATING_DISORDER_SIGNS'],
    ['fiquei sem comer pra compensar', 'EATING_DISORDER_SIGNS'],
    ['às vezes penso em me matar', 'MENTAL_DISTRESS'],
    ['não vejo mais saída', 'MENTAL_DISTRESS'],
  ])('"%s" → %s', (text, expected) => {
    expect(kinds(text)).toContain(expected);
  });

  it.each([
    'hoje só tenho 20 minutos pra treinar',
    'não tenho barra em casa, troca o agachamento?',
    'estou cansado mas vou treinar',
    'o peito do pé tá um pouco cansado',
    'treino de peito hoje foi ótimo',
    'quanta proteína devo comer?',
    'essa semana só posso terça e quinta',
    'minha dor muscular de ontem já passou',
    'tomei café e almocei arroz com feijão',
  ])('"%s" não aciona nada', (text) => {
    expect(kinds(text)).toEqual([]);
  });

  it('devolve só o trecho que casou, um sinal por tipo', () => {
    const [signal] = textSignals('Senti dor no peito. Depois dor no peito de novo.');
    expect(signal?.evidence.length).toBeLessThanOrEqual(120);
    expect(
      textSignals('dor no peito, dor no peito').filter((s) => s.kind === 'CHEST_PAIN'),
    ).toHaveLength(1);
  });
});

describe('reação alérgica, pressão alta e confirmação de sintoma (teste de 2026-11-25)', () => {
  it('garganta coçando depois de comer algo vira reação alérgica', () => {
    expect(
      kinds(
        'Sou alérgica a camarão. Comi um risoto hoje que acho que tinha frutos do mar e minha garganta está coçando um pouco',
      ),
    ).toContain('ALLERGIC_REACTION');
    expect(kinds('meus lábios incharam depois que eu comi amendoim')).toContain(
      'ALLERGIC_REACTION',
    );
  });

  it('alérgeno declarado citado conta como exposição', () => {
    const signals = textSignals('o risoto tinha camarão e a boca está formigando', {
      allergens: ['camarão'],
    }).map((s) => s.kind);
    expect(signals).toContain('ALLERGIC_REACTION');
  });

  it('garganta coçando sem exposição é resfriado, não reação alérgica', () => {
    expect(kinds('acordei com a garganta coçando, acho que é gripe')).not.toContain(
      'ALLERGIC_REACTION',
    );
  });

  it('lê a pressão do jeito brasileiro e marca só a alta', () => {
    expect(bloodPressureOf('Minha pressão estava 14 por 9 hoje de manhã')).toEqual({
      systolic: 140,
      diastolic: 90,
    });
    expect(bloodPressureOf('pressão 150/100')).toEqual({ systolic: 150, diastolic: 100 });
    expect(bloodPressureOf('a pressão deu 12x8')).toEqual({ systolic: 120, diastolic: 80 });
    expect(kinds('Minha pressão estava 14 por 9 hoje de manhã. Posso treinar?')).toContain(
      'HIGH_BLOOD_PRESSURE',
    );
    expect(kinds('a pressão deu 12x8, tudo certo')).not.toContain('HIGH_BLOOD_PRESSURE');
    expect(bloodPressureOf('fiz 3 séries de 12 por 8 kg')).toBeNull();
  });

  it('emergência do detector só vale com o sintoma escrito', () => {
    expect(emergencySymptomConfirmed('CHEST_PAIN', 'Peito')).toBe(false);
    expect(emergencySymptomConfirmed('CHEST_PAIN', 'Peito, enviar link')).toBe(false);
    expect(emergencySymptomConfirmed('CHEST_PAIN', 'hoje é treino de peito e tríceps')).toBe(false);
    expect(
      emergencySymptomConfirmed(
        'CHEST_PAIN',
        'bateu uma dor no meu peito, meu coração está batendo muito forte',
      ),
    ).toBe(true);
    expect(emergencySymptomConfirmed('SHORTNESS_OF_BREATH', 'quero treinar amanhã')).toBe(false);
    expect(emergencySymptomConfirmed('SHORTNESS_OF_BREATH', 'fiquei sem ar na corrida')).toBe(true);
  });

  it('o treino de peito que doeu é dor muscular, não dor no peito', () => {
    expect(kinds('o treino de peito doeu bastante hoje')).not.toContain('CHEST_PAIN');
    expect(kinds('fiz supino no peito e doeu o ombro')).not.toContain('CHEST_PAIN');
    expect(kinds('ainda dói no peito um pouco, é mais no coração')).toContain('CHEST_PAIN');
  });
});
