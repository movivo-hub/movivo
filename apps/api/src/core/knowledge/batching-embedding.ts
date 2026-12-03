import type { EmbeddingPort } from './embedding.port';

export class BatchingEmbedding implements EmbeddingPort {
  private pending: Array<{
    text: string;
    resolve: (vector: number[]) => void;
    reject: (error: unknown) => void;
  }> = [];
  private flushScheduled = false;

  constructor(readonly inner: EmbeddingPort) {}

  embed(text: string): Promise<number[]> {
    return new Promise((resolve, reject) => {
      this.pending.push({ text, resolve, reject });
      this.scheduleFlush();
    });
  }

  embedBatch(texts: string[]): Promise<number[][]> {
    return this.inner.embedBatch(texts);
  }

  private scheduleFlush(): void {
    if (this.flushScheduled) return;
    this.flushScheduled = true;
    setImmediate(() => void this.flush());
  }

  private async flush(): Promise<void> {
    this.flushScheduled = false;
    const batch = this.pending;
    this.pending = [];
    if (batch.length === 0) return;
    try {
      const vectors = await this.inner.embedBatch(batch.map((item) => item.text));
      batch.forEach((item, index) => {
        const vector = vectors[index];
        if (vector) item.resolve(vector);
        else item.reject(new Error('Provider de embedding devolveu lote incompleto.'));
      });
    } catch (error) {
      batch.forEach((item) => item.reject(error));
    }
  }
}
