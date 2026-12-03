import { Injectable, Logger } from '@nestjs/common';

import { AppConfigService } from '../../../core/config';

const QUERY_TIMEOUT_MS = 12_000;

export type PosthogErrorKind = 'UNAUTHORIZED' | 'RATE_LIMITED' | 'TIMEOUT' | 'UNAVAILABLE';

export class PosthogQueryError extends Error {
  constructor(
    readonly kind: PosthogErrorKind,
    message: string,
  ) {
    super(message);
  }
}

export interface PosthogQueryResult {
  columns: string[];
  results: unknown[][];
}

export interface PosthogExperiment {
  id: number;
  name: string;
  feature_flag_key?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  archived?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

@Injectable()
export class PosthogQueryClient {
  private readonly logger = new Logger(PosthogQueryClient.name);

  constructor(private readonly config: AppConfigService) {}

  get configured(): boolean {
    return this.config.posthog !== null;
  }

  async hogql(query: string, name: string): Promise<PosthogQueryResult> {
    const body = await this.request(`query/`, {
      method: 'POST',
      body: JSON.stringify({ query: { kind: 'HogQLQuery', query }, name: `movivo_${name}` }),
    });
    if (!isRecord(body) || !Array.isArray(body.results)) {
      throw new PosthogQueryError('UNAVAILABLE', 'O PostHog respondeu fora do formato esperado.');
    }
    return {
      columns: Array.isArray(body.columns) ? body.columns.map(String) : [],
      results: body.results.filter((row): row is unknown[] => Array.isArray(row)),
    };
  }

  async experiments(): Promise<PosthogExperiment[] | null> {
    try {
      const body = await this.request('experiments/?limit=50', { method: 'GET' });
      if (!isRecord(body) || !Array.isArray(body.results)) return [];
      return body.results.filter(
        (item): item is PosthogExperiment =>
          isRecord(item) && typeof item.id === 'number' && typeof item.name === 'string',
      );
    } catch (error) {
      if (error instanceof PosthogQueryError && error.kind === 'UNAUTHORIZED') return null;
      throw error;
    }
  }

  private async request(path: string, init: RequestInit): Promise<unknown> {
    const config = this.config.posthog;
    if (!config) throw new PosthogQueryError('UNAVAILABLE', 'PostHog não configurado.');
    const url = `${config.apiHost}/api/projects/${encodeURIComponent(config.projectId)}/${path}`;
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        headers: {
          Authorization: `Bearer ${config.personalApiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(QUERY_TIMEOUT_MS),
      });
    } catch (error) {
      const timedOut = error instanceof DOMException && error.name === 'TimeoutError';
      this.logger.warn(`PostHog ${timedOut ? 'sem resposta' : 'inacessível'} (${path}).`);
      throw new PosthogQueryError(
        timedOut ? 'TIMEOUT' : 'UNAVAILABLE',
        timedOut ? 'O PostHog não respondeu a tempo.' : 'Não foi possível falar com o PostHog.',
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new PosthogQueryError(
        'UNAUTHORIZED',
        'O PostHog recusou a chave pessoal. Confira se ela tem permissão de leitura e se é deste projeto.',
      );
    }
    if (response.status === 429) {
      throw new PosthogQueryError(
        'RATE_LIMITED',
        'Limite de consultas do PostHog atingido. Os números voltam em alguns minutos.',
      );
    }
    if (!response.ok) {
      this.logger.warn(`PostHog devolveu HTTP ${response.status} (${path}).`);
      throw new PosthogQueryError('UNAVAILABLE', `O PostHog devolveu erro ${response.status}.`);
    }
    return (await response.json().catch(() => null)) as unknown;
  }
}
