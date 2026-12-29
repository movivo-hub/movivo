import { describe, expect, it } from 'vitest';

import { cycleEndNote } from './cycle-end-note';

const ENDED = '2027-01-10';
const note = (status: string, planStartsOn: string | null = '2026-12-12') =>
  cycleEndNote({ status, cycleEndedOn: ENDED }, planStartsOn);

describe('cycleEndNote', () => {
  it('diz ao chat em que ponto está a virada do ciclo', () => {
    expect(note('SENT')).toContain('falta o aluno responder pelo link');
    for (const status of ['SUBMITTED', 'ANALYZED', 'PLANNED']) {
      expect(note(status)).toContain('está sendo montado');
    }
    expect(note('FAILED')).toContain('com a equipe da MOVIVO');
  });

  it('some quando não há reavaliação ou quando o plano novo já vale', () => {
    expect(cycleEndNote(undefined, '2026-12-12')).toBeNull();
    expect(note('PLANNED', '2027-01-11')).toBeNull();
    expect(note('SENT', '2027-01-11')).toBeNull();
    expect(note('DESCONHECIDO')).toBeNull();
  });

  it('quem só tem alimentação vê o andamento até o próximo ciclo sair', () => {
    expect(note('SENT', null)).toContain('falta o aluno responder');
    expect(note('PLANNED', null)).toBeNull();
  });
});
