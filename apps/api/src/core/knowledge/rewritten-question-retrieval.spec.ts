import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import type { PinoLogger } from 'nestjs-pino';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import type { AppConfigService } from '../config';
import type { TenantDatabase } from '../database/tenant-database.service';
import { FakeEmbedding } from './embedding.port';
import { KnowledgeRetrievalService } from './knowledge-retrieval.service';

const dialect = new PgDialect();
const embedding = new FakeEmbedding();
const FLOOR = 0.3;

const CORPUS = [
  {
    id: 'volume',
    title: 'Volume semanal',
    text: 'Para hipertrofia, de 10 a 20 séries semanais por grupo muscular, costas e peito inclusive, são eficazes.',
  },
  {
    id: 'creatina',
    title: 'Creatina',
    text: 'A creatina monoidratada, de 3 a 5 g por dia, aumenta força e massa magra em adultos saudáveis.',
  },
  {
    id: 'sono',
    title: 'Sono',
    text: 'Dormir de 7 a 9 horas por noite favorece a recuperação e o desempenho no treino seguinte.',
  },
] as const;

let indexed: { id: string; title: string; text: string; vector: number[] }[] = [];

beforeAll(async () => {
  indexed = await Promise.all(
    CORPUS.map(async (doc) => ({
      ...doc,
      vector: await embedding.embed(`${doc.title}\n${doc.text}`),
    })),
  );
});

const cosine = (a: readonly number[], b: readonly number[]) =>
  a.reduce((sum, value, index) => sum + value * (b[index] ?? 0), 0);

function service() {
  const execute = vi.fn(async (query: SQL) => {
    const { params } = dialect.sqlToQuery(query);
    const vector = JSON.parse(String(params[0])) as number[];
    const floor = Number(params[6]);
    return indexed
      .map((doc) => ({ doc, similarity: cosine(vector, doc.vector) }))
      .filter(({ similarity }) => similarity >= floor)
      .sort((a, b) => b.similarity - a.similarity)
      .map(({ doc, similarity }) => ({
        id: doc.id,
        document_id: doc.id,
        chunk_index: 0,
        title: doc.title,
        chunk_text: doc.text,
        cosine: similarity,
        score: similarity,
      }));
  });
  const db = {
    runAsSystem: vi.fn((cb: (tx: unknown) => Promise<unknown>) => cb({ execute })),
  } as unknown as TenantDatabase;
  const config = {
    rag: { enabled: true, proactiveEnabled: false, minCosine: FLOOR, topK: 3, candidates: 20 },
  } as unknown as AppConfigService;
  const logger = { setContext: vi.fn(), info: vi.fn(), warn: vi.fn() };
  return new KnowledgeRetrievalService(config, db, embedding, logger as unknown as PinoLogger);
}

const ids = (chunks: readonly { id: string }[]) => chunks.map((chunk) => chunk.id);

describe('busca pela pergunta reescrita, com embeddings simulados', () => {
  it('a continuação crua da conversa não passa do piso e não traz trecho', async () => {
    expect(await service().evidenceFor('e de costas, quanto?')).toEqual([]);
  });

  it('a mesma dúvida reescrita sozinha acha o trecho certo acima do piso', async () => {
    const found = await service().evidenceFor(
      'Quantas séries semanais de costas para hipertrofia?',
    );

    expect(ids(found)[0]).toBe('volume');
  });

  it('duas dúvidas da mesma mensagem trazem um trecho de cada assunto', async () => {
    const found = await service().evidenceForQuestions([
      'Quantas séries semanais de costas para hipertrofia?',
      'Quantos gramas de creatina por dia?',
    ]);

    expect(ids(found).slice(0, 2)).toEqual(['volume', 'creatina']);
  });

  it('dúvida sem relação com o acervo não traz nada, mesmo reescrita', async () => {
    expect(await service().evidenceForQuestions(['Qual é a capital da França neste ano?'])).toEqual(
      [],
    );
  });
});
