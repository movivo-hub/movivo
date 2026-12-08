import { render, screen, within } from '@testing-library/react';
import { afterAll, describe, expect, it, vi } from 'vitest';

vi.mock('./fonts', () => ({ landingFontVariables: '' }));

import { buildFaq } from '@/lib/landing/faq';
import { anamnesisHref } from '@/lib/landing/pricing';

import { Landing } from './landing';
import { loadGsap } from './motion/gsap';

afterAll(() => loadGsap());

describe('Landing', () => {
  it('tem um único H1 e as seções na ordem narrativa', () => {
    const { container } = render(<Landing />);
    const h1 = screen.getAllByRole('heading', { level: 1 });
    expect(h1).toHaveLength(1);
    expect(h1[0]).toHaveTextContent(
      /Largou o treino e a dieta de novo\? O problema não era você\./,
    );

    const ids = [...container.querySelectorAll('main > section')].map((section) => section.id);
    expect(ids).toEqual([
      'topo',
      'o-problema',
      'como-funciona',
      'acompanhamento',
      'quem-esta-por-tras',
      'modalidades',
      'nutricao',
      'planos',
      'perguntas-frequentes',
      'comecar',
    ]);
    for (const [id, view] of [
      ['a-solucao', 'solution'],
      ['whatsapp', 'whatsapp'],
      ['para-quem', 'audience'],
    ]) {
      expect(container.querySelector(`#${id}`)).toHaveAttribute('data-section-view', view);
    }
  });

  it('o iPhone do Hero mostra uma conversa com os textos reais do produto, como texto', () => {
    render(<Landing />);
    const hero = screen.getByRole('region', { name: /Largou o treino e a dieta de novo/ });
    const thread = within(hero).getByRole('list', { name: /Conversa ilustrativa com a MOVIVO/ });
    const text = thread.textContent ?? '';
    expect(text).toMatch(/seu protocolo de treino e dieta estão prontos\./);
    expect(text).toMatch(/protocolo-de-treino-ana-souza\.pdf/);
    expect(text).toMatch(
      /Você quer fazer essa troca só no treino de hoje, ou quer que eu atualize/,
    );
    expect(text).toMatch(/Protocolo de treino atualizado: substitui a versão anterior\./);
    expect(text).toMatch(/Registrei seu almoço:/);
    expect(text).toMatch(/Essa refeição teve:\s*Calorias: 454 kcal/);
    expect(within(hero).getByRole('img', { name: /Foto do almoço/ })).toBeInTheDocument();
    expect(hero).toHaveTextContent('Conversa ilustrativa');
  });

  it('respaldo CREF visível e nenhuma credencial inventada', () => {
    const { container } = render(<Landing />);
    const text = container.textContent ?? '';
    expect(text).toMatch(/Regulamentado CREF sob o nº 206778-G\/SP/);
    expect(text).toMatch(/profissionais registrados/i);
    expect(text).not.toMatch(/\bm[ée]dico\b|nutricionista/i);
  });

  it('respeita os guardrails de linguagem e não inventa prova social', () => {
    const { container } = render(<Landing />);
    const text = container.textContent ?? '';
    expect(text).not.toMatch(/diagn[óo]stico|tratamento|\bcura\b|resultado garantido/i);
    expect(text).not.toMatch(/mais vendido|mais popular|depoimento|avalia[çc][õo]es/i);
    expect(text).not.toMatch(/first 100|founding/i);
  });

  it('a oferta responde o essencial: WhatsApp sem app, modalidades, nutrição e preço', () => {
    const { container } = render(<Landing />);
    const text = container.textContent ?? '';
    expect(text).toMatch(/Sem baixar outro aplicativo/);
    expect(text).toMatch(/Nutrição integrada/);
    expect(text).toMatch(/a partir de R\$\s84,95\/mês/);
    expect(text).toMatch(/Um plano\. Tudo incluso\./);
  });

  it('CTA principal leva direto à anamnese com o plano mensal e os planos também', () => {
    render(<Landing />);
    const hero = screen.getByRole('region', { name: /Largou o treino e a dieta de novo/ });
    expect(hero.querySelector('[data-analytics-event="hero_start_trial"]')).toHaveAttribute(
      'href',
      anamnesisHref('MONTHLY'),
    );
    const planLinks = [...document.querySelectorAll('a[href^="/anamnese?plano="]')].map((link) =>
      link.getAttribute('href'),
    );
    expect(new Set(planLinks)).toEqual(
      new Set(['/anamnese?plano=MONTHLY', '/anamnese?plano=SEMIANNUAL']),
    );
    const whatsappCta = document.querySelector('[data-analytics-event="whatsapp_start_trial"]');
    expect(whatsappCta).toHaveAttribute('href', '/anamnese?plano=MONTHLY');
  });

  it('conteúdo essencial fora de canvas e imagens decorativas sem texto alternativo', () => {
    const { container } = render(<Landing />);
    expect(container.querySelectorAll('canvas')).toHaveLength(0);
    for (const modality of ['Musculação', 'Corrida', 'HYROX', 'Treino híbrido']) {
      expect(screen.getByRole('heading', { level: 3, name: modality })).toBeInTheDocument();
    }
    for (const image of container.querySelectorAll('img')) {
      expect(image.hasAttribute('alt')).toBe(true);
    }
  });

  it('FAQ: respostas no HTML, JSON-LD parseável e todo heading com nome', () => {
    const { container } = render(<Landing />);
    const faq = container.querySelector('#perguntas-frequentes');
    expect(faq?.querySelectorAll('details')).toHaveLength(buildFaq().length);
    expect(faq?.textContent).toMatch(
      /acompanhamento de treino e alimentação que acontece no WhatsApp/,
    );

    const script = container.querySelector('script[type="application/ld+json"]');
    const data = JSON.parse(script?.textContent ?? '{}') as { '@graph': { '@type': string }[] };
    expect(data['@graph'].map((node) => node['@type'])).toContain('FAQPage');

    for (const heading of container.querySelectorAll('h1, h2, h3')) {
      expect(heading.textContent?.trim()).not.toBe('');
    }
  });
});
