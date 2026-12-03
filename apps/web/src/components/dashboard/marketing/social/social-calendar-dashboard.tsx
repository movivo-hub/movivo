'use client';

import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  ImagePlus,
  Lightbulb,
  Plus,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import {
  CONTENT_PILLAR_LABELS,
  CONTENT_PILLARS,
  networkProfileUrl,
  POST_STATUS_LABELS,
  type BrandProfile,
  type PostStatus,
  type SocialCalendar,
  type SocialMediaAsset,
  type SocialPost,
} from '@movivo/shared';

import { Button } from '@/components/ui/button';
import {
  createSocialPost,
  deleteSocialMedia,
  getSocialCalendar,
  socialMediaUrl,
} from '@/lib/social-api';
import { cn } from '@/lib/utils';

import { FOCUS_RING } from '../../control-center-table';
import { ResourceState, SectorHeader, useControlCenterResource } from '../../control-center-ui';
import { count, DataTable, MonthlyBars, type Column } from '../../finance/finance-ui';
import { FormDialog, INPUT_CLASS, SelectInput, useAction } from '../form-ui';
import {
  BarList,
  Delta,
  KpiStrip,
  MarketingSkeleton,
  Notice,
  Panel,
  PanelGrid,
  PanelTabs,
} from '../marketing-ui';
import { MediaThumb, PostDialog, type PostDraft } from './post-dialog';
import { ASSISTANT_ANCHOR, IdeaAssistant } from './idea-assistant';
import {
  MediaUploadDialog,
  MetricDialog,
  NetworkDialog,
  PublishDialog,
  type NetworkDialogState,
} from './social-forms';
import {
  addDays,
  dateTimeLabel,
  dayKey,
  formatBytes,
  isLate,
  NetworkBadge,
  NetworkBadges,
  NetworkLogo,
  NetworksProvider,
  useNetworks,
  PostStatusBadge,
  STATUS_DOT,
  timeLabel,
  WEEKDAYS,
  weekday,
} from './social-ui';

type View = 'month' | 'week' | 'list';
type NetworkFilter = string;
type StatusFilter = 'ALL' | PostStatus;

const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

const monthTitle = (day: string) => {
  const [year, month] = day.split('-');
  const name = MONTHS[Number(month) - 1] ?? '';
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} de ${year}`;
};

export function SocialCalendarDashboard({ canWrite = false }: { canWrite?: boolean }) {
  const load = useCallback((signal?: AbortSignal) => getSocialCalendar(signal), []);
  const state = useControlCenterResource(load);
  const [draft, setDraft] = useState<PostDraft | null>(null);
  const [publishing, setPublishing] = useState<SocialPost | null>(null);
  const [networkDialog, setNetworkDialog] = useState<NetworkDialogState>(null);
  const [metricNetwork, setMetricNetwork] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [deletingMedia, setDeletingMedia] = useState<SocialMediaAsset | null>(null);

  if (!state.data) {
    return state.loading && !state.error ? (
      <MarketingSkeleton />
    ) : (
      <ResourceState
        loading={state.loading}
        error={state.error}
        forbidden={state.forbidden}
        onRetry={() => void state.refresh()}
      />
    );
  }
  const { data, meta } = state.data;
  const refresh = () => void state.refresh();

  return (
    <NetworksProvider profiles={data.profiles}>
      <SectorHeader
        title="Calendário editorial"
        icon={CalendarDays}
        meta={meta}
        refreshing={state.loading}
        onRefresh={refresh}
      />
      {state.error ? (
        <Notice tone="warning" title="A última atualização falhou">
          {state.error}
        </Notice>
      ) : null}

      <Summary data={data} />

      <CalendarPanel
        data={data}
        canWrite={canWrite}
        onOpen={(post) => setDraft({ post })}
        onCreate={(day) => setDraft({ day })}
      />

      <PanelGrid>
        <Upcoming
          data={data}
          canWrite={canWrite}
          onOpen={(post) => setDraft({ post })}
          onPublish={setPublishing}
        />
        <Ideas
          data={data}
          canWrite={canWrite}
          onOpen={(post) => setDraft({ post: { ...post, status: 'DRAFT' } })}
          onAi={() =>
            document
              .getElementById(ASSISTANT_ANCHOR)
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }
          onSaved={refresh}
        />
      </PanelGrid>

      <IdeaAssistant canWrite={canWrite} onSaved={refresh} />

      <Networks
        data={data}
        canWrite={canWrite}
        onCreate={() => setNetworkDialog({ mode: 'create' })}
        onEditProfile={(profile) => setNetworkDialog({ mode: 'edit', profile })}
        onMetrics={setMetricNetwork}
      />

      <PanelGrid>
        <FollowersChart data={data} />
        <PillarBalance data={data} />
      </PanelGrid>

      <MediaLibrary
        media={data.media}
        canWrite={canWrite}
        onUpload={() => setUploading(true)}
        onDelete={setDeletingMedia}
      />

      <PostDialog
        draft={draft}
        data={data}
        canWrite={canWrite}
        onClose={() => setDraft(null)}
        onSaved={refresh}
      />
      <PublishDialog post={publishing} onClose={() => setPublishing(null)} onSaved={refresh} />
      <NetworkDialog
        state={networkDialog}
        onClose={() => setNetworkDialog(null)}
        onSaved={refresh}
      />
      <MetricDialog
        network={metricNetwork}
        metrics={data.metrics}
        onClose={() => setMetricNetwork(null)}
        onSaved={refresh}
      />
      <MediaUploadDialog open={uploading} onClose={() => setUploading(false)} onSaved={refresh} />
      <DeleteMediaDialog
        asset={deletingMedia}
        onClose={() => setDeletingMedia(null)}
        onSaved={refresh}
      />
    </NetworksProvider>
  );
}

function Summary({ data }: { data: SocialCalendar }) {
  const month = data.today.slice(0, 7);
  const weekEnd = addDays(data.today, 7);
  const dated = data.posts.filter((post) => post.scheduledAt);
  const published = dated.filter(
    (post) => post.status === 'PUBLISHED' && dayKey(post.scheduledAt ?? '').startsWith(month),
  ).length;
  const nextWeek = dated.filter((post) => {
    const day = dayKey(post.scheduledAt ?? '');
    return (
      (post.status === 'READY' || post.status === 'DRAFT') && day >= data.today && day <= weekEnd
    );
  });
  const late = data.posts.filter((post) => isLate(post)).length;
  const drafts = data.posts.filter((post) => post.status === 'DRAFT').length;
  const ideas = data.posts.filter((post) => post.status === 'IDEA').length;
  return (
    <KpiStrip
      label="Resumo do calendário"
      items={[
        {
          id: 'published',
          label: `Publicados em ${MONTHS[Number(month.slice(5)) - 1]}`,
          value: count(published),
          hint: 'Posts marcados como publicados no mês',
        },
        {
          id: 'next',
          label: 'Nos próximos 7 dias',
          value: count(nextWeek.length),
          hint: `${count(nextWeek.filter((post) => post.status === 'READY').length)} prontos para publicar`,
        },
        {
          id: 'drafts',
          label: 'Em produção',
          value: count(drafts),
          hint: late
            ? `${count(late)} atrasado(s): passou do horário sem publicar`
            : 'Nada atrasado',
        },
        {
          id: 'ideas',
          label: 'Ideias no banco',
          value: count(ideas),
          hint: 'Pautas guardadas para virar post',
        },
      ]}
    />
  );
}

function CalendarPanel({
  data,
  canWrite,
  onOpen,
  onCreate,
}: {
  data: SocialCalendar;
  canWrite: boolean;
  onOpen: (post: SocialPost) => void;
  onCreate: (day: string) => void;
}) {
  const [view, setView] = useState<View>('month');
  const [cursor, setCursor] = useState(data.today);
  const [network, setNetwork] = useState<NetworkFilter>('ALL');
  const [status, setStatus] = useState<StatusFilter>('ALL');
  const networks = useNetworks();

  const visible = useMemo(
    () =>
      data.posts.filter(
        (post) =>
          post.scheduledAt &&
          post.status !== 'IDEA' &&
          (network === 'ALL' || post.networks.includes(network)) &&
          (status === 'ALL' || post.status === status),
      ),
    [data.posts, network, status],
  );
  const byDay = useMemo(() => {
    const map = new Map<string, SocialPost[]>();
    for (const post of visible) {
      const key = dayKey(post.scheduledAt ?? '');
      map.set(key, [...(map.get(key) ?? []), post]);
    }
    for (const list of map.values()) {
      list.sort((a, b) => (a.scheduledAt ?? '').localeCompare(b.scheduledAt ?? ''));
    }
    return map;
  }, [visible]);

  const monthStart = `${cursor.slice(0, 7)}-01`;
  const move = (direction: -1 | 1) => {
    if (view === 'week') return setCursor(addDays(cursor, 7 * direction));
    const [year = 2026, month = 1] = cursor.split('-').map(Number);
    const next = new Date(Date.UTC(year, month - 1 + direction, 1));
    setCursor(next.toISOString().slice(0, 10));
  };
  const weekStart = addDays(cursor, -weekday(cursor));
  const title =
    view === 'week'
      ? `Semana de ${weekStart.slice(8)}/${weekStart.slice(5, 7)} a ${addDays(weekStart, 6).slice(8)}/${addDays(weekStart, 6).slice(5, 7)}`
      : monthTitle(monthStart);

  return (
    <Panel
      className="mt-4"
      title="Agenda"
      description="Clique num dia para planejar um post e num post para ver ou editar."
      actions={
        canWrite ? (
          <Button type="button" className="h-9" onClick={() => onCreate(data.today)}>
            <Plus aria-hidden="true" /> Novo post
          </Button>
        ) : undefined
      }
    >
      <div className="mb-4 grid gap-3 lg:grid-cols-[1fr_auto]">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              className="size-9 p-0"
              aria-label={view === 'week' ? 'Semana anterior' : 'Mês anterior'}
              onClick={() => move(-1)}
            >
              <ChevronLeft aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-9"
              onClick={() => setCursor(data.today)}
            >
              Hoje
            </Button>
            <Button
              type="button"
              variant="outline"
              className="size-9 p-0"
              aria-label={view === 'week' ? 'Próxima semana' : 'Próximo mês'}
              onClick={() => move(1)}
            >
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
          <h3 className="text-label font-semibold" aria-live="polite">
            {title}
          </h3>
        </div>
        <div className="grid gap-2 sm:grid-cols-[auto_12rem_12rem]">
          <div className="flex items-center rounded-lg border border-border p-0.5">
            <PanelTabs<View>
              label="Visualização da agenda"
              value={view}
              onChange={setView}
              tabs={[
                { id: 'month', label: 'Mês' },
                { id: 'week', label: 'Semana' },
                { id: 'list', label: 'Lista' },
              ]}
            />
          </div>
          <SelectInput<NetworkFilter>
            id="filtro-rede"
            ariaLabel="Filtrar por rede"
            value={network}
            onChange={setNetwork}
            options={[
              { value: 'ALL', label: 'Todas as redes' },
              ...networks.active.map((profile) => ({
                value: profile.network,
                label: profile.name,
              })),
            ]}
          />
          <SelectInput<StatusFilter>
            id="filtro-situacao-post"
            ariaLabel="Filtrar por situação"
            value={status}
            onChange={setStatus}
            options={[
              { value: 'ALL', label: 'Todas as situações' },
              ...(Object.entries(POST_STATUS_LABELS) as Array<[PostStatus, string]>)
                .filter(([value]) => value !== 'IDEA')
                .map(([value, label]) => ({ value, label })),
            ]}
          />
        </div>
      </div>

      {view === 'list' ? (
        <PostList
          posts={visible.filter((post) =>
            dayKey(post.scheduledAt ?? '').startsWith(cursor.slice(0, 7)),
          )}
          onOpen={onOpen}
        />
      ) : (
        <Grid
          start={view === 'week' ? weekStart : addDays(monthStart, -weekday(monthStart))}
          weeks={
            view === 'week' ? 1 : Math.ceil((weekday(monthStart) + daysInMonth(monthStart)) / 7)
          }
          month={view === 'week' ? null : monthStart.slice(0, 7)}
          today={data.today}
          byDay={byDay}
          expanded={view === 'week'}
          canWrite={canWrite}
          onOpen={onOpen}
          onCreate={onCreate}
        />
      )}
      <Legend />
    </Panel>
  );
}

function daysInMonth(monthStart: string): number {
  const [year = 2026, month = 1] = monthStart.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function Grid({
  start,
  weeks,
  month,
  today,
  byDay,
  expanded,
  canWrite,
  onOpen,
  onCreate,
}: {
  start: string;
  weeks: number;
  month: string | null;
  today: string;
  byDay: Map<string, SocialPost[]>;
  expanded: boolean;
  canWrite: boolean;
  onOpen: (post: SocialPost) => void;
  onCreate: (day: string) => void;
}) {
  const days = Array.from({ length: weeks * 7 }, (_, index) => addDays(start, index));
  const limit = expanded ? Infinity : 3;
  return (
    <div
      role="region"
      aria-label="Agenda, área rolável"
      tabIndex={0}
      className={cn('overflow-x-auto rounded-xl border border-border', FOCUS_RING)}
    >
      <div className="grid min-w-[46rem] grid-cols-7">
        {WEEKDAYS.map((name) => (
          <div
            key={name}
            className="border-b border-border bg-secondary/40 px-2 py-2 text-center text-xs font-medium text-muted-foreground"
          >
            {name}
          </div>
        ))}
        {days.map((day, index) => {
          const posts = byDay.get(day) ?? [];
          const outside = month !== null && !day.startsWith(month);
          const isToday = day === today;
          const label = `${Number(day.slice(8))}/${day.slice(5, 7)}`;
          return (
            <div
              key={day}
              className={cn(
                'group flex flex-col gap-1 border-border p-1.5',
                expanded ? 'min-h-64' : 'min-h-28',
                index % 7 !== 6 && 'border-r',
                index < days.length - 7 && 'border-b',
                outside && 'bg-muted/30',
              )}
            >
              <div className="flex items-center justify-between">
                <span
                  className={cn(
                    'flex size-6 items-center justify-center rounded-full font-mono text-xs',
                    isToday
                      ? 'bg-[#0a7d52] font-semibold text-white dark:bg-verde-pulso dark:text-black'
                      : outside
                        ? 'text-muted-foreground/60'
                        : 'text-muted-foreground',
                  )}
                >
                  {Number(day.slice(8))}
                </span>
                {canWrite ? (
                  <button
                    type="button"
                    aria-label={`Novo post em ${label}`}
                    onClick={() => onCreate(day)}
                    className={cn(
                      'flex size-6 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-secondary hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100',
                      FOCUS_RING,
                    )}
                  >
                    <Plus aria-hidden="true" className="size-3.5" />
                  </button>
                ) : null}
              </div>
              {posts.slice(0, limit).map((post) => (
                <PostChip key={post.id} post={post} onOpen={onOpen} />
              ))}
              {posts.length > limit ? (
                <span className="px-1 text-[11px] text-muted-foreground">
                  e mais {posts.length - limit}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PostChip({ post, onOpen }: { post: SocialPost; onOpen: (post: SocialPost) => void }) {
  const late = isLate(post);
  return (
    <button
      type="button"
      onClick={() => onOpen(post)}
      title={`${post.title} · ${late ? 'Atrasado' : POST_STATUS_LABELS[post.status]}`}
      className={cn(
        'flex w-full flex-col gap-1 rounded-md border px-1.5 py-1 text-left transition-colors hover:bg-secondary',
        late ? 'border-coral/60' : 'border-border',
        post.status === 'CANCELED' && 'opacity-60',
        FOCUS_RING,
      )}
    >
      <span className="flex w-full items-center gap-1.5">
        <span
          aria-hidden="true"
          className={cn('size-1.5 shrink-0 rounded-full', STATUS_DOT[post.status])}
        />
        <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
          {timeLabel(post.scheduledAt ?? '')}
        </span>
        <span
          className={cn(
            'min-w-0 truncate text-[11px] font-medium',
            post.status === 'CANCELED' && 'line-through',
          )}
        >
          {post.title}
        </span>
      </span>
      <span className="flex flex-wrap gap-0.5">
        {post.networks.map((network) => (
          <NetworkBadge key={network} network={network} className="h-4 min-w-4 text-[9px]" />
        ))}
      </span>
    </button>
  );
}

function Legend() {
  const networks = useNetworks();
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
      {(['DRAFT', 'READY', 'PUBLISHED', 'CANCELED'] as const).map((status) => (
        <li key={status} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={cn('size-1.5 rounded-full', STATUS_DOT[status])} />
          {POST_STATUS_LABELS[status]}
        </li>
      ))}
      <li className="flex items-center gap-1.5">
        <span aria-hidden="true" className="size-2 rounded-sm border border-coral/60" />
        Atrasado
      </li>
      {networks.active.map((profile) => (
        <li key={profile.network} className="flex items-center gap-1.5">
          <NetworkLogo icon={profile.icon} className="size-3" />
          {profile.name}
        </li>
      ))}
    </ul>
  );
}

function PostList({
  posts,
  onOpen,
}: {
  posts: readonly SocialPost[];
  onOpen: (post: SocialPost) => void;
}) {
  const sorted = [...posts].sort((a, b) =>
    (a.scheduledAt ?? '').localeCompare(b.scheduledAt ?? ''),
  );
  const columns: Column<SocialPost>[] = [
    {
      key: 'when',
      label: 'Quando',
      width: '17%',
      render: (post) => <span className="text-xs">{dateTimeLabel(post.scheduledAt ?? '')}</span>,
    },
    {
      key: 'title',
      label: 'Post',
      width: '33%',
      render: (post) => (
        <button
          type="button"
          onClick={() => onOpen(post)}
          className="block w-full truncate text-left font-medium hover:underline"
        >
          {post.title}
        </button>
      ),
    },
    {
      key: 'networks',
      label: 'Redes',
      width: '18%',
      render: (post) => <NetworkBadges networks={post.networks} />,
    },
    {
      key: 'owner',
      label: 'Responsável',
      width: '15%',
      render: (post) => <span className="block truncate text-xs">{post.assigneeName ?? '—'}</span>,
    },
    {
      key: 'status',
      label: 'Situação',
      width: '17%',
      align: 'center',
      render: (post) => <PostStatusBadge post={post} />,
    },
  ];
  return (
    <DataTable
      label="Posts do mês"
      columns={columns}
      rows={sorted}
      rowKey={(post) => post.id}
      empty="Nenhum post neste mês com esses filtros."
      minWidth="min-w-[44rem]"
    />
  );
}

function Upcoming({
  data,
  canWrite,
  onOpen,
  onPublish,
}: {
  data: SocialCalendar;
  canWrite: boolean;
  onOpen: (post: SocialPost) => void;
  onPublish: (post: SocialPost) => void;
}) {
  const limit = addDays(data.today, 14);
  const posts = data.posts
    .filter(
      (post) =>
        post.scheduledAt &&
        (post.status === 'DRAFT' || post.status === 'READY') &&
        dayKey(post.scheduledAt) <= limit,
    )
    .sort((a, b) => (a.scheduledAt ?? '').localeCompare(b.scheduledAt ?? ''));
  return (
    <Panel
      title="O que vem por aí"
      description="Posts dos próximos 14 dias e os atrasados. Depois de publicar no app da rede, marque aqui."
    >
      {posts.length === 0 ? (
        <p className="py-6 text-center text-xs text-muted-foreground">
          Nada planejado para os próximos 14 dias.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {posts.slice(0, 10).map((post) => (
            <li key={post.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => onOpen(post)}
                  className="block max-w-full truncate text-left text-label font-medium hover:underline"
                >
                  {post.title}
                </button>
                <span className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {dateTimeLabel(post.scheduledAt ?? '')}
                  <NetworkBadges networks={post.networks} />
                </span>
              </div>
              <PostStatusBadge post={post} />
              {canWrite ? (
                <Button
                  type="button"
                  variant="outline"
                  className="h-8 shrink-0 text-xs"
                  aria-label={`Marcar ${post.title} como publicado`}
                  onClick={() => onPublish(post)}
                >
                  <Send aria-hidden="true" /> Publicado
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Ideas({
  data,
  canWrite,
  onOpen,
  onAi,
  onSaved,
}: {
  data: SocialCalendar;
  canWrite: boolean;
  onOpen: (post: SocialPost) => void;
  onAi: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState('');
  const action = useAction();
  const ideas = data.posts
    .filter((post) => post.status === 'IDEA')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const add = async () => {
    if (!title.trim()) return;
    const ok = await action.run(() => createSocialPost({ title: title.trim(), status: 'IDEA' }));
    if (ok) {
      setTitle('');
      onSaved();
    }
  };

  return (
    <Panel
      title="Banco de ideias"
      description="Pautas sem data. Quando uma ideia ganhar forma, clique para planejar o post."
      actions={
        canWrite && data.aiAvailable ? (
          <Button type="button" variant="outline" className="h-9" onClick={onAi}>
            <Sparkles aria-hidden="true" /> Assistente de ideias
          </Button>
        ) : undefined
      }
    >
      {canWrite ? (
        <form
          className="mb-3 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
        >
          <input
            aria-label="Nova ideia"
            className={INPUT_CLASS}
            placeholder="Anote uma ideia de post"
            maxLength={200}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <Button
            type="submit"
            className="h-11 shrink-0"
            disabled={!title.trim() || action.pending}
          >
            <Lightbulb aria-hidden="true" /> Guardar
          </Button>
        </form>
      ) : null}
      {action.error ? <p className="mb-2 text-xs text-[#b4441f]">{action.error}</p> : null}
      {ideas.length === 0 ? (
        <p className="py-6 text-center text-xs text-muted-foreground">
          Nenhuma ideia guardada ainda.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {ideas.slice(0, 10).map((idea) => (
            <li key={idea.id}>
              <button
                type="button"
                onClick={() => onOpen(idea)}
                className="flex w-full items-start gap-2 py-2.5 text-left hover:bg-muted/30"
              >
                <Lightbulb
                  aria-hidden="true"
                  className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                />
                <span className="min-w-0">
                  <span className="block truncate text-label font-medium">{idea.title}</span>
                  {idea.notes ? (
                    <span className="block truncate text-xs text-muted-foreground">
                      {idea.notes}
                    </span>
                  ) : null}
                </span>
              </button>
            </li>
          ))}
          {ideas.length > 10 ? (
            <li className="pt-2 text-xs text-muted-foreground">
              e mais {ideas.length - 10} ideias
            </li>
          ) : null}
        </ul>
      )}
    </Panel>
  );
}

function latestMetrics(data: SocialCalendar, network: string) {
  const list = data.metrics
    .filter((metric) => metric.network === network && metric.followers !== null)
    .sort((a, b) => a.month.localeCompare(b.month));
  return { last: list.at(-1) ?? null, previous: list.at(-2) ?? null };
}

function Networks({
  data,
  canWrite,
  onCreate,
  onEditProfile,
  onMetrics,
}: {
  data: SocialCalendar;
  canWrite: boolean;
  onCreate: () => void;
  onEditProfile: (profile: BrandProfile) => void;
  onMetrics: (network: string) => void;
}) {
  const month = data.today.slice(0, 7);
  const profiles = data.profiles.filter((profile) => !profile.archived);
  return (
    <Panel
      className="mt-4"
      title="Nossas redes"
      description="Onde a MOVIVO está e como cada perfil evolui. Os números vêm das estatísticas de cada rede, lançados uma vez por mês."
      actions={
        canWrite ? (
          <Button type="button" className="h-9" onClick={onCreate}>
            <Plus aria-hidden="true" /> Nova rede
          </Button>
        ) : undefined
      }
    >
      {profiles.length === 0 ? (
        <p className="py-8 text-center text-xs text-muted-foreground">
          Nenhuma rede cadastrada. Cadastre a primeira para planejar os posts.
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {profiles.map((profile) => {
            const { last, previous } = latestMetrics(data, profile.network);
            const href = networkProfileUrl(profile);
            const publishedThisMonth = data.posts.filter(
              (post) =>
                post.status === 'PUBLISHED' &&
                post.networks.includes(profile.network) &&
                post.scheduledAt &&
                dayKey(post.scheduledAt).startsWith(month),
            ).length;
            return (
              <li
                key={profile.network}
                className="flex flex-col rounded-xl border border-border p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2.5 text-label font-semibold">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background">
                      <NetworkLogo icon={profile.icon} className="size-4" />
                    </span>
                    <span className="truncate">{profile.name}</span>
                  </span>
                  {href ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
                    >
                      {profile.handle ? `@${profile.handle}` : 'Abrir perfil'}
                      <ExternalLink aria-hidden="true" className="size-3" />
                    </a>
                  ) : (
                    <span className="shrink-0 text-xs text-muted-foreground">
                      Perfil não cadastrado
                    </span>
                  )}
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-[11px] text-muted-foreground">Seguidores</dt>
                    <dd className="mt-0.5 flex flex-wrap items-baseline gap-1.5">
                      <span className="font-mono text-xl font-bold">{count(last?.followers)}</span>
                      {last && previous ? (
                        <Delta
                          current={last.followers}
                          previous={previous.followers}
                          comparedTo="mês anterior"
                        />
                      ) : null}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-muted-foreground">Publicados no mês</dt>
                    <dd className="mt-0.5 font-mono text-xl font-bold">
                      {count(publishedThisMonth)}
                    </dd>
                  </div>
                </dl>
                <p className="mt-2 text-[11px] text-muted-foreground">
                  {last
                    ? `Números de ${last.month.slice(5)}/${last.month.slice(0, 4)}`
                    : 'Sem números registrados'}
                </p>
                {canWrite ? (
                  <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-3">
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-8 text-xs"
                      aria-label={`Editar ${profile.name}`}
                      onClick={() => onEditProfile(profile)}
                    >
                      Editar rede
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-8 text-xs"
                      aria-label={`Registrar números do ${profile.name}`}
                      onClick={() => onMetrics(profile.network)}
                    >
                      Registrar números
                    </Button>
                  </div>
                ) : null}
              </li>
            );
          })}
          {canWrite ? (
            <li>
              <button
                type="button"
                onClick={onCreate}
                className={cn(
                  'flex size-full min-h-40 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border p-4 text-center text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground',
                  FOCUS_RING,
                )}
              >
                <Plus aria-hidden="true" className="size-5" />
                <span className="text-label font-semibold">Cadastrar rede</span>
                <span className="text-xs">Threads, Telegram, Facebook ou qualquer outra</span>
              </button>
            </li>
          ) : null}
        </ul>
      )}
    </Panel>
  );
}

function FollowersChart({ data }: { data: SocialCalendar }) {
  const networks = useNetworks();
  const [selected, setSelected] = useState<string | null>(null);
  const network = selected ?? networks.active[0]?.network ?? '';
  const profile = networks.get(network);
  const points = data.metrics
    .filter((metric) => metric.network === network && metric.followers !== null)
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((metric) => ({ month: metric.month, value: metric.followers ?? 0 }));
  return (
    <Panel title="Evolução de seguidores" description="Seguidores no fim de cada mês, por rede.">
      <div className="-mx-5 -mt-1 mb-4 overflow-x-auto border-b border-border px-4 pb-3">
        <PanelTabs<string>
          label="Rede"
          value={network}
          onChange={setSelected}
          tabs={networks.active.map((item) => ({ id: item.network, label: item.name }))}
        />
      </div>
      {points.length === 0 ? (
        <p className="py-16 text-center text-xs text-muted-foreground">
          {network
            ? `Registre os números do mês para ver a evolução do ${profile.name}.`
            : 'Cadastre uma rede para acompanhar os seguidores.'}
        </p>
      ) : (
        <MonthlyBars
          label={`Seguidores no ${profile.name}`}
          points={points}
          format={(value) => count(value)}
          height={200}
        />
      )}
    </Panel>
  );
}

function PillarBalance({ data }: { data: SocialCalendar }) {
  const from = addDays(data.today, -30);
  const to = addDays(data.today, 30);
  const posts = data.posts.filter((post) => {
    if (!post.scheduledAt || post.status === 'IDEA' || post.status === 'CANCELED') return false;
    const day = dayKey(post.scheduledAt);
    return day >= from && day <= to;
  });
  const total = posts.length;
  return (
    <Panel
      title="Equilíbrio de pautas"
      description="Assuntos dos posts dos últimos e dos próximos 30 dias. Misturar educação, produto e bastidores segura a audiência."
    >
      <BarList
        valueLabel="Posts"
        emptyText="Sem posts nos últimos e próximos 30 dias."
        rows={[
          ...CONTENT_PILLARS.map((pillar) => ({
            key: pillar,
            label: CONTENT_PILLAR_LABELS[pillar],
            value: posts.filter((post) => post.pillar === pillar).length,
          })),
          {
            key: 'none',
            label: 'Sem pilar definido',
            value: posts.filter((post) => !post.pillar).length,
          },
        ]
          .filter((row) => row.value > 0)
          .sort((a, b) => b.value - a.value)
          .map((row) => ({
            ...row,
            secondary: `${Math.round((row.value / Math.max(total, 1)) * 100)}%`,
          }))}
      />
    </Panel>
  );
}

function MediaLibrary({
  media,
  canWrite,
  onUpload,
  onDelete,
}: {
  media: readonly SocialMediaAsset[];
  canWrite: boolean;
  onUpload: () => void;
  onDelete: (asset: SocialMediaAsset) => void;
}) {
  return (
    <Panel
      className="mt-4"
      title="Biblioteca de mídia"
      description="Imagens, vídeos curtos e PDFs para usar e reaproveitar nos posts."
      actions={
        canWrite ? (
          <Button type="button" className="h-9" onClick={onUpload}>
            <ImagePlus aria-hidden="true" /> Enviar mídia
          </Button>
        ) : undefined
      }
    >
      {media.length === 0 ? (
        <p className="py-8 text-center text-xs text-muted-foreground">
          Nenhuma mídia guardada ainda. Envie logotipos, fotos e vídeos da MOVIVO para usar nos
          posts.
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {media.map((asset) => (
            <li key={asset.id} className="group overflow-hidden rounded-xl border border-border">
              <a
                href={socialMediaUrl(asset.id)}
                target="_blank"
                rel="noreferrer noopener"
                className="block aspect-square"
                aria-label={`Abrir ${asset.title}`}
              >
                <MediaThumb asset={asset} />
              </a>
              <div className="flex items-start justify-between gap-1 p-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium" title={asset.title}>
                    {asset.title}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {formatBytes(asset.sizeBytes)} ·{' '}
                    {asset.usedInPosts === 1 ? 'em 1 post' : `em ${asset.usedInPosts} posts`}
                  </p>
                </div>
                {canWrite ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="size-7 shrink-0 p-0 text-[#b4441f] dark:text-coral"
                    aria-label={`Excluir mídia ${asset.title}`}
                    onClick={() => onDelete(asset)}
                  >
                    <Trash2 aria-hidden="true" className="size-3.5" />
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function DeleteMediaDialog({
  asset,
  onClose,
  onSaved,
}: {
  asset: SocialMediaAsset | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  return (
    <FormDialog
      open={asset !== null}
      onOpenChange={(open) => (open ? null : onClose())}
      title="Excluir mídia"
      description={
        asset?.usedInPosts
          ? `“${asset.title}” está em ${asset.usedInPosts} post(s) e sai deles também. O arquivo é apagado.`
          : `“${asset?.title ?? ''}” será apagada da biblioteca.`
      }
      submitLabel="Excluir"
      destructive
      pending={action.pending}
      error={action.error}
      onSubmit={() =>
        void action
          .run(() => deleteSocialMedia(asset?.id ?? ''))
          .then((ok) => {
            if (ok) {
              onClose();
              onSaved();
            }
          })
      }
    >
      {null}
    </FormDialog>
  );
}
