import {
  CONTENT_PILLAR_LABELS,
  POST_FORMAT_LABELS,
  POST_STATUS_LABELS,
  type ContentPillar,
  type PostFormat,
  type PostStatus,
} from '@movivo/shared';
import { and, asc, desc, eq, gte, isNull, lt, sql } from 'drizzle-orm';

import { socialPosts, socialProfileMetrics, socialProfiles } from '../../core/database/schema';
import type { TenantDatabase } from '../../core/database/tenant-database.service';
import {
  TierUnavailableError,
  VendorError,
  type ModelVendor,
  type TierRoute,
} from '../../core/ai/ai.types';
import type { AppConfigService } from '../../core/config';

const TIMEZONE = 'America/Sao_Paulo';

export interface MarketingPost {
  id: string;
  title: string;
  status: string;
  format: string;
  pillar: string | null;
  networks: string[];
  scheduledAt: string | null;
  notes: string;
}

export interface MarketingSnapshot {
  networks: { key: string; name: string; handle: string | null; captionLimit: number }[];
  metrics: {
    network: string;
    month: string;
    followers: number | null;
    reach: number | null;
    engagement: number | null;
  }[];
  upcoming: MarketingPost[];
  ideas: MarketingPost[];
  pillarsLast60Days: Record<string, number>;
}

const iso = (value: Date | null) => (value ? value.toISOString() : null);

function toPost(row: typeof socialPosts.$inferSelect): MarketingPost {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    format: row.format,
    pillar: row.pillar,
    networks: row.networks,
    scheduledAt: iso(row.scheduledAt),
    notes: row.notes.slice(0, 300),
  };
}

export async function loadMarketingSnapshot(db: TenantDatabase): Promise<MarketingSnapshot> {
  return db.runAsSystem(async (tx) => {
    const now = new Date();
    const in45 = new Date(now.getTime() + 45 * 86_400_000);
    const back60 = new Date(now.getTime() - 60 * 86_400_000);
    const [profiles, metrics, upcoming, ideas, recent] = await Promise.all([
      tx.select().from(socialProfiles).where(isNull(socialProfiles.archivedAt)),
      tx
        .select()
        .from(socialProfileMetrics)
        .where(
          sql`${socialProfileMetrics.month} >= (date_trunc('month', now() at time zone ${TIMEZONE}) - interval '3 months')::date`,
        )
        .orderBy(asc(socialProfileMetrics.month)),
      tx
        .select()
        .from(socialPosts)
        .where(
          and(
            isNull(socialPosts.deletedAt),
            gte(socialPosts.scheduledAt, now),
            lt(socialPosts.scheduledAt, in45),
          ),
        )
        .orderBy(asc(socialPosts.scheduledAt))
        .limit(80),
      tx
        .select()
        .from(socialPosts)
        .where(and(isNull(socialPosts.deletedAt), eq(socialPosts.status, 'IDEA')))
        .orderBy(desc(socialPosts.createdAt))
        .limit(60),
      tx
        .select({ pillar: socialPosts.pillar })
        .from(socialPosts)
        .where(and(isNull(socialPosts.deletedAt), gte(socialPosts.scheduledAt, back60))),
    ]);
    const pillars: Record<string, number> = {};
    for (const row of recent) {
      if (row.pillar) pillars[row.pillar] = (pillars[row.pillar] ?? 0) + 1;
    }
    return {
      networks: profiles.map((profile) => ({
        key: profile.network,
        name: profile.name,
        handle: profile.handle,
        captionLimit: profile.captionLimit,
      })),
      metrics: metrics.map((metric) => ({
        network: metric.network,
        month: String(metric.month).slice(0, 7),
        followers: metric.followers,
        reach: metric.reach === null ? null : Number(metric.reach),
        engagement: metric.engagement === null ? null : Number(metric.engagement),
      })),
      upcoming: upcoming.map(toPost),
      ideas: ideas.map(toPost),
      pillarsLast60Days: pillars,
    };
  });
}

const label = <T extends string>(labels: Record<T, string>, value: string | null) =>
  value ? (labels[value as T] ?? value) : 'sem pilar';

export function describeSnapshot(snapshot: MarketingSnapshot): string {
  const date = (value: string | null) =>
    value
      ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: TIMEZONE }).format(
          new Date(value),
        )
      : 'sem data';
  const lines = [
    `Redes da marca: ${snapshot.networks.map((network) => `${network.name}${network.handle ? ` (${network.handle})` : ''}`).join(', ') || 'nenhuma cadastrada'}.`,
    snapshot.metrics.length
      ? `Números recentes: ${snapshot.metrics
          .map(
            (metric) =>
              `${metric.network} ${metric.month}: ${metric.followers ?? '?'} seguidores, alcance ${metric.reach ?? '?'}, interações ${metric.engagement ?? '?'}`,
          )
          .join('; ')}.`
      : 'Sem números lançados nos últimos meses.',
    snapshot.upcoming.length
      ? `Agenda dos próximos 45 dias:\n${snapshot.upcoming
          .map(
            (post) =>
              `- ${date(post.scheduledAt)}: ${post.title} (${label<PostFormat>(POST_FORMAT_LABELS, post.format)}, ${label<ContentPillar>(CONTENT_PILLAR_LABELS, post.pillar)}, ${label<PostStatus>(POST_STATUS_LABELS, post.status)})`,
          )
          .join('\n')}`
      : 'Nada agendado nos próximos 45 dias.',
    snapshot.ideas.length
      ? `Banco de ideias (não repita):\n${snapshot.ideas.map((post) => `- ${post.title}`).join('\n')}`
      : 'Banco de ideias vazio.',
    `Pilares publicados ou agendados nos últimos 60 dias: ${
      Object.entries(snapshot.pillarsLast60Days)
        .map(([pillar, total]) => `${label<ContentPillar>(CONTENT_PILLAR_LABELS, pillar)} ${total}`)
        .join(', ') || 'nenhum'
    }.`,
  ];
  return lines.join('\n');
}

export function geminiRoutes(config: AppConfigService): TierRoute[] {
  const models = [...new Set([config.llm.geminiModel, config.llm.geminiFallbackModel])];
  return models.map((model) => ({
    vendor: 'GEMINI' satisfies ModelVendor,
    model,
    maxOutputTokens: 8_192,
    timeoutMs: 90_000,
    temperature: 0.7,
    vision: false,
  }));
}

export function geminiFailureMessage(error: unknown): string {
  const cause = error instanceof TierUnavailableError ? error.cause : error;
  if (cause instanceof VendorError) {
    if (cause.kind === 'NO_CREDENTIALS') {
      return 'O Gemini não está configurado. Cadastre a chave em Sistema → Integrações & Chaves.';
    }
    if (cause.kind === 'RATE_LIMIT' || /429|cota|quota/i.test(cause.message)) {
      return 'A cota gratuita do Gemini acabou por agora (limite por minuto ou por dia). A diária zera por volta das 05:00 de Brasília.';
    }
    if (cause.kind === 'AUTH') return 'O Gemini recusou a chave. Confira em Integrações & Chaves.';
    if (cause.kind === 'TIMEOUT') return 'O Gemini demorou demais para responder. Tente de novo.';
    if (cause.kind === 'SERVER') {
      return 'Os modelos gratuitos do Gemini estão sobrecarregados agora (alta demanda no Google). Tente de novo em alguns minutos.';
    }
  }
  return 'O Gemini não respondeu agora. Tente de novo em instantes.';
}
