import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExceptionListItem, ExceptionsSummary } from '@movivo/shared';

import type * as ControlCenterApi from '@/lib/control-center-api';

const { getExceptionsSummary, getExceptions, markNotificationsRead } = vi.hoisted(() => ({
  getExceptionsSummary: vi.fn(),
  getExceptions: vi.fn(),
  markNotificationsRead: vi.fn(),
}));
vi.mock('@/lib/control-center-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ControlCenterApi>()),
  getExceptionsSummary,
  getExceptions,
  markNotificationsRead,
}));

import { ExceptionsSummaryProvider } from './exceptions-summary';
import { NotificationsBell } from './notifications-bell';

const READ_AT = '2026-11-28T10:00:00.000Z';

const summary = (over: Partial<ExceptionsSummary> = {}): ExceptionsSummary => ({
  open: 3,
  urgent: 1,
  queue: { open: 1, urgent: 0 },
  alerts: { open: 2, urgent: 1 },
  unread: 2,
  readAt: READ_AT,
  ...over,
});

const item = (over: Partial<ExceptionListItem>): ExceptionListItem => ({
  id: '11111111-1111-4111-8111-111111111111',
  kind: 'PROTOCOL_REVIEW',
  priority: 'NORMAL',
  status: 'OPEN',
  domain: 'TRAINING',
  summary: 'Protocolo gerado pela IA aguardando revisão.',
  createdAt: '2026-11-28T12:00:00.000Z',
  assignedStaffId: null,
  reviewUrgency: 'OPTIONAL',
  autoReleaseAt: null,
  studentId: '22222222-2222-4222-8222-222222222222',
  studentName: 'Ana Souza',
  canResolve: true,
  actionType: 'PUBLISH_TRAINING_PLAN',
  ...over,
});

const QUEUE = [item({})];
const ALERTS = [
  item({
    id: '33333333-3333-4333-8333-333333333333',
    kind: 'SAFETY',
    priority: 'URGENT',
    domain: 'MEDICAL',
    reviewUrgency: null,
    actionType: null,
    studentName: 'Bruno Lima',
    summary: 'Sinal de segurança: CHEST_PAIN (EMERGENCY). dor no peito',
    createdAt: '2026-11-28T11:00:00.000Z',
  }),
  item({
    id: '44444444-4444-4444-8444-444444444444',
    kind: 'STUDENT_REVIEW_REQUEST',
    reviewUrgency: null,
    actionType: null,
    studentName: 'Carla Dias',
    summary: 'O aluno pediu revisão humana pelo WhatsApp.',
    createdAt: '2026-11-27T09:00:00.000Z',
  }),
];

beforeEach(() => {
  getExceptionsSummary.mockReset().mockResolvedValue(summary());
  getExceptions
    .mockReset()
    .mockImplementation((_status: unknown, scope: string) =>
      Promise.resolve(scope === 'QUEUE' ? QUEUE : ALERTS),
    );
  markNotificationsRead
    .mockReset()
    .mockResolvedValue(summary({ unread: 0, readAt: new Date().toISOString() }));
});

function renderBell() {
  render(
    <ExceptionsSummaryProvider>
      <NotificationsBell />
    </ExceptionsSummaryProvider>,
  );
}

describe('NotificationsBell', () => {
  it('o número do sino é o de não lidas; abre o painel dividido em Fila e Alertas', async () => {
    const user = userEvent.setup();
    renderBell();
    const bell = await screen.findByRole('button', { name: 'Notificações, 2 novas' });
    await user.click(bell);

    const panel = await screen.findByRole('dialog', { name: 'Notificações' });
    const queue = within(panel).getByRole('region', { name: /Fila do Profissional/ });
    expect(await within(queue).findByText('Protocolo de treino de Ana Souza')).toBeVisible();
    expect(within(queue).getByRole('link', { name: 'Ver fila' })).toHaveAttribute(
      'href',
      '/dashboard/fila',
    );

    const alerts = within(panel).getByRole('region', { name: /Alertas/ });
    expect(within(alerts).getByText('Sinal de segurança · Bruno Lima')).toBeVisible();
    expect(alerts.textContent).toContain('Dor no peito (emergência)');
    expect(alerts.textContent).not.toMatch(/CHEST_PAIN/);
    expect(within(alerts).getByText('Sinal de segurança · Bruno Lima').textContent).toMatch(
      /^Nova: /,
    );
    expect(within(alerts).queryByText('Aluno pediu revisão · Carla Dias')).toBeNull();
  });

  it('"Marcar todas como lidas" tira o número do sino', async () => {
    const user = userEvent.setup();
    renderBell();
    await user.click(await screen.findByRole('button', { name: 'Notificações, 2 novas' }));
    const panel = await screen.findByRole('dialog', { name: 'Notificações' });
    await user.click(within(panel).getByRole('button', { name: 'Marcar todas como lidas' }));

    expect(markNotificationsRead).toHaveBeenCalledOnce();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Notificações, nenhuma nova' })).toBeVisible(),
    );
    expect(within(panel).getByText('Tudo lido')).toBeVisible();
    expect(within(panel).getByRole('button', { name: 'Marcar todas como lidas' })).toBeDisabled();
    expect(within(panel).getByText('Nenhuma notificação nova')).toBeVisible();
    expect(within(panel).queryByText('Protocolo de treino de Ana Souza')).toBeNull();
    expect(within(panel).queryByText('Sinal de segurança · Bruno Lima')).toBeNull();
    expect(within(panel).getByRole('link', { name: 'Ver fila' })).toHaveAttribute(
      'href',
      '/dashboard/fila',
    );
    expect(within(panel).getByRole('link', { name: 'Ver alertas' })).toHaveAttribute(
      'href',
      '/dashboard/alertas',
    );
  });

  it('se só uma seção tem novidade, a outra diz que não há nada novo', async () => {
    getExceptions.mockImplementation((_status: unknown, scope: string) =>
      Promise.resolve(scope === 'QUEUE' ? [] : ALERTS),
    );
    const user = userEvent.setup();
    renderBell();
    await user.click(await screen.findByRole('button', { name: 'Notificações, 2 novas' }));
    const panel = await screen.findByRole('dialog', { name: 'Notificações' });
    const queue = await within(panel).findByRole('region', { name: /Fila do Profissional/ });
    expect(within(queue).getByText('Nada novo na fila.')).toBeVisible();
  });

  it('fecha com Esc e devolve o foco ao sino', async () => {
    const user = userEvent.setup();
    renderBell();
    const bell = await screen.findByRole('button', { name: 'Notificações, 2 novas' });
    await user.click(bell);
    await screen.findByRole('dialog', { name: 'Notificações' });
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(bell).toHaveFocus();
  });
});
