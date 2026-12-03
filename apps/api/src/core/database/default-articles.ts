import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import type postgres from 'postgres';

import { scanArticleText } from '../../modules/admin/knowledge-content-scanner';
import { articleFormatOf, extractArticleText } from '../../modules/admin/knowledge-text-extractor';
import { chunkText, EMBEDDING_RECIPE, PARSER_VERSION } from '../knowledge/corpus-indexer';
import { logicalKeyFor } from '../knowledge/logical-key';
import { EMBEDDING_DIMENSIONS } from './schema/vector';

const ARTICLE_TOPIC = 'evidência científica';
const ARTICLE_CATEGORY = 'SCIENTIFIC_EVIDENCE';
const MANIFEST_VERSION = 1;
const ORIGINAL_RETENTION = '365 days';

export interface ManifestChunk {
  sha256: string;
  embedding: string;
}

export interface ManifestArticle {
  file: string;
  title: string;
  sha256: string;
  extractionSha256: string;
  chunks: ManifestChunk[];
}

export interface DefaultKnowledgeManifest {
  version: number;
  embeddingRecipe: string;
  dimensions: number;
  articles: ManifestArticle[];
}

export interface DefaultArticle {
  title: string;
  logicalKey: string;
  originalFilename: string;
  payload: Buffer;
  sha256: string;
  content: string;
  contentSha256: string;
  chunks: { text: string; sha256: string; vector: number[] }[];
}

const sha256Of = (value: string | Buffer): string =>
  createHash('sha256').update(value).digest('hex');

export function titleOfArticle(content: string): string {
  const first = content.split(/\r?\n/).find((line) => line.trim() !== '');
  const match = first ? /^#\s+(.+?)\s*$/.exec(first) : null;
  if (!match?.[1]) throw new Error('o artigo precisa começar com um título "# …"');
  return match[1].slice(0, 200);
}

export function decodeEmbedding(encoded: string): number[] {
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.byteLength !== EMBEDDING_DIMENSIONS * 4) {
    throw new Error(
      `vetor com ${bytes.byteLength / 4} dimensões; o esperado é ${EMBEDDING_DIMENSIONS}`,
    );
  }
  return Array.from({ length: EMBEDDING_DIMENSIONS }, (_, index) => bytes.readFloatLE(index * 4));
}

export function encodeEmbedding(vector: readonly number[]): string {
  if (vector.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(`vetor com ${vector.length} dimensões; o esperado é ${EMBEDDING_DIMENSIONS}`);
  }
  const bytes = Buffer.alloc(vector.length * 4);
  vector.forEach((value, index) => bytes.writeFloatLE(value, index * 4));
  return bytes.toString('base64');
}

export const defaultKnowledgeDir = (apiRoot: string): string =>
  resolve(apiRoot, 'assets', 'knowledge');

export function readManifest(apiRoot: string): DefaultKnowledgeManifest {
  return JSON.parse(
    readFileSync(resolve(defaultKnowledgeDir(apiRoot), 'manifest.json'), 'utf8'),
  ) as DefaultKnowledgeManifest;
}

export async function loadDefaultArticles(apiRoot: string): Promise<DefaultArticle[]> {
  const manifest = readManifest(apiRoot);
  if (manifest.version !== MANIFEST_VERSION) {
    throw new Error(`[db:migrate] manifesto de artigos padrão na versão ${manifest.version}.`);
  }
  if (
    manifest.embeddingRecipe !== EMBEDDING_RECIPE ||
    manifest.dimensions !== EMBEDDING_DIMENSIONS
  ) {
    throw new Error(
      `[db:migrate] os vetores dos artigos padrão são da receita "${manifest.embeddingRecipe}" ` +
        `(${manifest.dimensions} dimensões) e o código usa "${EMBEDDING_RECIPE}" ` +
        `(${EMBEDDING_DIMENSIONS}). Rode knowledge:build-defaults.`,
    );
  }
  const articles: DefaultArticle[] = [];
  for (const entry of manifest.articles) {
    const where = `[db:migrate] artigo padrão ${entry.file}`;
    const spec = articleFormatOf(entry.file);
    if (spec?.format !== 'md') throw new Error(`${where}: só Markdown.`);
    const payload = readFileSync(resolve(defaultKnowledgeDir(apiRoot), 'articles', entry.file));
    if (sha256Of(payload) !== entry.sha256) {
      throw new Error(`${where}: o arquivo mudou e o manifesto não foi regerado.`);
    }
    const content = await extractArticleText(payload, 'md');
    scanArticleText(content);
    if (sha256Of(content) !== entry.extractionSha256) {
      throw new Error(`${where}: o texto extraído não confere com o manifesto.`);
    }
    if (titleOfArticle(content) !== entry.title) {
      throw new Error(`${where}: o título do manifesto não é o do arquivo.`);
    }
    const pieces = chunkText(content);
    if (pieces.length !== entry.chunks.length) {
      throw new Error(
        `${where}: o arquivo gera ${pieces.length} trechos e o manifesto tem ${entry.chunks.length}.`,
      );
    }
    const chunks = pieces.map((text, index) => {
      const manifestChunk = entry.chunks[index];
      if (!manifestChunk || sha256Of(text) !== manifestChunk.sha256) {
        throw new Error(`${where}: o trecho ${index} não confere com o manifesto.`);
      }
      return {
        text,
        sha256: manifestChunk.sha256,
        vector: decodeEmbedding(manifestChunk.embedding),
      };
    });
    articles.push({
      title: entry.title,
      logicalKey: logicalKeyFor(entry.title),
      originalFilename: entry.file,
      payload,
      sha256: entry.sha256,
      content,
      contentSha256: entry.extractionSha256,
      chunks,
    });
  }
  const keys = articles.map((article) => article.logicalKey);
  if (new Set(keys).size !== keys.length) {
    throw new Error('[db:migrate] artigos padrão com título repetido (mesma chave lógica).');
  }
  return articles;
}

const EVENTS: { status: string; stage: string; note: string }[] = [
  {
    status: 'QUARANTINED',
    stage: 'QUEUE',
    note: 'Carga padrão da aplicação: artigo versionado no repositório.',
  },
  { status: 'PROCESSING', stage: 'INGESTION', note: 'Texto extraído e varrido na carga padrão.' },
  { status: 'READY_FOR_REVIEW', stage: 'REVIEW', note: 'Trechos conferidos contra o manifesto.' },
  {
    status: 'APPROVED',
    stage: 'INDEXING',
    note: 'Carga do sistema: dispensa revisão por pessoa (o repositório é o canal).',
  },
  { status: 'INDEXING', stage: 'INDEXING', note: 'Vetores pré-calculados, conferidos por hash.' },
  { status: 'PUBLISHED', stage: 'PUBLISHED', note: 'Publicado pela carga padrão do deploy.' },
];

async function shouldSkip(sql: postgres.Sql, article: DefaultArticle): Promise<boolean> {
  const [present] = await sql<{ found: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM knowledge_documents
      WHERE sha256 = ${article.sha256} OR logical_key = ${article.logicalKey}
    ) AS found`;
  if (present?.found) return true;
  const [deleted] = await sql<{ found: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM audit_logs
      WHERE action = 'knowledge.delete'
        AND (changes ->> 'sha256' = ${article.sha256}
          OR changes ->> 'logicalKey' = ${article.logicalKey})
    ) AS found`;
  return deleted?.found === true;
}

async function insertArticle(sql: postgres.Sql, article: DefaultArticle): Promise<boolean> {
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${`knowledge-version:${article.logicalKey}`}, 0))`;
    const [taken] = await tx<{ found: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM knowledge_documents
        WHERE sha256 = ${article.sha256} OR logical_key = ${article.logicalKey}
      ) AS found`;
    if (taken?.found) return false;

    const [document] = await tx<{ id: string }[]>`
      INSERT INTO knowledge_documents (
        title, topic, category, logical_key, version, original_filename, mime_type, size_bytes,
        sha256, uploaded_by
      ) VALUES (
        ${article.title}, ${ARTICLE_TOPIC}, ${ARTICLE_CATEGORY}::knowledge_document_category,
        ${article.logicalKey}, 1, ${article.originalFilename}, 'text/markdown',
        ${article.payload.byteLength}, ${article.sha256}, NULL
      ) RETURNING id`;
    if (!document) throw new Error('documento não gravado');
    const documentId = document.id;

    await tx`
      INSERT INTO knowledge_document_blobs (document_id, payload, retained_until)
      VALUES (${documentId}::uuid, ${article.payload}, now() + ${ORIGINAL_RETENTION}::interval)`;
    for (const [index, event] of EVENTS.entries()) {
      await tx`
        INSERT INTO knowledge_document_events (document_id, sequence, status, stage, note)
        VALUES (${documentId}::uuid, ${index + 1},
          ${event.status}::knowledge_document_status, ${event.stage}, ${event.note})`;
    }
    await tx`
      INSERT INTO knowledge_document_extractions (
        document_id, content, content_sha256, parser_version, detected_mime_type
      ) VALUES (
        ${documentId}::uuid, ${article.content}, ${article.contentSha256}, ${PARSER_VERSION},
        'text/markdown'
      )`;
    for (const [index, chunk] of article.chunks.entries()) {
      const [staged] = await tx<{ id: string }[]>`
        INSERT INTO knowledge_staged_chunks (
          document_id, chunk_index, chunk_text, chunk_sha256, extraction_sha256
        ) VALUES (
          ${documentId}::uuid, ${index}, ${chunk.text}, ${chunk.sha256}, ${article.contentSha256}
        ) RETURNING id`;
      if (!staged) throw new Error('trecho não gravado');
      const literal = `[${chunk.vector.join(',')}]`;
      await tx`
        INSERT INTO knowledge_chunk_embeddings (staged_chunk_id, chunk_sha256, embedding, model)
        VALUES (${staged.id}::uuid, ${chunk.sha256}, ${literal}::vector, ${EMBEDDING_RECIPE})`;
    }
    const published = await tx`
      INSERT INTO knowledge_base (
        document_id, chunk_index, chunk_text, embedding, topic, title, source_url,
        reliability, published_at
      )
      SELECT staged.document_id, staged.chunk_index, staged.chunk_text, embedding.embedding,
        document.topic, document.title, document.source_url, 5, now()
      FROM knowledge_staged_chunks staged
      JOIN knowledge_chunk_embeddings embedding
        ON embedding.staged_chunk_id = staged.id AND embedding.chunk_sha256 = staged.chunk_sha256
      JOIN knowledge_documents document ON document.id = staged.document_id
      WHERE staged.document_id = ${documentId}::uuid
      RETURNING id`;
    if (published.length !== article.chunks.length) {
      throw new Error(
        `corpus com ${published.length} trechos; o esperado é ${article.chunks.length}`,
      );
    }
    return true;
  });
}

export async function seedDefaultArticles(sql: postgres.Sql, apiRoot: string): Promise<number> {
  const articles = await loadDefaultArticles(apiRoot);
  let inserted = 0;
  for (const article of articles) {
    if (await shouldSkip(sql, article)) continue;
    if (await insertArticle(sql, article)) inserted += 1;
  }
  return inserted;
}
