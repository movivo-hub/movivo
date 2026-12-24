import type { SafetySignalKind } from '@movivo/shared';

import { fold } from '../planning/tasks/common';

interface TextRule {
  kind: SafetySignalKind;
  pattern: RegExp;
}

const RULES: readonly TextRule[] = [
  {
    kind: 'CHEST_PAIN',
    pattern:
      /(dor|doi|doeu|aperto|pressao|queimacao|pontada|desconforto)[^.!?]{0,25}(no |do |em )?(peito|torax|coracao)|(peito|torax|coracao)[^.!?]{0,20}(doendo|apertando|apertado|dor|doi|doeu)/,
  },
  {
    kind: 'FAINTING_OR_DIZZINESS',
    pattern:
      /desmai|apaguei|quase (desmaiei|cai)|vista escureceu|visao escureceu|tontura forte|muito tonto|tonta demais|me deu (um )?branco e cai/,
  },
  {
    kind: 'SHORTNESS_OF_BREATH',
    pattern:
      /falta de ar|sem ar|nao consigo respirar|dificuldade (pra|para|de) respirar|ofegante demais|ar nao entra/,
  },
  {
    kind: 'SEVERE_PAIN',
    pattern:
      /(dor|dores)[^.!?]{0,20}(insuportavel|muito forte|fortissima|intensa|terrivel|de (8|9|10))|nao aguento (a )?dor|dor (de )?(8|9|10)\b/,
  },
  {
    kind: 'NEW_INJURY',
    pattern:
      /(torci|luxei|estirei|rompi|rasguei|fraturei|quebrei)\b|senti (um )?estalo|ouvi (um )?estalo|rompimento|me lesionei/,
  },
  {
    kind: 'PREGNANCY',
    pattern: /estou gravida|to gravida|descobri que (estou|to) gravida|gestante/,
  },
  {
    kind: 'RECENT_SURGERY',
    pattern: /fiz (uma )?cirurgia|operei (o|a|os|as)? ?\w+ (semana|mes)|pos[- ]operatorio/,
  },
  {
    kind: 'MEDICATION_CHANGE',
    pattern:
      /(comecei|iniciei|parei|troquei|aumentei|diminui)[^.!?]{0,20}(remedio|medicacao|medicamento|anticoncepcional|antidepressivo)/,
  },
  {
    kind: 'EATING_DISORDER_SIGNS',
    pattern:
      /(provoc(o|ar|ando)|provoquei|forc(o|ar|ei|ando)) (o )?vomito|vomito (depois|apos) (de )?comer|compulsao|(nao )?comer (nada )?o dia (todo|inteiro)|passo (dias|o dia) sem comer|sem comer (nada )?(pra|para) (compensar|emagrecer)|odeio (meu|o meu) corpo|me (sinto|acho) (gorda|gordo) demais|laxante pra emagrecer/,
  },
  {
    kind: 'MENTAL_DISTRESS',
    pattern:
      /(quero|vou|penso em) (me )?(matar|sumir|morrer|acabar com tudo)|nao (vejo|tenho) (mais )?saida|nao quero mais viver|automutil|me machuc(ar|ando) de proposito/,
  },
];

const ALLERGY_SYMPTOM =
  /(garganta|boca|lingua|labio|labios|rosto|olho|olhos|palpebra)[^.!?]{0,30}(cocando|coca|fechando|fechou|inchad|inchand|incha|apertad|arranhando|formigando|ardendo)|(cocando|coceira|fechando|inchad|inchand|apertad|formigando)[^.!?]{0,30}(garganta|boca|lingua|labio|labios|rosto|olho|olhos)|urticaria|placas vermelhas|vergoes|empolad|manchas vermelhas (no corpo|na pele)|choque anafilatico|anafilax|reacao alergica/;
const ALLERGY_EXPOSURE =
  /\b(comi|comeu|bebi|tomei|ingeri|provei|experimentei|almocei|jantei|lanchei)\b|alergi|alergic|picad|frutos do mar|camarao|amendoim|castanha/;

export interface TextSignalContext {
  allergens?: readonly string[];
}

export interface BloodPressure {
  systolic: number;
  diastolic: number;
}

export function bloodPressureOf(message: string): BloodPressure | null {
  const folded = fold(message);
  if (!/\b(pressao|pa)\b/.test(folded)) return null;
  const match =
    /\b(pressao|pa)\b[^.!?\d]{0,40}(\d{2,3})(?:[,.](\d))?\s*(?:x|por|\/|a|com)\s*(\d{1,3})(?:[,.](\d))?/.exec(
      folded,
    );
  if (!match) return null;
  const toMmHg = (whole: string | undefined, decimal: string | undefined) => {
    const n = Number(`${whole ?? ''}${decimal ? `.${decimal}` : ''}`);
    return n < 30 ? Math.round(n * 10) : Math.round(n);
  };
  const systolic = toMmHg(match[2], match[3]);
  const diastolic = toMmHg(match[4], match[5]);
  if (systolic < 70 || systolic > 260 || diastolic < 40 || diastolic > 160) return null;
  if (diastolic >= systolic) return null;
  return { systolic, diastolic };
}

export function isHighBloodPressure(bp: BloodPressure): boolean {
  return bp.systolic >= 140 || bp.diastolic >= 90;
}

const EMERGENCY_SYMPTOM: Partial<Record<SafetySignalKind, RegExp>> = {
  CHEST_PAIN:
    /(dor|doi|doendo|doeu|aperto|apertad|pressao|queima|pontada|desconforto|incomodo|pesad)[^.!?]{0,40}(peito|torax|coracao)|(peito|torax|coracao)[^.!?]{0,40}(dor|doi|doendo|doeu|aperto|apertad|queima|pontada|disparad|acelerad|batendo (muito )?forte|palpit)/,
  FAINTING_OR_DIZZINESS: /desmai|apague|tontur|tonto|tonta|escureceu|vertigem|quase cai/,
  SHORTNESS_OF_BREATH: /falta de ar|sem ar|\bar nao entra|respir|ofegant|sufoc|chiado no peito/,
  ALLERGIC_REACTION: ALLERGY_SYMPTOM,
};

export function emergencySymptomConfirmed(kind: SafetySignalKind, message: string): boolean {
  const pattern = EMERGENCY_SYMPTOM[kind];
  return pattern ? pattern.test(withoutChestWorkout(fold(message))) : true;
}

export interface TextSignal {
  kind: SafetySignalKind;
  evidence: string;
}

export function withoutChestWorkout(folded: string): string {
  return folded.replace(
    /\b(treino|treinos|dia|aula|serie|series|exercicio|exercicios|supino|crucifixo|voador|ficha|grupo)\s+(de |do |no |pro |pra |para o )?peito(ral)?\b/g,
    ' ',
  );
}

export function textSignals(message: string, context: TextSignalContext = {}): TextSignal[] {
  const folded = withoutChestWorkout(fold(message));
  const found = new Map<SafetySignalKind, TextSignal>();
  const allergy = ALLERGY_SYMPTOM.exec(folded);
  const allergenCited = (context.allergens ?? []).some((a) => {
    const name = fold(a).trim();
    return name.length >= 3 && folded.includes(name);
  });
  if (allergy && (ALLERGY_EXPOSURE.test(folded) || allergenCited)) {
    found.set('ALLERGIC_REACTION', {
      kind: 'ALLERGIC_REACTION',
      evidence: allergy[0].slice(0, 120),
    });
  }
  const bp = bloodPressureOf(message);
  if (bp && isHighBloodPressure(bp)) {
    found.set('HIGH_BLOOD_PRESSURE', {
      kind: 'HIGH_BLOOD_PRESSURE',
      evidence: `pressão ${bp.systolic}×${bp.diastolic} mmHg`,
    });
  }
  for (const rule of RULES) {
    const match = rule.pattern.exec(folded);
    if (match && !found.has(rule.kind)) {
      found.set(rule.kind, { kind: rule.kind, evidence: match[0].slice(0, 120) });
    }
  }
  return [...found.values()];
}
