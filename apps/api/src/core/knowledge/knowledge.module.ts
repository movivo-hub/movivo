import { Global, Module } from '@nestjs/common';

import { AppConfigService } from '../config';
import { BatchingEmbedding } from './batching-embedding';
import { EMBEDDING_PORT, FakeEmbedding, type EmbeddingPort } from './embedding.port';
import { KnowledgeRetrievalService } from './knowledge-retrieval.service';
import { OpenAiEmbedding } from './openai-embedding';

export function createEmbedding(config: AppConfigService): EmbeddingPort {
  const { openaiApiKey, timeoutMs } = config.llm;
  const approved = config.knowledge.openaiEmbeddingHealthDataApproved;
  if (approved && (openaiApiKey || config.isProduction)) {
    return new BatchingEmbedding(new OpenAiEmbedding(() => config.llm.openaiApiKey, timeoutMs));
  }
  if (config.isProduction) {
    throw new Error(
      'Embedding de produção exige KNOWLEDGE_OPENAI_EMBEDDING_HEALTH_DATA_APPROVED=true.',
    );
  }
  return new FakeEmbedding();
}

@Global()
@Module({
  providers: [
    {
      provide: EMBEDDING_PORT,
      inject: [AppConfigService],
      useFactory: createEmbedding,
    },
    KnowledgeRetrievalService,
  ],
  exports: [EMBEDDING_PORT, KnowledgeRetrievalService],
})
export class KnowledgeModule {}
