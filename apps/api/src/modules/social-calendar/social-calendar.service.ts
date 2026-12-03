import { createHash } from 'node:crypto';

import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  DEFAULT_CAPTION_LIMIT,
  NETWORK_ICONS,
  SOCIAL_NETWORK_PRESETS,
  CONTENT_PILLAR_LABELS,
  CONTENT_PILLARS,
  MAX_SOCIAL_MEDIA_BYTES,
  POST_FORMAT_LABELS,
  POST_FORMATS,
  POST_STATUSES,
  SOCIAL_MEDIA_EXTENSIONS,
  SUBSCRIPTION_PLANS,
  brandProfileInputSchema,
  socialAiSuggestInputSchema,
  socialAiSuggestionSchema,
  socialMetricInputSchema,
  socialPostInputSchema,
  socialPostStatusInputSchema,
  type NetworkIcon,
  type ContentPillar,
  type PostFormat,
  type PostStatus,
  type SocialCalendarResponse,
  type SocialPost,
} from '@movivo/shared';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { z } from 'zod';

import { ModelGateway } from '../../core/ai/model-gateway';
import { AppConfigService } from '../../core/config';
import { geminiFailureMessage, geminiRoutes } from './marketing-context';
import {
  socialMediaAssets,
  socialMediaBlobs,
  socialPostMedia,
  socialPosts,
  socialProfileMetrics,
  socialProfiles,
  staff,
} from '../../core/database/schema';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../core/database/tenant-database.service';
import { withoutEmDash } from '../../core/text/punctuation';
import { strictSafeParse } from '../../core/validation/strict-input';
import { AuditService } from '../admin/audit.service';
import type { AuthenticatedUser } from '../auth/jwt.strategy';

const TIMEZONE = 'America/Sao_Paulo' as const;
const METRIC_MONTHS = 24;

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  pdf: 'application/pdf',
};

export interface UploadedMedia {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

const pick = <T extends string>(allowed: readonly T[], value: string | null, fallback: T): T =>
  value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;

function decodeFilename(raw: string): string {
  const decoded = Buffer.from(raw, 'latin1').toString('utf8');
  return decoded.includes('�') ? raw : decoded;
}

export function buildSocialSystemPrompt(): string {
  const cheapest = Math.min(...SUBSCRIPTION_PLANS.map((plan) => plan.monthlyCents));
  const price = (cheapest / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
  return [
    'Você é redator(a) de redes sociais da MOVIVO e escreve em português do Brasil.',
    'A MOVIVO é acompanhamento de treino e nutrição pelo WhatsApp: agentes de IA acompanham o aluno todos os dias, com protocolos revisados por profissionais registrados (CREF e CRN). Atende todas as modalidades (musculação, corrida, ciclismo, natação e outras), tem 7 dias grátis sem cartão e planos a partir de R$ ' +
      price +
      ' por mês.',
    'Tom: próximo, motivador sem exagero, claro e confiante. Frases curtas. Emojis com moderação.',
    'Regras obrigatórias:',
    '- Não use travessão (o caractere —). Use vírgula, dois-pontos ou ponto.',
    '- Não prometa resultado garantido, prazo de emagrecimento ou "antes e depois" (regras do CREF e do CFN).',
    '- Não prescreva treino, dieta, suplemento ou remédio para alguém específico; conteúdo educativo é geral.',
    '- Não cite marcas de concorrentes nem invente números, depoimentos ou estudos.',
    '- Respeite o limite de caracteres informado para cada rede no pedido. No X, no máximo 280 caracteres.',
    '- Adapte ao formato e à rede: vídeo curto pede gancho nos primeiros 3 segundos; carrossel pede título forte e um ponto por cartão; LinkedIn pede tom profissional; Threads e X pedem texto curto e conversado.',
    'Responda SOMENTE com JSON válido, sem texto fora dele.',
  ].join('\n');
}

const SYSTEM_PROMPT = buildSocialSystemPrompt();
const PROMPT_VERSION = createHash('sha256').update(SYSTEM_PROMPT).digest('hex').slice(0, 16);

@Injectable()
export class SocialCalendarService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly audit: AuditService,
    private readonly gateway: ModelGateway,
    private readonly config: AppConfigService,
  ) {}

  async calendar(): Promise<SocialCalendarResponse> {
    const data = await this.db.runAsSystem(async (tx) => {
      const postRows = await tx
        .select({
          post: socialPosts,
          assigneeName: staff.name,
        })
        .from(socialPosts)
        .leftJoin(staff, eq(staff.id, socialPosts.assigneeId))
        .where(isNull(socialPosts.deletedAt))
        .orderBy(asc(socialPosts.scheduledAt), desc(socialPosts.createdAt))
        .limit(2000);
      const links = await tx
        .select({ postId: socialPostMedia.postId, assetId: socialPostMedia.assetId })
        .from(socialPostMedia)
        .orderBy(asc(socialPostMedia.position));
      const profiles = await tx.select().from(socialProfiles);
      const metrics = await tx
        .select()
        .from(socialProfileMetrics)
        .where(
          sql`${socialProfileMetrics.month} >= (date_trunc('month', now() at time zone ${TIMEZONE}) - make_interval(months => ${METRIC_MONTHS}::int))::date`,
        )
        .orderBy(asc(socialProfileMetrics.month));
      const media = await tx
        .select({
          id: socialMediaAssets.id,
          title: socialMediaAssets.title,
          fileName: socialMediaAssets.fileName,
          mimeType: socialMediaAssets.mimeType,
          sizeBytes: socialMediaAssets.sizeBytes,
          uploadedByName: staff.name,
          createdAt: socialMediaAssets.createdAt,
        })
        .from(socialMediaAssets)
        .leftJoin(staff, eq(staff.id, socialMediaAssets.uploadedBy))
        .where(isNull(socialMediaAssets.deletedAt))
        .orderBy(desc(socialMediaAssets.createdAt));
      const team = await tx
        .select({ id: staff.id, name: staff.name, email: staff.email })
        .from(staff)
        .where(and(inArray(staff.role, ['ADMIN', 'MARKETING']), eq(staff.status, 'ACTIVE')))
        .orderBy(asc(staff.name));
      return { postRows, links, profiles, metrics, media, team };
    });

    const mediaByPost = new Map<string, string[]>();
    for (const link of data.links) {
      mediaByPost.set(link.postId, [...(mediaByPost.get(link.postId) ?? []), link.assetId]);
    }
    const livePostIds = new Set(data.postRows.map((row) => row.post.id));
    const usage = new Map<string, number>();
    for (const link of data.links) {
      if (livePostIds.has(link.postId)) usage.set(link.assetId, (usage.get(link.assetId) ?? 0) + 1);
    }

    return {
      data: {
        today: new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE }).format(new Date()),
        posts: data.postRows.map(({ post, assigneeName }) =>
          this.view(post, assigneeName, mediaByPost.get(post.id) ?? []),
        ),
        profiles: data.profiles
          .sort((x, y) => x.position - y.position || x.name.localeCompare(y.name))
          .map((profile) => ({
            network: profile.network,
            name: profile.name,
            icon: pick<NetworkIcon>(NETWORK_ICONS, profile.icon, 'GENERIC'),
            captionLimit: profile.captionLimit,
            handle: profile.handle,
            url: profile.url,
            notes: profile.notes,
            position: profile.position,
            archived: profile.archivedAt !== null,
          })),
        metrics: data.metrics.map((row) => ({
          network: row.network,
          month: String(row.month).slice(0, 7),
          followers: row.followers,
          reach: row.reach,
          engagement: row.engagement,
        })),
        media: data.media.map((asset) => ({
          ...asset,
          createdAt: asset.createdAt.toISOString(),
          usedInPosts: usage.get(asset.id) ?? 0,
        })),
        team: data.team.map((member) => ({ id: member.id, name: member.name ?? member.email })),
        aiAvailable: await this.aiAvailable(),
      },
      meta: {
        generatedAt: new Date().toISOString(),
        timezone: TIMEZONE,
        dataQuality: [
          'A plataforma ainda não publica sozinha: o post é publicado no app da rede e o link é guardado aqui.',
          'Seguidores, alcance e interações são lançados à mão, uma vez por mês, a partir das estatísticas de cada rede.',
        ],
      },
    };
  }

  private async aiAvailable(): Promise<boolean> {
    return Boolean(this.config.llm.geminiApiKey);
  }

  private view(
    post: typeof socialPosts.$inferSelect,
    assigneeName: string | null,
    mediaIds: string[],
  ): SocialPost {
    const links: Record<string, string> = {};
    for (const [network, url] of Object.entries(post.publishedLinks ?? {})) {
      if (typeof url === 'string') links[network] = url;
    }
    return {
      id: post.id,
      title: post.title,
      networks: post.networks,
      format: pick<PostFormat>(POST_FORMATS, post.format, 'OUTRO'),
      status: pick<PostStatus>(POST_STATUSES, post.status, 'DRAFT'),
      pillar: post.pillar
        ? pick<ContentPillar>(CONTENT_PILLARS, post.pillar, 'INSTITUCIONAL')
        : null,
      scheduledAt: post.scheduledAt?.toISOString() ?? null,
      caption: post.caption,
      hashtags: post.hashtags,
      notes: post.notes,
      assigneeId: post.assigneeId,
      assigneeName,
      publishedLinks: links,
      publishedAt: post.publishedAt?.toISOString() ?? null,
      mediaIds,
      createdAt: post.createdAt.toISOString(),
      updatedAt: post.updatedAt.toISOString(),
    };
  }

  async createPost(actor: AuthenticatedUser, body: unknown) {
    const input = this.parse(socialPostInputSchema, body);
    const id = await this.db.runAsSystem(async (tx) => {
      await this.checkNetworks(tx, input.networks, [], input.caption);
      await this.checkReferences(tx, input.assigneeId ?? null, input.mediaIds);
      const [created] = await tx
        .insert(socialPosts)
        .values({
          title: input.title,
          networks: input.networks,
          format: input.format,
          status: input.status,
          pillar: input.pillar ?? null,
          scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
          caption: input.caption,
          hashtags: input.hashtags,
          notes: input.notes,
          assigneeId: input.assigneeId ?? null,
          publishedLinks: input.publishedLinks,
          publishedAt: input.status === 'PUBLISHED' ? new Date() : null,
          createdBy: actor.userId,
        })
        .returning({ id: socialPosts.id });
      if (!created) throw new BadRequestException('Não foi possível criar o post.');
      await this.replaceMedia(tx, created.id, input.mediaIds);
      await this.log(tx, actor, 'marketing.social.post.create', 'social_posts', created.id, {
        title: input.title,
        status: input.status,
        networks: input.networks,
      });
      return created.id;
    });
    return this.envelope({ id });
  }

  async updatePost(actor: AuthenticatedUser, id: string, body: unknown) {
    const input = this.parse(socialPostInputSchema, body);
    await this.db.runAsSystem(async (tx) => {
      const current = await this.livePost(tx, id);
      await this.checkNetworks(tx, input.networks, current.networks, input.caption);
      await this.checkReferences(tx, input.assigneeId ?? null, input.mediaIds);
      await tx
        .update(socialPosts)
        .set({
          title: input.title,
          networks: input.networks,
          format: input.format,
          status: input.status,
          pillar: input.pillar ?? null,
          scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
          caption: input.caption,
          hashtags: input.hashtags,
          notes: input.notes,
          assigneeId: input.assigneeId ?? null,
          publishedLinks: input.publishedLinks,
          publishedAt: input.status === 'PUBLISHED' ? (current.publishedAt ?? new Date()) : null,
          updatedAt: new Date(),
        })
        .where(eq(socialPosts.id, id));
      await this.replaceMedia(tx, id, input.mediaIds);
      await this.log(tx, actor, 'marketing.social.post.update', 'social_posts', id, {
        title: input.title,
        status: input.status,
        from: current.status,
      });
    });
    return this.envelope({ id });
  }

  async setStatus(actor: AuthenticatedUser, id: string, body: unknown) {
    const input = this.parse(socialPostStatusInputSchema, body);
    await this.db.runAsSystem(async (tx) => {
      const current = await this.livePost(tx, id);
      if (['READY', 'PUBLISHED'].includes(input.status) && !current.scheduledAt) {
        throw new BadRequestException('Defina a data do post antes de mudar a situação.');
      }
      if (input.status !== 'IDEA' && current.networks.length === 0) {
        throw new BadRequestException('Escolha pelo menos uma rede antes de mudar a situação.');
      }
      await tx
        .update(socialPosts)
        .set({
          status: input.status,
          publishedLinks: input.publishedLinks
            ? { ...current.publishedLinks, ...input.publishedLinks }
            : current.publishedLinks,
          publishedAt: input.status === 'PUBLISHED' ? (current.publishedAt ?? new Date()) : null,
          updatedAt: new Date(),
        })
        .where(eq(socialPosts.id, id));
      await this.log(tx, actor, 'marketing.social.post.status', 'social_posts', id, {
        from: current.status,
        to: input.status,
      });
    });
    return this.envelope({ id });
  }

  async deletePost(actor: AuthenticatedUser, id: string) {
    await this.db.runAsSystem(async (tx) => {
      const current = await this.livePost(tx, id);
      await tx
        .update(socialPosts)
        .set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(eq(socialPosts.id, id));
      await this.log(tx, actor, 'marketing.social.post.delete', 'social_posts', id, {
        title: current.title,
      });
    });
    return this.envelope({ id });
  }

  private async livePost(tx: TenantTransaction, id: string) {
    const [row] = await tx
      .select()
      .from(socialPosts)
      .where(and(eq(socialPosts.id, id), isNull(socialPosts.deletedAt)))
      .limit(1);
    if (!row) throw new NotFoundException('Post não encontrado.');
    return row;
  }

  private async checkNetworks(
    tx: TenantTransaction,
    networks: readonly string[],
    alreadyOnPost: readonly string[],
    caption: string,
  ) {
    if (!networks.length) return;
    const rows = await tx
      .select()
      .from(socialProfiles)
      .where(inArray(socialProfiles.network, [...networks]));
    const byKey = new Map(rows.map((row) => [row.network, row]));
    for (const network of networks) {
      const profile = byKey.get(network);
      if (!profile || (profile.archivedAt && !alreadyOnPost.includes(network))) {
        throw new BadRequestException('Uma das redes escolhidas não está cadastrada.');
      }
      if (caption.length > profile.captionLimit) {
        throw new BadRequestException(
          `O texto passa do limite do ${profile.name} (${caption.length} de ${profile.captionLimit} caracteres).`,
        );
      }
    }
  }

  private async checkReferences(
    tx: TenantTransaction,
    assigneeId: string | null,
    mediaIds: readonly string[],
  ) {
    if (assigneeId) {
      const [member] = await tx
        .select({ id: staff.id })
        .from(staff)
        .where(eq(staff.id, assigneeId))
        .limit(1);
      if (!member) throw new BadRequestException('Responsável não encontrado.');
    }
    if (mediaIds.length) {
      const found = await tx
        .select({ id: socialMediaAssets.id })
        .from(socialMediaAssets)
        .where(
          and(inArray(socialMediaAssets.id, [...mediaIds]), isNull(socialMediaAssets.deletedAt)),
        );
      if (found.length !== new Set(mediaIds).size) {
        throw new BadRequestException('Uma das mídias escolhidas não existe mais.');
      }
    }
  }

  private async replaceMedia(tx: TenantTransaction, postId: string, mediaIds: readonly string[]) {
    await tx.delete(socialPostMedia).where(eq(socialPostMedia.postId, postId));
    const unique = [...new Set(mediaIds)];
    if (unique.length) {
      await tx
        .insert(socialPostMedia)
        .values(unique.map((assetId, position) => ({ postId, assetId, position })));
    }
  }

  async createNetwork(actor: AuthenticatedUser, body: unknown) {
    const input = this.parse(brandProfileInputSchema, body);
    const handle = input.handle.replace(/^@/, '').trim() || null;
    const network = await this.db.runAsSystem(async (tx) => {
      const existing = await tx.select().from(socialProfiles);
      const active = existing.filter((row) => !row.archivedAt);
      if (active.some((row) => row.name.toLowerCase() === input.name.toLowerCase())) {
        throw new BadRequestException(`Já existe uma rede chamada ${input.name}.`);
      }
      const preset = SOCIAL_NETWORK_PRESETS.find((item) => item.icon === input.icon);
      const base = preset && input.icon !== 'GENERIC' ? preset.key : networkKeyFrom(input.name);
      const archivedSame = existing.find((row) => row.network === base && row.archivedAt);
      let key = base;
      if (!archivedSame) {
        let suffix = 2;
        while (existing.some((row) => row.network === key))
          key = `${base.slice(0, 26)}_${suffix++}`;
      }
      const position = Math.max(0, ...existing.map((row) => row.position)) + 1;
      const values = {
        name: input.name,
        icon: input.icon,
        captionLimit: input.captionLimit,
        handle,
        url: input.url || null,
        notes: input.notes || null,
        archivedAt: null,
        updatedAt: new Date(),
      };
      if (archivedSame) {
        await tx.update(socialProfiles).set(values).where(eq(socialProfiles.network, key));
      } else {
        await tx.insert(socialProfiles).values({ network: key, position, ...values });
      }
      await this.log(
        tx,
        actor,
        'marketing.social.network.create',
        'social_profiles',
        actor.userId,
        {
          network: key,
          name: input.name,
        },
      );
      return key;
    });
    return this.envelope({ network });
  }

  async updateProfile(actor: AuthenticatedUser, network: string, body: unknown) {
    const input = this.parse(brandProfileInputSchema, body);
    const handle = input.handle.replace(/^@/, '').trim() || null;
    await this.db.runAsSystem(async (tx) => {
      const current = await this.network(tx, network);
      const clash = await tx
        .select({ network: socialProfiles.network })
        .from(socialProfiles)
        .where(
          and(
            sql`lower(${socialProfiles.name}) = lower(${input.name})`,
            isNull(socialProfiles.archivedAt),
            sql`${socialProfiles.network} <> ${network}`,
          ),
        )
        .limit(1);
      if (clash.length) throw new BadRequestException(`Já existe uma rede chamada ${input.name}.`);
      await tx
        .update(socialProfiles)
        .set({
          name: input.name,
          icon: input.icon,
          captionLimit: input.captionLimit,
          handle,
          url: input.url || null,
          notes: input.notes || null,
          updatedAt: new Date(),
        })
        .where(eq(socialProfiles.network, network));
      await this.log(
        tx,
        actor,
        'marketing.social.profile.update',
        'social_profiles',
        actor.userId,
        {
          network,
          name: input.name,
          from: current.name,
          handle,
        },
      );
    });
    return this.envelope({ network });
  }

  async archiveNetwork(actor: AuthenticatedUser, network: string) {
    await this.db.runAsSystem(async (tx) => {
      const current = await this.network(tx, network);
      await tx
        .update(socialProfiles)
        .set({ archivedAt: new Date(), updatedAt: new Date() })
        .where(eq(socialProfiles.network, network));
      await this.log(
        tx,
        actor,
        'marketing.social.network.archive',
        'social_profiles',
        actor.userId,
        {
          network,
          name: current.name,
        },
      );
    });
    return this.envelope({ network });
  }

  private async network(tx: TenantTransaction, network: string) {
    const [row] = await tx
      .select()
      .from(socialProfiles)
      .where(and(eq(socialProfiles.network, network), isNull(socialProfiles.archivedAt)))
      .limit(1);
    if (!row) throw new NotFoundException('Rede não encontrada.');
    return row;
  }

  async upsertMetric(actor: AuthenticatedUser, body: unknown) {
    const input = this.parse(socialMetricInputSchema, body);
    const month = `${input.month}-01`;
    const values = {
      followers: input.followers ?? null,
      reach: input.reach ?? null,
      engagement: input.engagement ?? null,
    };
    await this.db.runAsSystem(async (tx) => {
      await this.network(tx, input.network);
      const [saved] = await tx
        .insert(socialProfileMetrics)
        .values({ network: input.network, month, ...values, createdBy: actor.userId })
        .onConflictDoUpdate({
          target: [socialProfileMetrics.network, socialProfileMetrics.month],
          set: { ...values, createdBy: actor.userId, updatedAt: new Date() },
        })
        .returning({ id: socialProfileMetrics.id });
      if (!saved) throw new BadRequestException('Não foi possível registrar os números.');
      await this.log(
        tx,
        actor,
        'marketing.social.metric.upsert',
        'social_profile_metrics',
        saved.id,
        {
          network: input.network,
          month: input.month,
          ...values,
        },
      );
    });
    return this.envelope({ network: input.network, month: input.month });
  }

  async uploadMedia(actor: AuthenticatedUser, file: UploadedMedia | undefined, body: unknown) {
    if (!file?.buffer?.byteLength) throw new BadRequestException('Envie um arquivo.');
    if (file.size > MAX_SOCIAL_MEDIA_BYTES) {
      throw new BadRequestException('O arquivo passa de 25 MB.');
    }
    const fileName = decodeFilename(file.originalname).trim().slice(0, 200) || 'midia';
    const extension = fileName.includes('.') ? fileName.split('.').pop()?.toLowerCase() : '';
    if (!extension || !(SOCIAL_MEDIA_EXTENSIONS as readonly string[]).includes(extension)) {
      throw new BadRequestException(
        'Formato não aceito. Envie imagem (JPG, PNG, WEBP, GIF), vídeo (MP4, MOV, WEBM) ou PDF.',
      );
    }
    const rawTitle =
      body && typeof body === 'object' && typeof (body as { title?: unknown }).title === 'string'
        ? (body as { title: string }).title.trim().slice(0, 200)
        : '';
    const title = rawTitle || fileName.replace(/\.[^.]+$/, '');
    const id = await this.db.runAsSystem(async (tx) => {
      const [created] = await tx
        .insert(socialMediaAssets)
        .values({
          title,
          fileName,
          mimeType: MIME_BY_EXTENSION[extension] ?? 'application/octet-stream',
          sizeBytes: file.buffer.byteLength,
          sha256: createHash('sha256').update(file.buffer).digest('hex'),
          uploadedBy: actor.userId,
        })
        .returning({ id: socialMediaAssets.id });
      if (!created) throw new BadRequestException('Não foi possível guardar a mídia.');
      await tx.insert(socialMediaBlobs).values({ assetId: created.id, payload: file.buffer });
      await this.log(
        tx,
        actor,
        'marketing.social.media.upload',
        'social_media_assets',
        created.id,
        {
          fileName,
          sizeBytes: file.buffer.byteLength,
        },
      );
      return created.id;
    });
    return this.envelope({ id });
  }

  async mediaFile(id: string) {
    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .select({
          fileName: socialMediaAssets.fileName,
          mimeType: socialMediaAssets.mimeType,
          payload: socialMediaBlobs.payload,
        })
        .from(socialMediaAssets)
        .innerJoin(socialMediaBlobs, eq(socialMediaBlobs.assetId, socialMediaAssets.id))
        .where(and(eq(socialMediaAssets.id, id), isNull(socialMediaAssets.deletedAt)))
        .limit(1),
    );
    if (!row) throw new NotFoundException('Mídia não encontrada.');
    return { fileName: row.fileName, mimeType: row.mimeType, content: row.payload };
  }

  async deleteMedia(actor: AuthenticatedUser, id: string) {
    await this.db.runAsSystem(async (tx) => {
      const [row] = await tx
        .select({ fileName: socialMediaAssets.fileName })
        .from(socialMediaAssets)
        .where(and(eq(socialMediaAssets.id, id), isNull(socialMediaAssets.deletedAt)))
        .limit(1);
      if (!row) throw new NotFoundException('Mídia não encontrada.');
      await tx
        .update(socialMediaAssets)
        .set({ deletedAt: new Date() })
        .where(eq(socialMediaAssets.id, id));
      await tx.delete(socialMediaBlobs).where(eq(socialMediaBlobs.assetId, id));
      await tx.delete(socialPostMedia).where(eq(socialPostMedia.assetId, id));
      await this.log(tx, actor, 'marketing.social.media.delete', 'social_media_assets', id, {
        fileName: row.fileName,
      });
    });
    return this.envelope({ id });
  }

  async suggest(body: unknown) {
    const input = this.parse(socialAiSuggestInputSchema, body);
    if (input.kind === 'CAPTION' && !input.topic && !input.caption) {
      throw new BadRequestException(
        'Escreva o assunto do post (ou um rascunho) para a IA sugerir.',
      );
    }
    const profiles = await this.db.runAsSystem((tx) =>
      tx.select().from(socialProfiles).where(isNull(socialProfiles.archivedAt)),
    );
    const chosen = profiles.filter((profile) => input.networks.includes(profile.network));
    const networks = chosen.length ? chosen : profiles.slice(0, 1);
    const context = [
      `Redes: ${networks.map((network) => `${network.name} (até ${network.captionLimit} caracteres)`).join(', ') || 'Instagram'}.`,
      input.format ? `Formato: ${POST_FORMAT_LABELS[input.format]}.` : '',
      input.pillar ? `Pilar de conteúdo: ${CONTENT_PILLAR_LABELS[input.pillar]}.` : '',
      input.topic ? `Assunto: ${input.topic}` : '',
      input.caption ? `Rascunho atual (melhore sem mudar a ideia):\n${input.caption}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    const limit = networks.length
      ? Math.min(...networks.map((network) => network.captionLimit))
      : DEFAULT_CAPTION_LIMIT;
    const task =
      input.kind === 'CAPTION'
        ? `Escreva a legenda do post e sugira hashtags. A legenda deve ter no máximo ${limit} caracteres (a rede mais restritiva escolhida). Formato da resposta: {"caption": "...", "hashtags": ["#exemplo"]}. De 3 a 8 hashtags relevantes, em português.`
        : `Sugira 6 ideias de pauta variadas para os próximos posts. Formato da resposta: {"ideas": [{"title": "...", "angle": "uma frase explicando o ângulo", "format": um de ${POST_FORMATS.join('|')}, "pillar": um de ${CONTENT_PILLARS.join('|')}}]}.`;

    let text: string;
    try {
      const result = await this.gateway.complete({
        tier: 'STANDARD',
        taskId: 'marketing.social_suggest',
        promptVersion: PROMPT_VERSION,
        userId: null,
        dataClass: 'NON_HEALTH',
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: `${context}\n\n${task}` }],
        json: true,
        routeOverrides: geminiRoutes(this.config),
      });
      text = result.text;
    } catch (error) {
      throw new ServiceUnavailableException(geminiFailureMessage(error));
    }
    const parsed = socialAiSuggestionSchema.safeParse(this.json(text));
    if (!parsed.success) {
      throw new ServiceUnavailableException('A IA respondeu fora do formato. Tente de novo.');
    }
    const suggestion = {
      caption: withoutEmDash(parsed.data.caption).slice(0, limit),
      hashtags: parsed.data.hashtags
        .map((tag) => `#${tag.replace(/^#+/, '').replace(/\s+/g, '')}`)
        .filter((tag) => tag.length > 1)
        .slice(0, 10),
      ideas: parsed.data.ideas.slice(0, 10).map((idea) => ({
        ...idea,
        title: withoutEmDash(idea.title),
        angle: withoutEmDash(idea.angle),
      })),
    };
    return this.envelope(suggestion);
  }

  private json(text: string): unknown {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end <= start) return null;
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      return null;
    }
  }

  private log(
    tx: TenantTransaction,
    actor: AuthenticatedUser,
    action: string,
    entityType: string,
    entityId: string,
    changes: Record<string, unknown>,
  ) {
    return this.audit.append(tx, {
      actorId: actor.userId,
      userId: actor.userId,
      action,
      entityType,
      entityId,
      changes,
    });
  }

  private parse<T>(schema: z.ZodType<T>, body: unknown): T {
    const parsed = strictSafeParse(schema, body);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message;
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message:
          message && /[áéíóúãõçê ]/i.test(message) ? message : 'Confira os campos do formulário.',
        issues: parsed.error.issues,
      });
    }
    return parsed.data;
  }

  private envelope<T>(data: T) {
    return {
      data,
      meta: { generatedAt: new Date().toISOString(), timezone: TIMEZONE, dataQuality: [] },
    };
  }
}

export function networkKeyFrom(name: string): string {
  const key = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 30);
  return /^[A-Z]/.test(key) && key.length >= 2 ? key : `REDE_${key || 'NOVA'}`.slice(0, 30);
}
