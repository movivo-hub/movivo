import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ControlCenterApi from '@/lib/control-center-api';

const { getKnowledgeResearch, requestKnowledgeResearch, reviewKnowledgeSuggestion } = vi.hoisted(
  () => ({
    getKnowledgeResearch: vi.fn(),
    requestKnowledgeResearch: vi.fn(),
    reviewKnowledgeSuggestion: vi.fn(),
  }),
);

vi.mock('@/lib/control-center-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ControlCenterApi>()),
  getKnowledgeResearch,
  requestKnowledgeResearch,
  reviewKnowledgeSuggestion,
}));

import { KnowledgeResearchPanel } from './knowledge-research';

const meta = {
  generatedAt: '2026-12-14T12:00:00.000Z',
  timezone: 'America/Sao_Paulo' as const,
  dataQuality: [],
};

const suggestion = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Exercício na dor patelofemoral',
  authors: 'Silva A et al.',
  journal: 'BJSM',
  year: 2024,
  publicationType: 'Systematic Review',
  url: 'https://pubmed.ncbi.nlm.nih.gov/123/',
  summary: 'Revisão sistemática que mostra benefício do exercício.',
  keyPoints: ['Exercício de quadril e joelho ajuda.'],
  status: 'PENDING' as const,
  gap: 'Acha que não pode agachar',
  reviewer: null,
  reviewNote: null,
  reviewedAt: null,
  createdAt: '2026-12-14T12:00:00.000Z',
};

const gap = {
  id: '22222222-2222-4222-8222-222222222222',
  query: 'dor patelofemoral',
  concern: 'Acha que não pode agachar',
  domain: 'TRAINING' as const,
  origin: 'PROTOCOL' as const,
  status: 'OPEN' as const,
  occurrences: 1,
  lastSeenAt: '2026-12-14T12:00:00.000Z',
  researchedAt: null,
};

const response = (overrides: Partial<{ suggestions: unknown[]; gaps: unknown[] }> = {}) => ({
  data: { suggestions: [suggestion], gaps: [gap], ...overrides },
  meta,
});

beforeEach(() => {
  getKnowledgeResearch.mockReset().mockResolvedValue(response());
  requestKnowledgeResearch.mockReset();
  reviewKnowledgeSuggestion.mockReset();
});

describe('KnowledgeResearchPanel', () => {
  it('mostra a sugestão com referência, resumo, pontos e link do PubMed', async () => {
    render(<KnowledgeResearchPanel />);
    expect(await screen.findByText('Exercício na dor patelofemoral')).toBeVisible();
    expect(screen.getByText('Silva A et al. · BJSM · 2024 · Systematic Review')).toBeVisible();
    expect(screen.getByText('Exercício de quadril e joelho ajuda.')).toBeVisible();
    expect(screen.getByRole('link', { name: /Ver no PubMed/ })).toHaveAttribute(
      'href',
      suggestion.url,
    );
    expect(screen.getByText('Na fila da pesquisa')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Adicionar à base' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pesquisar' })).not.toBeInTheDocument();
  });

  it('quem aprova adiciona o artigo à base e vê o resultado', async () => {
    const changed = vi.fn();
    window.addEventListener('movivo:knowledge-changed', changed);
    reviewKnowledgeSuggestion.mockResolvedValue(
      response({
        suggestions: [
          {
            ...suggestion,
            status: 'APPROVED',
            reviewer: 'Rodrigo',
            reviewedAt: '2026-12-14T13:00:00.000Z',
          },
        ],
        gaps: [{ ...gap, status: 'RESEARCHED', occurrences: 2 }],
      }),
    );
    render(<KnowledgeResearchPanel canReview />);
    fireEvent.click(await screen.findByRole('button', { name: 'Adicionar à base' }));
    expect(await screen.findByText('Artigo adicionado à base.')).toBeVisible();
    expect(reviewKnowledgeSuggestion).toHaveBeenCalledWith({
      suggestionId: suggestion.id,
      decision: 'APPROVED',
    });
    expect(screen.getByText('Já avaliadas')).toBeVisible();
    expect(screen.getByText(/Rodrigo · /)).toBeVisible();
    expect(screen.getByText('Pesquisado')).toBeVisible();
    expect(screen.getByText(/2 ocorrências/)).toBeVisible();
    expect(changed).toHaveBeenCalled();
    window.removeEventListener('movivo:knowledge-changed', changed);
  });

  it('recusar mostra o retorno; falha mostra o erro', async () => {
    reviewKnowledgeSuggestion
      .mockResolvedValueOnce(response())
      .mockRejectedValueOnce(new Error('Sem permissão.'))
      .mockRejectedValueOnce('falha');
    render(<KnowledgeResearchPanel canReview />);
    fireEvent.click(await screen.findByRole('button', { name: 'Recusar' }));
    expect(await screen.findByText('Sugestão recusada.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Recusar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sem permissão.');
    fireEvent.click(screen.getByRole('button', { name: 'Recusar' }));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível concluir a ação.'),
    );
  });

  it('a equipe pede a pesquisa de um tema', async () => {
    requestKnowledgeResearch.mockResolvedValue(response({ suggestions: [], gaps: [] }));
    render(<KnowledgeResearchPanel canRequest />);
    const button = await screen.findByRole('button', { name: 'Pesquisar' });
    expect(button).toBeDisabled();
    const form = button.closest('form');
    if (form) fireEvent.submit(form);
    expect(requestKnowledgeResearch).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Tema para pesquisar'), {
      target: { value: 'carboidrato à noite e perda de gordura' },
    });
    fireEvent.change(screen.getByLabelText('Área'), { target: { value: 'NUTRITION' } });
    fireEvent.click(screen.getByRole('button', { name: 'Pesquisar' }));
    expect(
      await screen.findByText('Tema registrado. As sugestões aparecem aqui em alguns minutos.'),
    ).toBeVisible();
    expect(requestKnowledgeResearch).toHaveBeenCalledWith({
      topic: 'carboidrato à noite e perda de gordura',
      domain: 'NUTRITION',
    });
    expect(screen.getByText('Nenhuma sugestão aguardando decisão.')).toBeVisible();
    expect(screen.getByText('Nenhum tema registrado ainda.')).toBeVisible();
  });

  it('sugestão sem ano e sem tema; avaliada sem data mostra só quem decidiu', async () => {
    getKnowledgeResearch.mockResolvedValue(
      response({
        suggestions: [
          { ...suggestion, year: null, gap: null },
          {
            ...suggestion,
            id: '33333333-3333-4333-8333-333333333333',
            title: 'Outro artigo',
            status: 'REJECTED',
            reviewer: 'Ana',
            reviewedAt: null,
          },
        ],
      }),
    );
    render(<KnowledgeResearchPanel />);
    expect(await screen.findByText('Silva A et al. · BJSM · Systematic Review')).toBeVisible();
    expect(screen.getAllByText(/^Tema:/)).toHaveLength(1);
    expect(screen.getByText('Ana')).toBeVisible();
    expect(screen.getByText('Recusado')).toBeVisible();
  });

  it('erro ao carregar permite tentar de novo', async () => {
    getKnowledgeResearch.mockRejectedValueOnce(new Error('fora do ar'));
    render(<KnowledgeResearchPanel />);
    fireEvent.click(await screen.findByRole('button', { name: /Tentar novamente/ }));
    expect(await screen.findByText('Exercício na dor patelofemoral')).toBeVisible();
  });
});
