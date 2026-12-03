import { describe, expect, it } from 'vitest';

import { maskCpf } from './cpf-mask';

describe('maskCpf', () => {
  it.each([
    ['', ''],
    ['123', '123'],
    ['1234', '123.4'],
    ['1234567', '123.456.7'],
    ['1234567890', '123.456.789-0'],
    ['12345678901', '123.456.789-01'],
    ['123456789012345', '123.456.789-01'],
    ['123.456.789-01', '123.456.789-01'],
    ['abc12x3', '123'],
  ])('%s → %s', (input, expected) => {
    expect(maskCpf(input)).toBe(expected);
  });
});
