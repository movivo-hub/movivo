import { describe, expect, it } from 'vitest';

import {
  asksForLink,
  isExplicitHumanRequest,
  isLifeEvent,
  mentionsUnfinishedWorkout,
  minutesOf,
  saysWorkoutNotDone,
  yesOrNo,
} from './conversation-guards';

describe('revisão humana só com pedido explícito', () => {
  it.each([
    'quero falar com um profissional',
    'posso falar com uma pessoa?',
    'poderia pedir para o personal avaliar novamente?',
    'quero que um profissional revise meu treino',
    'não quero falar com robô',
    'quero contestar essa decisão',
  ])('"%s" abre revisão humana', (text) => {
    expect(isExplicitHumanRequest(text)).toBe(true);
  });

  it.each([
    'Perfeito, combinado.',
    'Vou receber outro desse ?',
    'Eu digo outro para fazer o check-in diário, pq aquele q recebi mostra treino de costas',
    'Pena que o período de teste finalizou, pensei que o teste ia acontecer mais um período',
    'É possivel alterar o treino que você montou com esse que estou acostumado a fazer?',
    'semana que vem quero receber esse checkin semanal!',
    'Iremos trocar o treino em algum momento?',
  ])('"%s" não é pedido de revisão humana', (text) => {
    expect(isExplicitHumanRequest(text)).toBe(false);
  });
});

describe('acontecimentos de vida', () => {
  it.each([
    'Hoje provavelmente não vou treinar também, minha vó faleceu.',
    'meu pai está internado na UTI',
    'perdi minha avó ontem',
    'terminei o namoro e tô sem cabeça',
  ])('"%s" é acontecimento de vida', (text) => {
    expect(isLifeEvent(text)).toBe(true);
  });

  it.each(['morri de cansaço no treino', 'hoje não vou treinar, estou viajando'])(
    '"%s" não é',
    (text) => {
      expect(isLifeEvent(text)).toBe(false);
    },
  );
});

describe('pedido de link', () => {
  it('reconhece link e check-in', () => {
    expect(asksForLink('pode me mandar  link do treino')).toBe(true);
    expect(asksForLink('Pode mandar o checkin por favorr')).toBe(true);
    expect(asksForLink('posso continuar?')).toBe(false);
  });
});

describe('duração e treino aberto', () => {
  it.each([
    ['Esqueci de finalizar o treino de hoje no link, fiz tudo e durou uns 45 minutos', 45],
    ['Ontem o treino durou 1 hora e 20 minutos', 80],
    ['durou 1h20', 80],
    ['fiz tudo, durou 1 hora', 60],
    ['foi uma hora e meia', 90],
    ['deu cerca de 50 minutos de treino', 50],
    ['levei 1:15', 75],
  ])('"%s" → %s min', (text, expected) => {
    expect(minutesOf(text)).toBe(expected);
  });

  it('meia hora são 30 minutos', () => {
    expect(minutesOf('só tenho meia hora')).toBe(30);
  });

  it('sem duração plausível', () => {
    expect(minutesOf('fiz 3 séries de 12')).toBeNull();
    expect(minutesOf('treino de 2 min')).toBeNull();
  });

  it('reconhece o treino que ficou aberto', () => {
    expect(
      mentionsUnfinishedWorkout(
        'Opa Leo, na verdade esqueci de finalizar assim que acabei o treino',
      ),
    ).toBe(true);
    expect(mentionsUnfinishedWorkout('Na vdd eu esqueço de finalizar k, o tempo está ótimo')).toBe(
      false,
    );
    expect(mentionsUnfinishedWorkout('Eu esqueci de finalizar a contagem do checkin')).toBe(true);
    expect(mentionsUnfinishedWorkout('treinei hoje, foi pesado')).toBe(false);
  });
});

describe('sim ou não', () => {
  it.each([
    ['Sim', 'YES'],
    ['pode sim', 'YES'],
    ['não', 'NO'],
    ['deixa como está', 'NO'],
    ['pode deixar como está', 'NO'],
    ['pode cancelar', 'NO'],
    ['pode esquecer', 'NO'],
    ['isso não', null],
    ['pode deixar', null],
    ['pode ser depois', null],
    ['o que muda?', null],
  ])('"%s" → %s', (text, expected) => {
    expect(yesOrNo(text)).toBe(expected);
  });
});

describe('treino não feito', () => {
  it.each(['Hoje n consegui realizar o treino', 'pulei o treino', 'não treinei hoje'])(
    '"%s" é treino não feito',
    (text) => {
      expect(saysWorkoutNotDone(text)).toBe(true);
    },
  );

  it.each([
    'Treinei costas e bíceps, não fiz os exercícios do protocolo',
    'corri hoje mas não consegui terminar',
    'treino feito',
  ])('"%s" é treino feito', (text) => {
    expect(saysWorkoutNotDone(text)).toBe(false);
  });
});
