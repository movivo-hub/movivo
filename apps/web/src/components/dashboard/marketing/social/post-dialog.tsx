'use client';

import { Check, FileText, Film, ImagePlus, Loader2, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  CONTENT_PILLAR_LABELS,
  POST_FORMAT_LABELS,
  POST_STATUS_LABELS,
  type ContentPillar,
  type PostFormat,
  type PostStatus,
  type SocialCalendar,
  type SocialMediaAsset,
  type SocialPost,
} from '@movivo/shared';

import { Button } from '@/components/ui/button';
import {
  createSocialPost,
  deleteSocialPost,
  socialMediaUrl,
  suggestSocial,
  updateSocialPost,
  uploadSocialMedia,
} from '@/lib/social-api';
import { cn } from '@/lib/utils';

import {
  CheckboxCards,
  FormDialog,
  FormField,
  FormGrid,
  INPUT_CLASS,
  SelectInput,
  useAction,
} from '../form-ui';
import { isoToLocalInput, localInputToIso, useNetworks } from './social-ui';

export interface PostDraft {
  post?: SocialPost;
  day?: string;
  status?: PostStatus;
  title?: string;
  format?: PostFormat;
  pillar?: ContentPillar | null;
  notes?: string;
}

interface FormState {
  title: string;
  networks: string[];
  format: PostFormat;
  pillar: ContentPillar | '';
  scheduledAt: string;
  status: PostStatus;
  assigneeId: string;
  caption: string;
  hashtags: string;
  notes: string;
  mediaIds: string[];
  links: Record<string, string>;
}

function initial(draft: PostDraft | null): FormState {
  const post = draft?.post;
  return {
    title: post?.title ?? draft?.title ?? '',
    networks: post?.networks ?? [],
    format: post?.format ?? draft?.format ?? 'FEED',
    pillar: post?.pillar ?? draft?.pillar ?? '',
    scheduledAt: post ? isoToLocalInput(post.scheduledAt) : draft?.day ? `${draft.day}T12:00` : '',
    status: post?.status ?? draft?.status ?? 'DRAFT',
    assigneeId: post?.assigneeId ?? '',
    caption: post?.caption ?? '',
    hashtags: post?.hashtags ?? '',
    notes: post?.notes ?? draft?.notes ?? '',
    mediaIds: post?.mediaIds ?? [],
    links: post?.publishedLinks ?? {},
  };
}

export function PostDialog({
  draft,
  data,
  canWrite,
  onClose,
  onSaved,
}: {
  draft: PostDraft | null;
  data: SocialCalendar;
  canWrite: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<FormState>(() => initial(draft));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiPending, setAiPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [extraMedia, setExtraMedia] = useState<SocialMediaAsset[]>([]);
  const action = useAction();
  const editing = Boolean(draft?.post);

  useEffect(() => {
    setForm(initial(draft));
    setConfirmDelete(false);
    setAiError('');
    setExtraMedia([]);
    action.setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const media = useMemo(() => {
    const known = new Map(data.media.map((asset) => [asset.id, asset]));
    for (const asset of extraMedia) known.set(asset.id, asset);
    return [...known.values()];
  }, [data.media, extraMedia]);

  const networks = useNetworks();
  const counters = form.networks.map((network) => ({
    network,
    limit: networks.get(network).captionLimit,
    over: form.caption.length > networks.get(network).captionLimit,
  }));
  const networkOptions = [
    ...networks.active,
    ...form.networks.filter((key) => networks.get(key).archived).map(networks.get),
  ].map((profile) => ({ value: profile.network, label: profile.name }));

  const submit = async () => {
    if (!canWrite) return;
    if (!form.title.trim()) return action.setError('Dê um título ao post.');
    if (form.status !== 'IDEA' && form.networks.length === 0) {
      return action.setError('Escolha pelo menos uma rede.');
    }
    if ((form.status === 'READY' || form.status === 'PUBLISHED') && !form.scheduledAt) {
      return action.setError('Informe a data da publicação.');
    }
    const over = counters.find((counter) => counter.over);
    if (over) {
      return action.setError(
        `O texto passa do limite do ${networks.get(over.network).name} (${form.caption.length} de ${over.limit} caracteres).`,
      );
    }
    const links = Object.fromEntries(
      Object.entries(form.links).filter(
        ([network, url]) => url?.trim() && form.networks.includes(network),
      ),
    );
    const input = {
      title: form.title.trim(),
      networks: form.networks,
      format: form.format,
      status: form.status,
      pillar: form.pillar || null,
      scheduledAt: localInputToIso(form.scheduledAt),
      caption: form.caption,
      hashtags: form.hashtags,
      notes: form.notes,
      assigneeId: form.assigneeId || null,
      publishedLinks: links,
      mediaIds: form.mediaIds,
    };
    const ok = await action.run(() =>
      draft?.post ? updateSocialPost(draft.post.id, input) : createSocialPost(input),
    );
    if (ok) {
      onClose();
      onSaved();
    }
  };

  const remove = async () => {
    if (!draft?.post) return;
    const ok = await action.run(() => deleteSocialPost(draft.post?.id ?? ''));
    if (ok) {
      onClose();
      onSaved();
    }
  };

  const askAi = async () => {
    setAiError('');
    setAiPending(true);
    try {
      const response = await suggestSocial({
        kind: 'CAPTION',
        networks: form.networks,
        format: form.format,
        pillar: form.pillar || null,
        topic: [form.title, form.notes].filter(Boolean).join('. '),
        caption: form.caption,
      });
      setForm((current) => ({
        ...current,
        caption: response.data.caption || current.caption,
        hashtags: response.data.hashtags.length
          ? response.data.hashtags.join(' ')
          : current.hashtags,
      }));
    } catch (error) {
      setAiError(error instanceof Error ? error.message : 'A IA não respondeu agora.');
    } finally {
      setAiPending(false);
    }
  };

  const upload = async (file: File | null) => {
    if (!file) return;
    setUploading(true);
    action.setError('');
    try {
      const body = new FormData();
      body.set('file', file);
      body.set('title', file.name.replace(/\.[^.]+$/, ''));
      const response = await uploadSocialMedia(body);
      const id = String((response.data as { id?: unknown }).id ?? '');
      if (id) {
        setExtraMedia((current) => [
          ...current,
          {
            id,
            title: file.name.replace(/\.[^.]+$/, ''),
            fileName: file.name,
            mimeType: file.type,
            sizeBytes: file.size,
            uploadedByName: null,
            createdAt: new Date().toISOString(),
            usedInPosts: 0,
          },
        ]);
        setForm((current) => ({ ...current, mediaIds: [...current.mediaIds, id] }));
      }
    } catch (error) {
      action.setError(error instanceof Error ? error.message : 'Não foi possível enviar a mídia.');
    } finally {
      setUploading(false);
    }
  };

  const toggleMedia = (id: string) =>
    setForm((current) => ({
      ...current,
      mediaIds: current.mediaIds.includes(id)
        ? current.mediaIds.filter((item) => item !== id)
        : [...current.mediaIds, id],
    }));

  return (
    <FormDialog
      open={draft !== null}
      onOpenChange={(open) => (open ? null : onClose())}
      title={editing ? 'Editar post' : form.status === 'IDEA' ? 'Nova ideia' : 'Novo post'}
      description="Planeje aqui e publique no app de cada rede. Depois de publicar, cole o link para ficar registrado."
      submitLabel={canWrite ? 'Salvar' : 'Fechar'}
      onSubmit={() => (canWrite ? void submit() : onClose())}
      pending={action.pending}
      error={action.error}
      wide
    >
      <FormField label="Título interno" hint="Para a equipe se achar na agenda. Não é publicado.">
        {(id) => (
          <input
            id={id}
            className={INPUT_CLASS}
            maxLength={200}
            placeholder="Ex.: 3 erros comuns no agachamento"
            value={form.title}
            onChange={(event) => set('title', event.target.value)}
          />
        )}
      </FormField>

      <CheckboxCards<string>
        legend="Onde vai ser publicado"
        options={networkOptions}
        selected={form.networks}
        onChange={(networks) => set('networks', networks)}
      />

      <FormGrid>
        <FormField label="Formato">
          {(id) => (
            <SelectInput<PostFormat>
              id={id}
              value={form.format}
              onChange={(value) => set('format', value)}
              options={(Object.entries(POST_FORMAT_LABELS) as Array<[PostFormat, string]>).map(
                ([value, label]) => ({ value, label }),
              )}
            />
          )}
        </FormField>
        <FormField label="Pilar de conteúdo" hint="O assunto de fundo, para equilibrar a agenda.">
          {(id) => (
            <SelectInput<ContentPillar | ''>
              id={id}
              value={form.pillar}
              onChange={(value) => set('pillar', value)}
              options={[
                { value: '', label: 'Sem pilar' },
                ...(Object.entries(CONTENT_PILLAR_LABELS) as Array<[ContentPillar, string]>).map(
                  ([value, label]) => ({ value, label }),
                ),
              ]}
            />
          )}
        </FormField>
        <FormField label="Data e hora" hint="Horário de Brasília.">
          {(id) => (
            <input
              id={id}
              type="datetime-local"
              className={INPUT_CLASS}
              value={form.scheduledAt}
              onChange={(event) => set('scheduledAt', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Situação">
          {(id) => (
            <SelectInput<PostStatus>
              id={id}
              value={form.status}
              onChange={(value) => set('status', value)}
              options={(Object.entries(POST_STATUS_LABELS) as Array<[PostStatus, string]>).map(
                ([value, label]) => ({ value, label }),
              )}
            />
          )}
        </FormField>
        <FormField label="Responsável">
          {(id) => (
            <SelectInput<string>
              id={id}
              value={form.assigneeId}
              onChange={(value) => set('assigneeId', value)}
              options={[
                { value: '', label: 'Ninguém definido' },
                ...data.team.map((member) => ({ value: member.id, label: member.name })),
              ]}
            />
          )}
        </FormField>
        <FormField label="Hashtags">
          {(id) => (
            <input
              id={id}
              className={INPUT_CLASS}
              maxLength={1000}
              placeholder="#treino #saude"
              value={form.hashtags}
              onChange={(event) => set('hashtags', event.target.value)}
            />
          )}
        </FormField>
      </FormGrid>

      <div className="grid gap-1.5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <label htmlFor="legenda-post" className="text-xs font-semibold">
            Legenda ou texto do post
          </label>
          {canWrite && data.aiAvailable ? (
            <Button
              type="button"
              variant="outline"
              className="h-8 text-xs"
              disabled={aiPending}
              onClick={() => void askAi()}
            >
              {aiPending ? (
                <Loader2 aria-hidden="true" className="animate-spin" />
              ) : (
                <Sparkles aria-hidden="true" />
              )}
              {form.caption ? 'Melhorar com IA' : 'Sugerir com IA'}
            </Button>
          ) : null}
        </div>
        <textarea
          id="legenda-post"
          className={`${INPUT_CLASS} min-h-32 py-2`}
          maxLength={10000}
          placeholder="Escreva o texto ou peça uma sugestão à IA a partir do título."
          value={form.caption}
          onChange={(event) => set('caption', event.target.value)}
        />
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]" aria-live="polite">
          {counters.map((counter) => (
            <span
              key={counter.network}
              className={cn(
                'font-mono',
                counter.over
                  ? 'font-semibold text-[#b4441f] dark:text-coral'
                  : 'text-muted-foreground',
              )}
            >
              {networks.get(counter.network).name} {form.caption.length}/{counter.limit}
            </span>
          ))}
        </div>
        {aiError ? <p className="text-xs text-[#b4441f] dark:text-coral">{aiError}</p> : null}
      </div>

      <fieldset className="grid gap-2">
        <legend className="mb-1.5 text-xs font-semibold">Mídia</legend>
        {media.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            A biblioteca está vazia. Envie a primeira imagem ou vídeo.
          </p>
        ) : (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {media.map((asset) => {
              const selected = form.mediaIds.includes(asset.id);
              return (
                <button
                  key={asset.id}
                  type="button"
                  aria-pressed={selected}
                  aria-label={`${selected ? 'Tirar' : 'Usar'} ${asset.title}`}
                  disabled={!canWrite}
                  onClick={() => toggleMedia(asset.id)}
                  className={cn(
                    'relative aspect-square overflow-hidden rounded-lg border-2 transition-colors',
                    selected
                      ? 'border-[#0a7d52] dark:border-verde-pulso'
                      : 'border-transparent hover:border-border',
                  )}
                >
                  <MediaThumb asset={asset} />
                  {selected ? (
                    <span className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-full bg-[#0a7d52] text-white dark:bg-verde-pulso dark:text-black">
                      <Check aria-hidden="true" className="size-3" />
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
        {canWrite ? (
          <label className="inline-flex w-fit cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-xs font-medium hover:bg-muted/40">
            {uploading ? (
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            ) : (
              <ImagePlus aria-hidden="true" className="size-4" />
            )}
            {uploading ? 'Enviando…' : 'Enviar nova mídia'}
            <input
              type="file"
              className="sr-only"
              aria-label="Enviar nova mídia"
              accept=".jpg,.jpeg,.png,.webp,.gif,.mp4,.mov,.webm,.pdf"
              disabled={uploading}
              onChange={(event) => void upload(event.target.files?.[0] ?? null)}
            />
          </label>
        ) : null}
      </fieldset>

      {form.status === 'PUBLISHED' && form.networks.length ? (
        <fieldset className="grid gap-2">
          <legend className="mb-1.5 text-xs font-semibold">Links do post publicado</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {form.networks.map((network) => (
              <input
                key={network}
                aria-label={`Link do post no ${networks.get(network).name}`}
                className={INPUT_CLASS}
                placeholder={`Link no ${networks.get(network).name}`}
                value={form.links[network] ?? ''}
                onChange={(event) =>
                  set('links', { ...form.links, [network]: event.target.value.trim() })
                }
              />
            ))}
          </div>
        </fieldset>
      ) : null}

      <FormField
        label="Notas e roteiro"
        hint="Roteiro do vídeo, referências, orientações para quem vai produzir."
      >
        {(id) => (
          <textarea
            id={id}
            className={`${INPUT_CLASS} min-h-20 py-2`}
            maxLength={2000}
            value={form.notes}
            onChange={(event) => set('notes', event.target.value)}
          />
        )}
      </FormField>

      {editing && canWrite ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
          {confirmDelete ? (
            <>
              <span className="text-xs">Excluir este post da agenda?</span>
              <Button
                type="button"
                variant="destructive"
                className="h-8 text-xs"
                onClick={() => void remove()}
              >
                Sim, excluir
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="h-8 text-xs"
                onClick={() => setConfirmDelete(false)}
              >
                Não
              </Button>
            </>
          ) : (
            <Button
              type="button"
              variant="ghost"
              className="h-8 text-xs text-[#b4441f] dark:text-coral"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 aria-hidden="true" /> Excluir post
            </Button>
          )}
        </div>
      ) : null}
    </FormDialog>
  );
}

export function MediaThumb({ asset }: { asset: SocialMediaAsset }) {
  if (asset.mimeType.startsWith('image/')) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={socialMediaUrl(asset.id)}
        alt={asset.title}
        loading="lazy"
        className="size-full object-cover"
      />
    );
  }
  const Icon = asset.mimeType.startsWith('video/') ? Film : FileText;
  return (
    <span className="flex size-full flex-col items-center justify-center gap-1 bg-secondary p-1 text-center">
      <Icon aria-hidden="true" className="size-5 text-muted-foreground" />
      <span className="line-clamp-2 text-[10px] text-muted-foreground">{asset.title}</span>
    </span>
  );
}
