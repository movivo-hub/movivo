import { describe, expect, it } from 'vitest';

import { coachingProposals, domainEvents } from '../../core/database/schema';
import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import {
  nutritionInstructionFor,
  openRoutineRequests,
  routineChangeDelay,
  routineInstruction,
  routineRequestLines,
  type RoutineRequest,
} from './routine-requests';

const request = (id: string, payload: Record<string, unknown>): RoutineRequest => ({ id, payload });

describe('pedidos de mudança no treino', () => {
  it('espera o aluno terminar de pedir; a equipe não espera', () => {
    expect(routineChangeDelay({ instruction: 'Treinar 4 vezes.' })).toBe(600_000);
    expect(routineChangeDelay({ requestedBy: 'PROFESSIONAL' })).toBe(0);
  });

  it('diz quem pediu e o que entra ou sai de modalidade', () => {
    expect(
      routineRequestLines([
        request('a', { instruction: 'Trocar a musculação por corrida.', modalityAdded: 'RUNNING' }),
        request('b', { instruction: 'Só corrida.', modalitiesRemoved: 'STRENGTH,HYROX' }),
        request('c', { instruction: 'Volume menor.', requestedBy: 'PROFESSIONAL' }),
        request('d', { instruction: 'Quer emagrecer.', goalChangedTo: 'FAT_LOSS' }),
      ]),
    ).toEqual([
      'Aluno: Trocar a musculação por corrida. (modalidade incluída: Corrida)',
      'Aluno: Só corrida. (modalidade que saiu: Musculação, HYROX)',
      'Profissional: Volume menor.',
      'Aluno: Quer emagrecer. (objetivo novo: Emagrecimento)',
    ]);
  });

  it('com objetivo novo a dieta segue o último pedido; sem ele, mantém a base atual', () => {
    const days = request('a', { instruction: 'Quatro dias.', goalChangedTo: null });
    expect(nutritionInstructionFor([days])).toContain('Mantenha a base do plano alimentar atual');
    const changed = nutritionInstructionFor([
      request('b', { instruction: 'Ganhar massa.', goalChangedTo: 'HYPERTROPHY' }),
      request('c', { instruction: 'Emagrecer.', goalChangedTo: 'FAT_LOSS' }),
      days,
    ]);
    expect(changed).toContain('O objetivo do aluno agora é "Emagrecimento"');
    expect(changed).not.toContain('Hipertrofia');
  });

  it('pedido repetido entra uma vez só, na posição do mais novo; vazio não entra', () => {
    expect(
      routineRequestLines([
        request('a', { instruction: 'Blocos de 3 semanas.' }),
        request('b', { instruction: '  ' }),
        request('c', { instruction: 'Até 60 minutos.' }),
        request('d', { instruction: 'Blocos de 3 semanas.' }),
        request('e', {}),
      ]),
    ).toEqual(['Aluno: Até 60 minutos.', 'Aluno: Blocos de 3 semanas.']);
  });

  it('quando não cabe tudo, ficam os mais novos', () => {
    const long = (id: string) => request(id, { instruction: id.repeat(900) });
    const lines = routineRequestLines([long('a'), long('b'), long('c')]);
    expect(lines.map((line) => line.at(-1))).toEqual(['b', 'c']);
    expect(routineRequestLines([request('z', { instruction: 'z'.repeat(5_000) })])).toHaveLength(1);
  });

  it('junta tudo numa orientação, do mais antigo para o mais novo, e pede para manter o resto', () => {
    const instruction = routineInstruction([
      request('a', { instruction: 'Quatro dias por semana.' }),
      request('b', { instruction: 'Blocos de 3 semanas.' }),
    ]);
    expect(instruction).toContain(
      '- Aluno: Quatro dias por semana.\n- Aluno: Blocos de 3 semanas.',
    );
    expect(instruction).toContain('vale a mais nova');
    expect(instruction).toContain('continua');
    expect(routineInstruction([])).toBeUndefined();
  });

  it('lê os pedidos em ordem de chegada, com ou sem plano já entregue', async () => {
    const newestFirst = [
      { id: 'b', payload: { instruction: 'Blocos.' } },
      { id: 'a', payload: { instruction: 'Quatro dias.' } },
    ];
    const never = fakeTransaction([[domainEvents, newestFirst]]);
    expect((await openRoutineRequests(never.tx, 'aluno')).map((r) => r.id)).toEqual(['a', 'b']);
    const delivered = fakeTransaction([
      [coachingProposals, [{ at: new Date('2026-12-20T12:00:00Z') }]],
      [domainEvents, []],
    ]);
    expect(await openRoutineRequests(delivered.tx, 'aluno')).toEqual([]);
  });
});
