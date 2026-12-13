import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { AgentTaskError } from '../../core/agents/agent-runner';
import { KnowledgeResearchService, suggestionMarkdown } from './knowledge-research.service';

type Op = { op: string; args: unknown[] };

function fakeDb(results: unknown[][]) {
  const ops: Op[] = [];
  const chain = (): Record<string, unknown> => {
    const query: Record<string, unknown> = {};
    for (const method of [
      'from',
      'where',
      'orderBy',
      'limit',
      'leftJoin',
      'set',
      'values',
      'onConflictDoNothing',
      'onConflictDoUpdate',
      'returning',
    ]) {
      query[method] = (...args: unknown[]) => {
        ops.push({ op: method, args });
        return query;
      };
    }
    query.then = (resolve: (value: unknown) => unknown, reject: (e: unknown) => unknown) =>
      Promise.resolve(results.shift() ?? []).then(resolve, reject);
    return query;
  };
  const tx = {
    select: (...args: unknown[]) => {
      ops.push({ op: 'select', args });
      return chain();
    },
    update: () => {
      ops.push({ op: 'update', args: [] });
      return chain();
    },
    insert: () => {
      ops.push({ op: 'insert', args: [] });
      return chain();
    },
  };
  const db = {
    runAsSystem: <T>(work: (t: typeof tx) => Promise<T>) => work(tx),
    runAsUser: <T>(_u: string, _r: string, work: (t: typeof tx) => Promise<T>) => work(tx),
  };
  return { db, ops };
}

const actor = { userId: 'staff-1', role: 'ADMIN' } as never;
const NOW = new Date('2026-12-14T12:00:00Z');

const suggestionRow = {
  id: '11111111-1111-4111-8111-111111111111',
  gapId: null,
  source: 'PUBMED',
  externalId: '123',
  title: 'Exercício na dor patelofemoral',
  authors: 'Silva A et al.',
  journal: 'BJSM',
  year: 2024,
  publicationType: 'Systematic Review',
  url: 'https://pubmed.ncbi.nlm.nih.gov/123/',
  summary: 'Resumo.',
  keyPoints: ['Ponto um'],
  status: 'PENDING',
  documentId: null,
  reviewedBy: null,
  reviewedAt: null,
  reviewNote: null,
  createdAt: NOW,
};

const gapRow = {
  id: '22222222-2222-4222-8222-222222222222',
  query: 'dor patelofemoral',
  concern: 'Acha que não pode agachar',
  domain: 'TRAINING',
  origin: 'PROTOCOL',
  status: 'OPEN',
  occurrences: 2,
  lastSeenAt: NOW,
  researchedAt: null,
  createdAt: NOW,
};

function build(results: unknown[][], options: { outputs?: unknown[]; failures?: Error[] } = {}) {
  const { db, ops } = fakeDb(results);
  const outputs = [...(options.outputs ?? [])];
  const failures = [...(options.failures ?? [])];
  const runner = {
    run: vi.fn(async (...args: unknown[]) => {
      const context = args[2] as {
        sources: {
          methodology: (d: never[]) => Promise<unknown>;
          state: (s: never[]) => Promise<unknown>;
        };
      };
      await context.sources.methodology([]);
      await context.sources.state([]);
      const failure = failures.shift();
      if (failure) throw failure;
      return { output: outputs.shift() };
    }),
  };
  const pubmed = {
    search: vi.fn().mockResolvedValue(['123', '456']),
    fetchArticles: vi.fn().mockResolvedValue([
      {
        pmid: '456',
        title: 'Exercise',
        abstract: 'Abstract',
        authors: 'Lima C',
        journal: 'J',
        year: 2023,
        publicationType: 'Review',
      },
    ]),
  };
  const queues = { enqueue: vi.fn().mockResolvedValue('job') };
  const knowledge = { upload: vi.fn().mockResolvedValue({}) };
  const audit = { append: vi.fn().mockResolvedValue(undefined) };
  const logger = { setContext: vi.fn(), info: vi.fn(), warn: vi.fn() };
  const service = new KnowledgeResearchService(
    db as never,
    runner as never,
    pubmed as never,
    queues as never,
    knowledge as never,
    audit as never,
    logger as never,
  );
  return { service, ops, runner, pubmed, queues, knowledge, audit, logger };
}

describe('KnowledgeResearchService.list', () => {
  it('mostra sugestões e temas no contrato do painel', async () => {
    const reviewed = {
      row: { ...suggestionRow, status: 'APPROVED', reviewedAt: NOW, reviewNote: 'ok' },
      gap: 'Acha que não pode agachar',
      reviewer: 'Rodrigo',
    };
    const { service } = build([
      [{ row: suggestionRow, gap: null, reviewer: null }, reviewed],
      [gapRow, { ...gapRow, status: 'RESEARCHED', researchedAt: NOW }],
    ]);
    const response = await service.list(actor);
    expect(response.data.suggestions.map((s) => [s.status, s.reviewedAt, s.gap])).toEqual([
      ['PENDING', null, null],
      ['APPROVED', NOW.toISOString(), 'Acha que não pode agachar'],
    ]);
    expect(response.data.gaps.map((g) => [g.status, g.researchedAt])).toEqual([
      ['OPEN', null],
      ['RESEARCHED', NOW.toISOString()],
    ]);
    expect(response.meta.timezone).toBe('America/Sao_Paulo');
  });
});

describe('KnowledgeResearchService.requestTopic', () => {
  it('registra o tema da equipe, reabre e enfileira a pesquisa', async () => {
    const { service, queues, audit, ops } = build([[{ id: gapRow.id }], [], [], []]);
    await service.requestTopic(actor, {
      topic: 'dor patelofemoral no agachamento',
      domain: 'TRAINING',
    });
    expect(
      ops.some((op) => op.op === 'set' && (op.args[0] as { status?: string }).status === 'OPEN'),
    ).toBe(true);
    expect(audit.append).toHaveBeenCalledOnce();
    expect(queues.enqueue.mock.calls[0]?.slice(0, 3)).toEqual([
      'knowledge-research',
      'research',
      { gapId: gapRow.id },
    ]);
  });

  it('recusa corpo inválido e tema que não vira registro', async () => {
    const { service } = build([[]]);
    await expect(service.requestTopic(actor, { topic: 'x' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      service.requestTopic(actor, { topic: '  @@@@@@@@  ', domain: 'TRAINING' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('KnowledgeResearchService.review', () => {
  it('aprovar cria o artigo na base com resumo e referência, e guarda o documento', async () => {
    const { service, knowledge, ops, audit } = build([
      [suggestionRow],
      [{ id: 'documento' }],
      [],
      [],
      [],
    ]);
    await service.review(actor, { suggestionId: suggestionRow.id, decision: 'APPROVED' });
    const [, file, fields] = knowledge.upload.mock.calls[0] ?? [];
    expect(file.originalname).toBe('pubmed-123.md');
    expect(file.mimetype).toBe('text/markdown');
    expect(file.buffer.toString()).toContain('## Pontos para a prática');
    expect(fields).toEqual({
      title: suggestionRow.title,
      author: suggestionRow.authors,
      sourceUrl: suggestionRow.url,
    });
    const update = ops.find((op) => op.op === 'set')?.args[0] as Record<string, unknown>;
    expect(update).toMatchObject({ status: 'APPROVED', documentId: 'documento', reviewNote: null });
    expect(audit.append.mock.calls[0]?.[1]).toMatchObject({
      action: 'knowledge.suggestion_approved',
    });
  });

  it('aprovar sem autor e sem achar o documento ainda registra a decisão', async () => {
    const { service, knowledge, ops } = build([[{ ...suggestionRow, authors: '' }], [], [], []]);
    await service.review(actor, { suggestionId: suggestionRow.id, decision: 'APPROVED' });
    expect(knowledge.upload.mock.calls[0]?.[2]).not.toHaveProperty('author');
    const update = ops.find((op) => op.op === 'set')?.args[0] as Record<string, unknown>;
    expect(update.documentId).toBeNull();
  });

  it('recusar não cria artigo e guarda a nota', async () => {
    const { service, knowledge, ops, audit } = build([[suggestionRow], [], []]);
    await service.review(actor, {
      suggestionId: suggestionRow.id,
      decision: 'REJECTED',
      note: 'População diferente',
    });
    expect(knowledge.upload).not.toHaveBeenCalled();
    const update = ops.find((op) => op.op === 'set')?.args[0] as Record<string, unknown>;
    expect(update).toMatchObject({ status: 'REJECTED', reviewNote: 'População diferente' });
    expect(audit.append.mock.calls[0]?.[1]).toMatchObject({
      action: 'knowledge.suggestion_rejected',
    });
  });

  it('recusa corpo inválido, sugestão inexistente e sugestão já avaliada', async () => {
    await expect(build([]).service.review(actor, {})).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      build([[]]).service.review(actor, { suggestionId: suggestionRow.id, decision: 'REJECTED' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      build([[{ ...suggestionRow, status: 'APPROVED' }]]).service.review(actor, {
        suggestionId: suggestionRow.id,
        decision: 'REJECTED',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('KnowledgeResearchService.research', () => {
  const summary = {
    relevant: true,
    title: 'Exercício na dor',
    summary: 'Resumo com palavras próprias.',
    keyPoints: ['Ponto'],
  };

  it('pesquisa os temas abertos, ignora artigo já sugerido e salva só o relevante', async () => {
    const { service, pubmed, ops, runner } = build([[gapRow], [{ externalId: '123' }], [], []], {
      outputs: [{ term: '"patellofemoral pain"' }, summary],
    });
    expect(await service.research({}, NOW)).toEqual({ suggestions: 1 });
    expect(pubmed.search).toHaveBeenCalledWith('"patellofemoral pain"', 10, NOW);
    expect(pubmed.fetchArticles).toHaveBeenCalledWith(['456']);
    expect(runner.run.mock.calls[0]?.[2]).toMatchObject({ userId: null });
    const inserted = ops.filter((op) => op.op === 'values').map((op) => op.args[0]);
    expect(inserted[0]).toMatchObject({
      gapId: gapRow.id,
      externalId: '456',
      url: 'https://pubmed.ncbi.nlm.nih.gov/456/',
      title: 'Exercício na dor',
    });
    const updates = ops.filter((op) => op.op === 'set').map((op) => op.args[0]);
    expect(updates.at(-1)).toEqual({ status: 'RESEARCHED', researchedAt: NOW });
  });

  it('artigo irrelevante ou sem resumo válido não vira sugestão; tema vazio no PubMed fecha', async () => {
    const irrelevant = build([[gapRow], [], []], {
      outputs: [{ term: 'term' }, { ...summary, relevant: false }],
    });
    expect(await irrelevant.service.research({ gapId: gapRow.id }, NOW)).toEqual({
      suggestions: 0,
    });

    const invalid = build([[gapRow], [], []], {
      outputs: [{ term: 'term' }],
      failures: [undefined as never, new AgentTaskError('research.summarize_article', [], [])],
    });
    expect(await invalid.service.research({}, NOW)).toEqual({ suggestions: 0 });

    const empty = build([[gapRow], []], { outputs: [{ term: 'term' }] });
    empty.pubmed.search.mockResolvedValue([]);
    empty.pubmed.fetchArticles.mockResolvedValue([]);
    expect(await empty.service.research({}, NOW)).toEqual({ suggestions: 0 });
  });

  it('agente sem busca válida deixa o tema aberto; outro erro sobe', async () => {
    const skipped = build([[gapRow]], {
      failures: [new AgentTaskError('research.search_terms', [], [])],
    });
    expect(await skipped.service.research()).toEqual({ suggestions: 0 });
    expect(skipped.logger.warn).toHaveBeenCalledOnce();

    const broken = build([[gapRow]], { failures: [new Error('rede')] });
    await expect(broken.service.research()).rejects.toThrow('rede');

    const brokenSummary = build([[gapRow], []], {
      outputs: [{ term: 'term' }],
      failures: [undefined as never, new Error('rede')],
    });
    await expect(brokenSummary.service.research()).rejects.toThrow('rede');
  });
});

describe('suggestionMarkdown', () => {
  it('monta o artigo com referência, resumo e pontos', () => {
    const text = suggestionMarkdown({ ...suggestionRow, authors: '', year: null });
    expect(text.startsWith('# Exercício na dor patelofemoral')).toBe(true);
    expect(text).toContain(
      'Referência: BJSM. Systematic Review. https://pubmed.ncbi.nlm.nih.gov/123/',
    );
    expect(text).toContain('- Ponto um');
  });
});
