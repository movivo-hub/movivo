import { describe, expect, it } from 'vitest';

import { clockSeconds, maskClock, workoutSeconds } from './clock-input';

describe('relógio digitado no teclado numérico', () => {
  it('os dois pontos entram sozinhos, de dois em dois a partir do fim', () => {
    expect(maskClock('45', 6)).toBe('45');
    expect(maskClock('530', 6)).toBe('5:30');
    expect(maskClock('4512', 6)).toBe('45:12');
    expect(maskClock('10530', 6)).toBe('1:05:30');
    expect(maskClock('00:28:10', 6)).toBe('00:28:10');
    expect(maskClock('1h05min30', 6)).toBe('1:05:30');
    expect(maskClock('1234567', 6)).toBe('12:34:56');
    expect(maskClock('0745', 4)).toBe('07:45');
    expect(maskClock('12345', 4)).toBe('12:34');
    expect(maskClock('', 6)).toBe('');
  });

  it('número sozinho são minutos', () => {
    expect(clockSeconds('45')).toBe(2_700);
    expect(clockSeconds('90')).toBe(5_400);
    expect(clockSeconds('5')).toBe(300);
    expect(clockSeconds('5:30')).toBe(330);
    expect(clockSeconds('1:05:30')).toBe(3_930);
  });

  it('o que não é hora não vira número', () => {
    expect(clockSeconds('')).toBeNull();
    expect(clockSeconds('5:75')).toBeNull();
    expect(clockSeconds('1:2:3:4')).toBeNull();
    expect(clockSeconds('abc')).toBeNull();
  });

  it('duração curta demais para um treino é lida como horas e minutos', () => {
    expect(workoutSeconds('1:05')).toBe(3_900);
    expect(workoutSeconds('00:45')).toBe(2_700);
    expect(workoutSeconds('28:10')).toBe(1_690);
    expect(workoutSeconds('0:04:00')).toBe(240);
    expect(workoutSeconds('45')).toBe(2_700);
    expect(workoutSeconds('5:75')).toBeNull();
  });
});
