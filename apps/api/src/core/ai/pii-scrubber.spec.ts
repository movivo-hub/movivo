import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { scrubContacts, scrubFreeText, scrubStructured, withoutAccessLinks } from './pii-scrubber';

const IDENTITY = {
  fullName: 'Ana Paula Leite',
  email: 'ana.paula.leite@example.com',
  phoneNumber: '+5511900000098',
};
const UUID_SAMPLE = 10_000;
const KNEE = 'Lesão no menisco do joelho direito em 2023, já liberado pelo ortopedista';

describe('scrubContacts', () => {
  it.each([
    '+55 11 99999-8888',
    '+5511999998888',
    '(11) 99999-8888',
    '11 99999 8888',
    '11999998888',
    '(21) 3344-5566',
    '(021) 98877-6655',
  ])('remove o telefone %s', (phone) => {
    expect(scrubContacts(`me liga no ${phone} depois`)).toBe('me liga no [telefone] depois');
  });

  it.each(['123.456.789-00', '12345678900'])('remove o CPF %s', (cpf) => {
    expect(scrubContacts(`meu CPF é ${cpf}.`)).toBe('meu CPF é [cpf].');
  });

  it('remove e-mail', () => {
    expect(scrubContacts('escreve para maria@teste.com.br amanhã')).toBe(
      'escreve para [email] amanhã',
    );
  });

  it('não mexe em números do treino, da dieta e de datas', () => {
    const text =
      'Tiros a 4:45/km, 6x800 m, 62,4 kg, 1.897,5 kg de tonelagem, R$ 1.200,00, meia de 21097 m em 2026-12-17T01:30:00.000Z e 17/12/2026 às 22:30.';
    expect(scrubContacts(text)).toBe(text);
  });

  it(`deixa ${UUID_SAMPLE} UUIDs aleatórios intactos`, () => {
    const uuids = Array.from({ length: UUID_SAMPLE }, () => randomUUID());
    uuids.push('12345678-1234-4123-8123-123456789012', '55119999-8888-4123-8123-551199998888');
    const text = JSON.stringify(uuids);
    expect(scrubContacts(text)).toBe(text);
    expect(scrubFreeText(text, IDENTITY)).toBe(text);
  });
});

describe('scrubFreeText', () => {
  it('troca o nome completo pelo primeiro nome', () => {
    expect(scrubFreeText('Aqui é a Ana Paula Leite, tudo bem?', IDENTITY)).toBe(
      'Aqui é a Ana, tudo bem?',
    );
  });

  it('troca sequência de nomes pelo primeiro nome e mantém o sobrenome solto e a palavra comum', () => {
    const out = scrubFreeText(
      'A Paula Leite tomou leite desnatado, Leite sem lactose e vitamina de Banana com Leite. Obrigada, Leite!',
      IDENTITY,
    );
    expect(out).toBe(
      'A Ana tomou leite desnatado, Leite sem lactose e vitamina de Banana com Leite. Obrigada, Leite!',
    );
  });

  it('remove o e-mail e o telefone do aluno em qualquer formato cadastrado', () => {
    expect(scrubFreeText('contato ana.paula.leite@example.com ou +5511900000098', IDENTITY)).toBe(
      'contato [email] ou [telefone]',
    );
  });

  it('mantém lesão, descrição clínica, datas e horários', () => {
    const text = `${KNEE}. Volta em 17/12/2026 às 22:30, depois do treino de 2026-12-19.`;
    expect(scrubFreeText(text, IDENTITY)).toBe(text);
  });

  it('não troca partícula do nome como palavra solta', () => {
    const identity = { fullName: 'Rodrigo Cavalcante de Barros' };
    const text = 'O sono recupera do treino, e isso muda a vontade de treinar.';
    expect(scrubFreeText(text, identity)).toBe(text);
    expect(scrubFreeText('Fala o Rodrigo Cavalcante de Barros.', identity)).toBe('Fala o Rodrigo.');
  });

  it('sem identidade, só remove contatos', () => {
    expect(scrubFreeText('Tenho lesão no ombro direito, me liga no (11) 99999-8888', {})).toBe(
      'Tenho lesão no ombro direito, me liga no [telefone]',
    );
  });

  it('pergunta do RAG com lesão chega inteira', () => {
    const question = `${KNEE}: posso voltar a fazer agachamento profundo?`;
    expect(scrubFreeText(question, {})).toBe(question);
  });
});

describe('scrubStructured', () => {
  it('remove só os campos com identidade', () => {
    const data = {
      id: '6f1f2c1e-8a51-4a0b-9c1e-2d1f0b7a4c11',
      kind: 'INJURY',
      on: '2026-12-17',
      at: '2026-12-17T01:30:00.000Z',
      load: 400,
      ratio: '62,4',
      done: true,
      missing: null,
      turns: [
        {
          from: 'student',
          text: 'Sou a Ana Paula Leite, meu e-mail é ana.paula.leite@example.com',
        },
        { from: 'coach', text: KNEE },
      ],
    };
    expect(scrubStructured(data, IDENTITY)).toEqual({
      ...data,
      turns: [
        { from: 'student', text: 'Sou a Ana, meu e-mail é [email]' },
        { from: 'coach', text: KNEE },
      ],
    });
  });

  it('deixa objetos que não são simples, como datas, para o JSON serializar', () => {
    const decidedAt = new Date('2026-12-15T09:22:00.000Z');
    expect(scrubStructured({ decidedAt }, IDENTITY)).toEqual({ decidedAt });
  });

  it('não confunde enum, UUID ou data com texto livre', () => {
    const identity = { fullName: 'Maria Souza', phoneNumber: '2026-12-17' };
    expect(scrubStructured(['2026-12-17', 'SOUZA_PLAN', 'Maria Souza'], identity)).toEqual([
      '2026-12-17',
      'SOUZA_PLAN',
      'Maria',
    ]);
  });
});

describe('link de acesso', () => {
  it('sai do texto; endereço comum fica', () => {
    const code = 'Ab3'.repeat(8);
    expect(withoutAccessLinks(`Treino: https://movivo.com.br/t/${code} até já`)).toBe(
      'Treino: [link] até já',
    );
    const study = 'https://pubmed.ncbi.nlm.nih.gov/12345678';
    expect(withoutAccessLinks(study)).toBe(study);
  });
});
