import { splitWhatsappBubbles } from '@movivo/shared';
import { describe, expect, it } from 'vitest';

import { languageViolations } from '../planning/tasks/common';
import { dailyLinkMessage, greetingFor, listTitles } from './messages';

describe('mensagem do link diário', () => {
  it('escolhe a saudação pelo horário local', () => {
    expect(greetingFor('04:00')).toBe('Bom dia');
    expect(greetingFor('12:30')).toBe('Boa tarde');
    expect(greetingFor('19:00')).toBe('Boa noite');
  });

  it('lista os títulos em português', () => {
    expect(listTitles(['Força A'])).toBe('Força A');
    expect(listTitles(['Força A', 'Corrida leve'])).toBe('Força A e Corrida leve');
    expect(listTitles(['A', 'B', 'C'])).toBe('A, B e C');
  });

  const day = {
    firstName: 'Ana',
    greeting: 'Bom dia',
    link: 'https://movivo.test/hoje/abc',
    nutrition: true,
  };

  it('chega às 4h como uma mensagem só e respeita os guardrails de linguagem', () => {
    const text = dailyLinkMessage({ ...day, titles: ['Força A'] });
    expect(splitWhatsappBubbles(text)).toEqual([text]);
    expect(text).toContain('Bom dia, *Ana*! Hoje no seu plano: *Força A*.');
    expect(text).toContain('https://movivo.test/hoje/abc');
    expect(languageViolations(text, 'text')).toEqual([]);
    expect(text).not.toMatch(/falhou|preguiça|perdeu/i);
  });

  it('em dia sem treino, convida para o check-in, a alimentação e a evolução, sem falar em iniciar treino', () => {
    const text = dailyLinkMessage({ ...day, titles: [] });
    expect(text).toBe(
      'Bom dia, *Ana*! Hoje não tem treino no seu plano.\n\nAbra aqui para contar como você está, registrar suas refeições e ver sua evolução: https://movivo.test/hoje/abc',
    );
    expect(languageViolations(text, 'text')).toEqual([]);
  });

  it('quem deixou a alimentação de fora não é convidado a registrar refeição', () => {
    expect(dailyLinkMessage({ ...day, titles: [], nutrition: false })).not.toMatch(/refeiç/);
  });
});
