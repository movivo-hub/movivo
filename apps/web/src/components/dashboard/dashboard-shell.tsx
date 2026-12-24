'use client';

import {
  Bell,
  Bot,
  Brain,
  Cable,
  SlidersHorizontal,
  Calculator,
  CalendarDays,
  ChevronDown,
  CircleGauge,
  ClipboardCheck,
  ClipboardList,
  Dumbbell,
  FlaskConical,
  Gauge,
  Globe,
  Handshake,
  Landmark,
  Layers,
  LockKeyhole,
  Megaphone,
  Menu,
  MessageCircle,
  PanelLeftClose,
  PanelLeftOpen,
  Rocket,
  Search,
  ScrollText,
  ServerCog,
  Settings,
  Smartphone,
  Target,
  Terminal,
  TicketPercent,
  type LucideIcon,
  UsersRound,
  X,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  hasAllCapabilities,
  type DashboardCapability,
  type DashboardRole,
} from '@/lib/control-center-access';
import { cn } from '@/lib/utils';

import { CommandPalette, usePaletteShortcut, type PaletteItem } from './command-palette';
import { ExceptionsSummaryProvider, useExceptionsSummary } from './exceptions-summary';
import { NotificationsBell } from './notifications-bell';
import { AvatarMenu } from './avatar-menu';
import { LogoutButton } from './logout-button';

export interface DashboardNavigationItem {
  label: string;
  icon: LucideIcon;
  href?: string;
  capabilities?: readonly DashboardCapability[];
  soon?: string;
  badge?: 'queue' | 'alerts';
}

export interface DashboardNavigationPillar {
  label: string | null;
  items: readonly DashboardNavigationItem[];
}

const PILLARS: readonly DashboardNavigationPillar[] = [
  {
    label: null,
    items: [
      {
        href: '/dashboard',
        label: 'Visão Geral',
        icon: CircleGauge,
        capabilities: ['control_center.overview.read'],
      },
    ],
  },
  {
    label: 'Alunos',
    items: [
      {
        href: '/dashboard/alunos',
        label: 'Base de Alunos',
        icon: UsersRound,
        capabilities: ['control_center.students.read'],
      },
      {
        href: '/dashboard/conversas',
        label: 'Conversas',
        icon: MessageCircle,
        capabilities: ['control_center.students.read', 'control_center.students.health.read'],
      },
      {
        href: '/dashboard/fila',
        label: 'Fila do Profissional',
        icon: ClipboardCheck,
        badge: 'queue',
        capabilities: ['control_center.exceptions.read'],
      },
      {
        href: '/dashboard/alertas',
        label: 'Alertas',
        icon: Bell,
        badge: 'alerts',
        capabilities: ['control_center.exceptions.read'],
      },
    ],
  },
  {
    label: 'IA',
    items: [
      {
        href: '/dashboard/ia/exercicios',
        label: 'Exercícios',
        icon: Dumbbell,
        capabilities: ['control_center.ai.config.read'],
      },
      {
        href: '/dashboard/ia/metodologia',
        label: 'Metodologia',
        icon: ClipboardList,
        capabilities: ['control_center.ai.config.read'],
      },
      {
        href: '/dashboard/ia/base-conhecimento',
        label: 'Base de Conhecimento',
        icon: Brain,
        capabilities: ['control_center.ai.config.read'],
      },
      {
        href: '/dashboard/ia/agentes',
        label: 'Agentes',
        icon: Bot,
        capabilities: ['control_center.agents.read'],
      },
    ],
  },
  {
    label: 'Marketing',
    items: [
      {
        href: '/dashboard/trafego',
        label: 'Tráfego do site',
        icon: Globe,
        capabilities: ['control_center.marketing.read'],
      },
      {
        href: '/dashboard/analytics',
        label: 'Aquisição & Canais',
        icon: Megaphone,
        capabilities: ['control_center.marketing.read'],
      },
      {
        href: '/dashboard/perfil-clientes',
        label: 'Perfil de Clientes',
        icon: Target,
        capabilities: ['control_center.marketing.read'],
      },
      {
        href: '/dashboard/campanhas',
        label: 'Campanhas & Experimentos',
        icon: FlaskConical,
        capabilities: ['control_center.marketing.read'],
      },
      {
        href: '/dashboard/calendario',
        label: 'Calendário editorial',
        icon: CalendarDays,
        capabilities: ['control_center.marketing.read'],
      },
      {
        href: '/dashboard/cupons',
        label: 'Cupons de desconto',
        icon: TicketPercent,
        capabilities: ['control_center.marketing.read'],
      },
      {
        href: '/dashboard/influenciadores',
        label: 'Influenciadores',
        icon: Smartphone,
        capabilities: ['control_center.marketing.read'],
      },
    ],
  },
  {
    label: 'Financeiro',
    items: [
      {
        href: '/dashboard/financeiro',
        label: 'Receita & Assinaturas',
        icon: Landmark,
        capabilities: ['control_center.finance.read'],
      },
      {
        href: '/dashboard/projecao',
        label: 'Resultado & Projeção',
        icon: Calculator,
        capabilities: ['control_center.finance.read'],
      },
      {
        href: '/dashboard/socios',
        label: 'Sócios',
        icon: Handshake,
        capabilities: ['control_center.partners.read'],
      },
    ],
  },
  {
    label: 'Sistema',
    items: [
      {
        href: '/dashboard/sistema',
        label: 'Saúde & Disponibilidade',
        icon: ServerCog,
        capabilities: ['control_center.system.read'],
      },
      {
        href: '/dashboard/sistema/filas',
        label: 'Filas & Jobs',
        icon: Layers,
        capabilities: ['control_center.system.read'],
      },
      {
        href: '/dashboard/sistema/cicd',
        label: 'CI/CD & Versões',
        icon: Rocket,
        capabilities: ['control_center.system.read'],
      },
      {
        href: '/dashboard/compliance',
        label: 'Compliance & Privacidade',
        icon: LockKeyhole,
        capabilities: ['control_center.compliance.read', 'control_center.audit.read'],
      },
      {
        href: '/dashboard/sistema/auditoria',
        label: 'Auditoria',
        icon: ScrollText,
        capabilities: ['control_center.audit.read'],
      },
      {
        href: '/dashboard/sistema/integracao',
        label: 'Integrações & Chaves',
        icon: Cable,
        capabilities: ['control_center.system.read'],
      },
      {
        href: '/dashboard/sistema/comportamento',
        label: 'Comportamento da IA',
        icon: SlidersHorizontal,
        capabilities: ['control_center.system.read'],
      },
      {
        href: '/dashboard/sistema/qualidade',
        label: 'Qualidade da IA',
        icon: Gauge,
        capabilities: ['control_center.system.read'],
      },
      {
        href: '/dashboard/sistema/scripts',
        label: 'Scripts',
        icon: Terminal,
        capabilities: ['control_center.system.operate'],
      },
      {
        href: '/dashboard/administracao',
        label: 'Administração',
        icon: Settings,
        capabilities: ['control_center.staff.manage'],
      },
    ],
  },
];

const NAVIGATION: readonly DashboardNavigationItem[] = PILLARS.flatMap((pillar) => pillar.items);

function isAllowed(
  item: DashboardNavigationItem,
  capabilities: readonly DashboardCapability[],
): boolean {
  return !item.capabilities || hasAllCapabilities(capabilities, ...item.capabilities);
}

export function navigationFor(
  capabilities: readonly DashboardCapability[],
): DashboardNavigationItem[] {
  return NAVIGATION.filter((item) => isAllowed(item, capabilities));
}

export function navigationGroupsFor(capabilities: readonly DashboardCapability[]) {
  return PILLARS.map((pillar) => ({
    label: pillar.label,
    items: pillar.items.filter((item) => isAllowed(item, capabilities)),
  })).filter((pillar) => pillar.items.length > 0);
}

export function paletteItemsFor(capabilities: readonly DashboardCapability[]): PaletteItem[] {
  return navigationGroupsFor(capabilities).flatMap((group) =>
    group.items.flatMap((item) =>
      item.href
        ? [{ href: item.href, label: item.label, group: group.label ?? 'Geral', icon: item.icon }]
        : [],
    ),
  );
}

function useShortcutLabel(): string {
  const [label, setLabel] = useState('⌘ K');
  useEffect(() => {
    const platform =
      (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData
        ?.platform ?? navigator.platform;
    if (!/mac|iphone|ipad/i.test(platform)) setLabel('Ctrl K');
  }, []);
  return label;
}

function SidebarSearch({ collapsed, onSearch }: { collapsed: boolean; onSearch: () => void }) {
  const shortcut = useShortcutLabel();
  return (
    <button
      type="button"
      onClick={onSearch}
      aria-label={collapsed ? 'Buscar tela' : undefined}
      aria-keyshortcuts="Meta+K Control+K"
      title={collapsed ? `Buscar tela (${shortcut})` : undefined}
      className={cn(
        'flex h-10 w-full items-center gap-2.5 rounded-xl border border-[var(--petroleo-borda)]/60 bg-[var(--petroleo-superficie)]/60 px-3 text-label text-[var(--nevoa-suave)] transition-colors hover:bg-[var(--petroleo-superficie)] hover:text-nevoa focus-visible:ring-[3px] focus-visible:ring-verde-pulso focus-visible:outline-none',
        collapsed && 'justify-center px-0',
      )}
    >
      <Search aria-hidden="true" className="size-4 shrink-0" />
      {collapsed ? null : (
        <>
          <span className="flex-1 text-left">Buscar…</span>
          <kbd className="rounded-md border border-[var(--petroleo-borda)] px-1.5 py-0.5 font-mono text-[0.625rem] text-[var(--nevoa-suave)]">
            {shortcut}
          </kbd>
        </>
      )}
    </button>
  );
}

function isCurrent(pathname: string, href: string): boolean {
  return href === '/dashboard' ? pathname === href : pathname.startsWith(href);
}

function activeItemFor(pathname: string): DashboardNavigationItem | undefined {
  return NAVIGATION.filter(
    (item): item is DashboardNavigationItem & { href: string } => item.href !== undefined,
  )
    .sort((a, b) => b.href.length - a.href.length)
    .find((item) => isCurrent(pathname, item.href));
}

function activeGroupFor(pathname: string): string | null {
  const active = activeItemFor(pathname);
  if (!active) return null;
  const pillar = PILLARS.find((p) => p.items.some((item) => item.label === active.label));
  return pillar?.label ?? null;
}

function DashboardNavigation({
  capabilities,
  collapsed,
  onNavigate,
}: {
  capabilities: readonly DashboardCapability[];
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const { queue, alerts } = useExceptionsSummary();
  const activeGroup = activeGroupFor(pathname);
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(
    () => new Set(activeGroup ? [activeGroup] : []),
  );
  useEffect(() => {
    if (activeGroup) setOpenGroups((prev) => new Set(prev).add(activeGroup));
  }, [activeGroup]);
  const toggleGroup = useCallback((label: string) => {
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  }, []);

  return (
    <div className="grid gap-1">
      {navigationGroupsFor(capabilities).map((group, index) => {
        const groupLabel = group.label;
        const isOpen = !groupLabel || collapsed || openGroups.has(groupLabel);
        return (
          <div key={groupLabel ?? 'principal'}>
            {groupLabel ? (
              collapsed ? (
                <hr
                  aria-hidden="true"
                  className="mx-2 my-3 border-t border-[var(--petroleo-borda)]/40"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => toggleGroup(groupLabel)}
                  aria-expanded={isOpen}
                  className={cn(
                    'flex w-full items-center justify-between rounded-md px-3 py-1.5 text-[0.6875rem] font-semibold tracking-[0.14em] uppercase text-[var(--nevoa-suave)] transition-colors hover:text-nevoa focus-visible:ring-[3px] focus-visible:ring-verde-pulso focus-visible:outline-none',
                    index > 0 && 'mt-4',
                  )}
                >
                  {groupLabel}
                  <ChevronDown
                    aria-hidden="true"
                    className={cn('size-3.5 shrink-0 transition-transform', isOpen && 'rotate-180')}
                  />
                </button>
              )
            ) : null}
            {isOpen ? (
              <ul className={cn('grid gap-1.5', groupLabel && !collapsed && 'mt-1')}>
                {group.items.map(({ href, label, icon: Icon, soon, badge }) => {
                  if (!href) {
                    return (
                      <li key={label}>
                        <div
                          className={cn(
                            'flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-label text-[var(--nevoa-suave)]/70',
                            collapsed && 'justify-center px-0',
                          )}
                        >
                          <Icon aria-hidden="true" className="size-5 shrink-0" />
                          <span className={collapsed ? 'sr-only' : undefined}>{label}</span>
                          <span
                            className={cn(
                              'ml-auto rounded-full border border-[var(--petroleo-borda)] px-2 py-0.5 text-[0.625rem] font-semibold whitespace-nowrap',
                              collapsed && 'sr-only',
                            )}
                          >
                            Em breve · {soon}
                          </span>
                        </div>
                      </li>
                    );
                  }
                  const current = activeItemFor(pathname)?.href === href;
                  const unreadCount =
                    badge === 'queue' ? queue.open : badge === 'alerts' ? alerts.open : 0;
                  const accessibleLabel =
                    unreadCount > 0
                      ? `${label}, ${unreadCount} caso${unreadCount === 1 ? '' : 's'}`
                      : label;
                  return (
                    <li key={href}>
                      <Link
                        href={href}
                        aria-current={current ? 'page' : undefined}
                        aria-label={accessibleLabel}
                        title={
                          collapsed && unreadCount > 0
                            ? `${label} · ${unreadCount} caso${unreadCount === 1 ? '' : 's'}`
                            : undefined
                        }
                        onClick={() => {
                          if (
                            typeof window !== 'undefined' &&
                            !href.includes('#') &&
                            window.location.pathname === href &&
                            window.location.hash
                          ) {
                            window.history.replaceState(window.history.state, '', href);
                          }
                          onNavigate?.();
                        }}
                        className={cn(
                          'flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-label font-medium transition-colors focus-visible:ring-[3px] focus-visible:ring-verde-pulso focus-visible:outline-none',
                          collapsed && 'justify-center px-0',
                          current
                            ? 'bg-[var(--petroleo-superficie)] font-semibold text-verde-pulso'
                            : 'text-[var(--nevoa-suave)] hover:bg-[var(--petroleo-superficie)] hover:text-nevoa',
                        )}
                      >
                        <span className="relative shrink-0">
                          <Icon aria-hidden="true" className="size-5" />
                          {collapsed && unreadCount > 0 ? (
                            <span
                              aria-hidden="true"
                              className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-nevoa ring-2 ring-petroleo"
                            />
                          ) : null}
                        </span>
                        <span className={collapsed ? 'sr-only' : undefined}>{label}</span>
                        {unreadCount > 0 && !collapsed ? (
                          <span
                            aria-hidden="true"
                            className="ml-auto rounded-full border border-[var(--petroleo-borda)] px-2 py-0.5 text-[0.625rem] font-semibold tabular-nums text-nevoa"
                          >
                            {unreadCount > 99 ? '99+' : unreadCount}
                          </span>
                        ) : soon && !collapsed ? (
                          <span className="ml-auto rounded-full border border-[var(--petroleo-borda)] px-2 py-0.5 text-[0.625rem] font-semibold whitespace-nowrap">
                            Em breve · {soon}
                          </span>
                        ) : current && !collapsed ? (
                          <span
                            aria-hidden="true"
                            className="ml-auto size-1.5 rounded-full bg-verde-pulso"
                          />
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function PulsoMark({ className }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/movivo-symbol.svg"
      alt="MOVIVO"
      className={cn('h-9 w-auto shrink-0', className)}
    />
  );
}

function SidebarBody({
  capabilities,
  collapsed,
  onToggleCollapse,
  onNavigate,
  onSearch,
}: {
  capabilities: readonly DashboardCapability[];
  collapsed: boolean;
  onToggleCollapse?: () => void;
  onNavigate?: () => void;
  onSearch: () => void;
}) {
  return (
    <>
      <div
        className={cn(
          'flex h-16 shrink-0 items-center justify-center gap-3 border-b border-[var(--petroleo-borda)]/40 p-4',
          collapsed && 'px-0',
        )}
      >
        {collapsed ? (
          <PulsoMark />
        ) : (
          <Image
            src="/brand/movivo-logo-horizontal.svg"
            alt="MOVIVO"
            width={176}
            height={46}
            unoptimized
            className="h-auto w-36"
          />
        )}
      </div>
      <div className={cn('shrink-0 px-3 pt-4', collapsed && 'px-2')}>
        <SidebarSearch collapsed={collapsed} onSearch={onSearch} />
      </div>
      <nav
        aria-label="Setores do Control Center"
        className="sidebar-scrollbar flex-1 overflow-y-auto px-3 pt-3 pb-4"
      >
        <DashboardNavigation
          capabilities={capabilities}
          collapsed={collapsed}
          onNavigate={onNavigate}
        />
      </nav>
      <div className="mt-auto border-t border-[var(--petroleo-borda)]/40 p-3">
        {onToggleCollapse ? (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-pressed={collapsed}
            aria-label={collapsed ? 'Expandir menu lateral' : 'Recolher menu lateral'}
            className={cn(
              'mt-1 flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-label font-medium text-[var(--nevoa-suave)] transition-colors hover:bg-[var(--petroleo-superficie)] hover:text-nevoa focus-visible:ring-[3px] focus-visible:ring-verde-pulso focus-visible:outline-none',
              collapsed && 'justify-center px-0',
            )}
          >
            {collapsed ? (
              <PanelLeftOpen aria-hidden="true" className="size-5 shrink-0" />
            ) : (
              <PanelLeftClose aria-hidden="true" className="size-5 shrink-0" />
            )}
            {collapsed ? null : 'Recolher'}
          </button>
        ) : null}
      </div>
    </>
  );
}

const COLLAPSE_KEY = 'movivo.sidebar.collapsed';

function useCollapsedSidebar() {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(COLLAPSE_KEY) === '1');
    } catch {}
  }, []);

  const toggle = useCallback(() => {
    setCollapsed((previous) => {
      try {
        window.localStorage.setItem(COLLAPSE_KEY, previous ? '0' : '1');
      } catch {}
      return !previous;
    });
  }, []);

  return { collapsed, toggle };
}

function MobileDrawer({
  capabilities,
  open,
  onClose,
  onSearch,
}: {
  capabilities: readonly DashboardCapability[];
  open: boolean;
  onClose: () => void;
  onSearch: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>('a, button')?.focus();
  }, [open]);

  function trapFocus(event: React.KeyboardEvent) {
    if (event.key === 'Escape') {
      onClose();
      return;
    }
    if (event.key !== 'Tab' || !panel.current) return;
    const focusable = panel.current.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled])',
    );
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !panel.current.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  if (!open) return null;

  return (
    <div className="md:hidden">
      <button
        type="button"
        aria-label="Fechar menu"
        onClick={onClose}
        className="fixed inset-0 z-30 bg-petroleo/60"
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Setores do Control Center"
        onKeyDown={trapFocus}
        className="fixed inset-y-0 left-0 z-40 flex w-[min(85vw,17rem)] flex-col bg-petroleo text-nevoa transition-transform duration-200 ease-out"
      >
        <div className="flex justify-end p-2">
          <button
            type="button"
            aria-label="Fechar menu"
            onClick={onClose}
            className="flex size-11 items-center justify-center rounded-lg text-[var(--nevoa-suave)] hover:bg-[var(--petroleo-superficie)] hover:text-nevoa focus-visible:ring-[3px] focus-visible:ring-verde-pulso focus-visible:outline-none"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
        <SidebarBody
          capabilities={capabilities}
          collapsed={false}
          onNavigate={onClose}
          onSearch={() => {
            onClose();
            onSearch();
          }}
        />
      </div>
    </div>
  );
}

export function DashboardShell({
  role,
  capabilities,
  name,
  avatarUrl,
  children,
}: {
  role: DashboardRole;
  capabilities: readonly DashboardCapability[];
  name: string | null;
  avatarUrl: string | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { collapsed, toggle } = useCollapsedSidebar();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const active = activeItemFor(pathname);
  const ActiveIcon = active?.icon;
  const fixedViewport = pathname === '/dashboard/conversas';

  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    menuButton.current?.focus();
  }, []);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  usePaletteShortcut(openPalette);
  const paletteItems = useMemo(() => paletteItemsFor(capabilities), [capabilities]);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  const hasExceptions = hasAllCapabilities(capabilities, 'control_center.exceptions.read');

  const shell = (
    <div
      className={cn(
        'dashboard-theme bg-background',
        fixedViewport ? 'relative flex h-dvh flex-col overflow-hidden' : 'min-h-dvh',
      )}
    >
      <a
        href="#conteudo-dashboard"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-card focus:px-4 focus:py-2 focus:ring-[3px] focus:ring-ring"
      >
        Pular para o conteúdo
      </a>

      <div className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--petroleo-borda)]/40 bg-petroleo px-3 md:hidden">
        <button
          type="button"
          ref={menuButton}
          aria-label="Abrir menu"
          aria-expanded={drawerOpen}
          onClick={() => setDrawerOpen(true)}
          className="flex size-11 items-center justify-center rounded-lg text-nevoa hover:bg-[var(--petroleo-superficie)] focus-visible:ring-[3px] focus-visible:ring-verde-pulso focus-visible:outline-none"
        >
          <Menu aria-hidden="true" className="size-5" />
        </button>
        <PulsoMark className="h-8 w-auto" />
        <span aria-hidden="true" className="size-11" />
      </div>
      <MobileDrawer
        capabilities={capabilities}
        open={drawerOpen}
        onClose={closeDrawer}
        onSearch={openPalette}
      />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} items={paletteItems} />

      <aside
        className={cn(
          'hidden border-r border-[var(--petroleo-borda)]/40 bg-petroleo text-nevoa transition-[width] duration-200 md:fixed md:inset-y-0 md:left-0 md:z-30 md:flex md:h-dvh md:flex-col',
          collapsed ? 'md:w-18' : 'md:w-68',
        )}
      >
        <SidebarBody
          capabilities={capabilities}
          collapsed={collapsed}
          onToggleCollapse={toggle}
          onSearch={openPalette}
        />
      </aside>

      <div
        className={cn(
          'flex min-w-0 flex-col transition-[margin] duration-200',
          fixedViewport && 'min-h-0 flex-1',
          collapsed ? 'md:ml-18' : 'md:ml-68',
        )}
      >
        <header className="sticky top-14 z-20 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border bg-background/80 px-4 backdrop-blur md:top-0 lg:px-8">
          <div className="flex min-w-0 items-center gap-2">
            {ActiveIcon ? (
              <ActiveIcon aria-hidden="true" className="size-5 text-verde-pulso" />
            ) : null}
            <p className="truncate text-h3 font-bold text-foreground">
              {active?.label ?? 'Control Center'}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {hasExceptions ? <NotificationsBell /> : null}
            <AvatarMenu role={role} name={name} avatarUrl={avatarUrl} />
            <LogoutButton />
          </div>
        </header>
        <main
          id="conteudo-dashboard"
          className={cn(
            'min-w-0 flex-1 px-4 sm:px-6 lg:px-8',
            fixedViewport ? 'flex min-h-0 flex-col overflow-y-auto py-4' : 'py-6',
          )}
        >
          {children}
        </main>
      </div>
    </div>
  );
  return hasExceptions ? <ExceptionsSummaryProvider>{shell}</ExceptionsSummaryProvider> : shell;
}
