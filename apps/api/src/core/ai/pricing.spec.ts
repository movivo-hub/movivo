import { describe, expect, it } from 'vitest';

import { costBrl, deepSeekOffPeak } from './pricing';

const MILLION = 1_000_000;
const ONE_EACH = { tokensInput: MILLION, tokensCached: MILLION, tokensOutput: MILLION };
const WEDNESDAY_PEAK = new Date('2026-12-16T08:00:00Z');
const WEDNESDAY_OFF_PEAK = new Date('2026-12-16T12:00:00Z');
const SATURDAY_MORNING = new Date('2026-12-19T08:00:00Z');

describe('deepSeekOffPeak', () => {
  it('pico só de segunda a sexta, de 01h a 04h e de 06h a 10h em UTC', () => {
    expect(deepSeekOffPeak(new Date('2026-12-16T01:00:00Z'))).toBe(false);
    expect(deepSeekOffPeak(new Date('2026-12-16T03:59:00Z'))).toBe(false);
    expect(deepSeekOffPeak(new Date('2026-12-16T04:00:00Z'))).toBe(true);
    expect(deepSeekOffPeak(new Date('2026-12-16T05:30:00Z'))).toBe(true);
    expect(deepSeekOffPeak(WEDNESDAY_PEAK)).toBe(false);
    expect(deepSeekOffPeak(new Date('2026-12-16T10:00:00Z'))).toBe(true);
    expect(deepSeekOffPeak(SATURDAY_MORNING)).toBe(true);
    expect(deepSeekOffPeak(new Date('2026-12-20T02:00:00Z'))).toBe(true);
  });
});

describe('costBrl', () => {
  it('DeepSeek Pro no pico segue a tabela oficial e fora do pico custa a metade', () => {
    expect(costBrl('deepseek-v4-pro', ONE_EACH, 1, WEDNESDAY_PEAK)).toBeCloseTo(5.324, 6);
    expect(costBrl('deepseek-v4-pro', ONE_EACH, 1, WEDNESDAY_OFF_PEAK)).toBeCloseTo(2.662, 6);
    expect(costBrl('deepseek-v4-pro', ONE_EACH, 1, SATURDAY_MORNING)).toBeCloseTo(2.662, 6);
  });

  it('o nome antigo do Flash é cobrado como o Flash atual', () => {
    expect(costBrl('deepseek-flash', ONE_EACH, 1, WEDNESDAY_PEAK)).toBeCloseTo(1.506, 6);
    expect(costBrl('deepseek-v4-flash', ONE_EACH, 1, WEDNESDAY_PEAK)).toBeCloseTo(1.506, 6);
  });

  it('OpenAI segue a tabela padrão, sem desconto por horário', () => {
    expect(costBrl('gpt-4.1-mini', ONE_EACH, 1, WEDNESDAY_OFF_PEAK)).toBeCloseTo(2.1, 6);
    expect(costBrl('gpt-6.1-sol', ONE_EACH, 1, WEDNESDAY_OFF_PEAK)).toBeCloseTo(12.1, 6);
    expect(costBrl('gpt-4.1', ONE_EACH, 1, WEDNESDAY_OFF_PEAK)).toBeCloseTo(10.5, 6);
  });

  it('Anthropic cobra a escrita do cache acima da entrada comum', () => {
    const usage = {
      tokensInput: MILLION,
      tokensCacheWrite: 400_000,
      tokensCached: MILLION,
      tokensOutput: MILLION,
    };
    expect(costBrl('claude-sonnet-5-5', usage, 1, WEDNESDAY_PEAK)).toBeCloseTo(12.3, 6);
    expect(costBrl('claude-sonnet-4-5', usage, 1, WEDNESDAY_PEAK)).toBeCloseTo(18.6, 6);
  });

  it('modelo sem preço usa o do gpt-4.1 e o câmbio multiplica o total', () => {
    expect(costBrl('modelo-sem-preco', ONE_EACH, 5.5, WEDNESDAY_PEAK)).toBeCloseTo(57.75, 6);
  });
});
