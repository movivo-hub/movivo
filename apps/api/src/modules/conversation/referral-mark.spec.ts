import { describe, expect, it } from 'vitest';

import { REFERRAL_MARK_EXAMPLE, splitReferral } from './referral-mark';

describe('splitReferral', () => {
  it('marca no fim: encaminha e some do texto', () => {
    expect(
      splitReferral('Isso é com o seu médico.\n<encaminhar motivo="dose de remédio"/>'),
    ).toEqual({ text: 'Isso é com o seu médico.', referred: true });
  });

  it('sem marca: não encaminha e o texto fica igual', () => {
    expect(splitReferral('  Pode trocar o arroz por macarrão.  ')).toEqual({
      text: 'Pode trocar o arroz por macarrão.',
      referred: false,
    });
  });

  it('marca no meio do texto também conta e sai sem deixar buraco', () => {
    expect(splitReferral('Primeiro ponto. <encaminhar/>\n\n\n\nSegundo ponto.')).toEqual({
      text: 'Primeiro ponto.\n\nSegundo ponto.',
      referred: true,
    });
  });

  it('texto vazio ou só com a marca vira texto vazio', () => {
    expect(splitReferral('')).toEqual({ text: '', referred: false });
    expect(splitReferral(REFERRAL_MARK_EXAMPLE)).toEqual({ text: '', referred: true });
  });

  it('marca com letras maiúsculas e mais de uma ocorrência', () => {
    expect(splitReferral('<ENCAMINHAR/> texto <encaminhar motivo="x"/>')).toEqual({
      text: 'texto',
      referred: true,
    });
  });

  it('separador de bolhas continua no texto', () => {
    expect(splitReferral('Parte 1\n---\nParte 2\n<encaminhar/>').text).toBe(
      'Parte 1\n---\nParte 2',
    );
  });
});
