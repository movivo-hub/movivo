import { describe, expect, it } from 'vitest';

import {
  ageOn,
  daysBetween,
  DEFAULT_TIMEZONE,
  localDate,
  shiftDate,
  studentNow,
  weekdayOf,
} from './student-clock';

const TEN_PM_IN_BRASILIA = new Date('2026-12-18T01:00:00Z');

describe('relógio do aluno', () => {
  it('às 22h de Brasília continua no mesmo dia, com dia da semana e hora local', () => {
    expect(studentNow(TEN_PM_IN_BRASILIA, 'America/Sao_Paulo')).toEqual({
      data: '2026-12-17',
      diaDaSemana: 'quinta-feira',
      hora: '22:00',
      fuso: 'America/Sao_Paulo',
    });
  });

  it('usa o fuso de cada aluno', () => {
    expect(studentNow(TEN_PM_IN_BRASILIA, 'Asia/Tokyo')).toEqual({
      data: '2026-12-18',
      diaDaSemana: 'sexta-feira',
      hora: '10:00',
      fuso: 'Asia/Tokyo',
    });
  });

  it('sem fuso ou com fuso inválido usa o de Brasília', () => {
    expect(studentNow(TEN_PM_IN_BRASILIA, null).fuso).toBe(DEFAULT_TIMEZONE);
    expect(studentNow(TEN_PM_IN_BRASILIA, 'Fuso/Inexistente')).toEqual(
      studentNow(TEN_PM_IN_BRASILIA, DEFAULT_TIMEZONE),
    );
  });

  it('meia-noite local fica com hora 00', () => {
    expect(studentNow(new Date('2026-12-18T03:00:00Z'), 'America/Sao_Paulo').hora).toBe('00:00');
  });

  it('dá a data local e o dia da semana de uma data', () => {
    expect(localDate(TEN_PM_IN_BRASILIA, undefined)).toBe('2026-12-17');
    expect(weekdayOf('2026-12-20')).toBe('domingo');
    expect(weekdayOf('2026-12-19')).toBe('sábado');
    expect(weekdayOf('sem data')).toBe('');
  });

  it('anda dias no calendário sem depender do fuso do servidor', () => {
    expect(shiftDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDate('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysBetween('2026-12-23', '2027-01-02')).toBe(10);
    expect(daysBetween('2026-12-23', '2026-12-20')).toBe(-3);
  });

  it('conta a idade pela data local, completando anos no dia do aniversário', () => {
    expect(ageOn('1991-03-14', '2026-03-13')).toBe(34);
    expect(ageOn('1991-03-14', '2026-03-14')).toBe(35);
    expect(ageOn('1991-12-31', '2026-12-17')).toBe(34);
  });
});
