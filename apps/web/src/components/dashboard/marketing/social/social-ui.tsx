'use client';

import {
  faBluesky,
  faDiscord,
  faFacebook,
  faGithub,
  faInstagram,
  faLinkedin,
  faMedium,
  faPinterest,
  faReddit,
  faSnapchat,
  faSpotify,
  faTelegram,
  faThreads,
  faTiktok,
  faTwitch,
  faWhatsapp,
  faXTwitter,
  faYoutube,
  type IconDefinition,
} from '@fortawesome/free-brands-svg-icons';
import { Globe } from 'lucide-react';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import {
  DEFAULT_CAPTION_LIMIT,
  POST_STATUS_LABELS,
  type BrandProfile,
  type NetworkIcon,
  type PostStatus,
  type SocialPost,
} from '@movivo/shared';

import { cn } from '@/lib/utils';

import { StatusBadge, type StatusTone } from '../../control-center-table';

const TIMEZONE = 'America/Sao_Paulo';

const LOGOS: Record<Exclude<NetworkIcon, 'GENERIC'>, { icon: IconDefinition; color?: string }> = {
  INSTAGRAM: { icon: faInstagram, color: '#E4405F' },
  TIKTOK: { icon: faTiktok },
  YOUTUBE: { icon: faYoutube, color: '#FF0000' },
  LINKEDIN: { icon: faLinkedin, color: '#0A66C2' },
  X: { icon: faXTwitter },
  THREADS: { icon: faThreads },
  TELEGRAM: { icon: faTelegram, color: '#26A5E4' },
  FACEBOOK: { icon: faFacebook, color: '#0866FF' },
  WHATSAPP: { icon: faWhatsapp, color: '#25D366' },
  PINTEREST: { icon: faPinterest, color: '#E60023' },
  SPOTIFY: { icon: faSpotify, color: '#1DB954' },
  DISCORD: { icon: faDiscord, color: '#5865F2' },
  TWITCH: { icon: faTwitch, color: '#9146FF' },
  REDDIT: { icon: faReddit, color: '#FF4500' },
  BLUESKY: { icon: faBluesky, color: '#0085FF' },
  SNAPCHAT: { icon: faSnapchat },
  MEDIUM: { icon: faMedium },
  GITHUB: { icon: faGithub },
};

export function NetworkLogo({ icon, className }: { icon: NetworkIcon; className?: string }) {
  if (icon === 'GENERIC') {
    return <Globe aria-hidden="true" className={cn('size-4 text-muted-foreground', className)} />;
  }
  const logo = LOGOS[icon];
  const [width, height, , , path] = logo.icon.icon;
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${width} ${height}`}
      className={cn('size-4 shrink-0', !logo.color && 'text-foreground', className)}
      fill={logo.color ?? 'currentColor'}
    >
      {(Array.isArray(path) ? path : [path]).map((d) => (
        <path key={d.slice(0, 24)} d={d} />
      ))}
    </svg>
  );
}

const NetworksContext = createContext<ReadonlyMap<string, BrandProfile>>(new Map());

export function NetworksProvider({
  profiles,
  children,
}: {
  profiles: readonly BrandProfile[];
  children: ReactNode;
}) {
  const map = useMemo(
    () => new Map(profiles.map((profile) => [profile.network, profile])),
    [profiles],
  );
  return <NetworksContext.Provider value={map}>{children}</NetworksContext.Provider>;
}

export function useNetworks() {
  const map = useContext(NetworksContext);
  return useMemo(
    () => ({
      get: (key: string): BrandProfile =>
        map.get(key) ?? {
          network: key,
          name: key.charAt(0) + key.slice(1).toLowerCase().replace(/_/g, ' '),
          icon: 'GENERIC',
          captionLimit: DEFAULT_CAPTION_LIMIT,
          handle: null,
          url: null,
          notes: null,
          position: 999,
          archived: true,
        },
      active: [...map.values()].filter((profile) => !profile.archived),
    }),
    [map],
  );
}

export function NetworkBadge({ network, className }: { network: string; className?: string }) {
  const { get } = useNetworks();
  const profile = get(network);
  return (
    <span
      title={profile.name}
      className={cn(
        'inline-flex size-5 items-center justify-center rounded-md border border-border bg-background',
        className,
      )}
    >
      <NetworkLogo icon={profile.icon} className="size-3" />
      <span className="sr-only">{profile.name}</span>
    </span>
  );
}

export function NetworkBadges({ networks }: { networks: readonly string[] }) {
  if (!networks.length) return <span className="text-xs text-muted-foreground">Sem rede</span>;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {networks.map((network) => (
        <NetworkBadge key={network} network={network} />
      ))}
    </span>
  );
}

export const STATUS_TONE: Record<PostStatus, StatusTone> = {
  IDEA: 'quiet',
  DRAFT: 'neutral',
  READY: 'neutral',
  PUBLISHED: 'positive',
  CANCELED: 'quiet',
};

export const STATUS_DOT: Record<PostStatus, string> = {
  IDEA: 'bg-muted-foreground',
  DRAFT: 'bg-amber-500',
  READY: 'bg-sky-500',
  PUBLISHED: 'bg-[#0a7d52] dark:bg-verde-pulso',
  CANCELED: 'bg-muted-foreground/50',
};

export function isLate(post: SocialPost, now = Date.now()): boolean {
  return (
    post.scheduledAt !== null &&
    (post.status === 'DRAFT' || post.status === 'READY') &&
    new Date(post.scheduledAt).getTime() < now
  );
}

export function PostStatusBadge({ post }: { post: SocialPost }) {
  if (isLate(post)) return <StatusBadge tone="attention">Atrasado</StatusBadge>;
  return (
    <StatusBadge tone={STATUS_TONE[post.status]}>{POST_STATUS_LABELS[post.status]}</StatusBadge>
  );
}

const dayKeyFormat = new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE });
const timeFormat = new Intl.DateTimeFormat('pt-BR', {
  timeZone: TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
});
const dateTimeFormat = new Intl.DateTimeFormat('pt-BR', {
  timeZone: TIMEZONE,
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

export function dayKey(iso: string): string {
  return dayKeyFormat.format(new Date(iso));
}

export function timeLabel(iso: string): string {
  return timeFormat.format(new Date(iso));
}

export function dateTimeLabel(iso: string): string {
  return dateTimeFormat.format(new Date(iso)).replace('.', '');
}

export function localInputToIso(value: string): string | null {
  return value ? `${value}:00-03:00` : null;
}

export function isoToLocalInput(iso: string | null): string {
  if (!iso) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

export function addDays(day: string, amount: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

export const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function weekday(day: string): number {
  return new Date(`${day}T12:00:00Z`).getUTCDay();
}

export function formatBytes(bytes: number): string {
  const format = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${format.format(bytes / 1024)} KB`;
  return `${format.format(bytes / (1024 * 1024))} MB`;
}
