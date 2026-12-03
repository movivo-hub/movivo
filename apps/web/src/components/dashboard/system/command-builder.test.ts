import { describe, expect, it } from 'vitest';

import { buildCommand } from './command-builder';

const UUID = '11111111-1111-4111-8111-111111111111';

describe('buildCommand', () => {
  it('troca os argumentos e remove os opcionais vazios', () => {
    const { command, errors } = buildCommand(
      'node repair.js [--user <aluno>] [--dry-run]',
      [
        {
          token: '[--user <aluno>]',
          label: 'Aluno',
          kind: 'STUDENT',
          required: false,
          template: '--user {}',
        },
        {
          token: '[--dry-run]',
          label: 'Simular',
          kind: 'FLAG',
          required: false,
          template: '--dry-run',
        },
      ],
      { '[--user <aluno>]': UUID, '[--dry-run]': '' },
    );
    expect(errors).toEqual({});
    expect(command).toBe(`node repair.js --user ${UUID}`);
  });

  it('recusa valor com caractere de shell (não dá para injetar comando)', () => {
    const { errors } = buildCommand(
      'eval --task <t>',
      [{ token: '<t>', label: 'Tarefa', kind: 'TEXT', required: true }],
      { '<t>': 'x; rm -rf /' },
    );
    expect(errors['<t>']).toBeTruthy();
  });

  it('obrigatório vazio e opção fora da lista dão erro', () => {
    const { errors } = buildCommand(
      'infra.sh <c> <p>',
      [
        { token: '<c>', label: 'Comando', kind: 'CHOICE', required: true, options: ['psql'] },
        { token: '<p>', label: 'Telefone', kind: 'PHONE', required: true },
      ],
      { '<c>': 'bash' },
    );
    expect(Object.keys(errors).sort()).toEqual(['<c>', '<p>']);
  });
});
