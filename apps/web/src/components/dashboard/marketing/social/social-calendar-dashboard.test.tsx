import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SocialCalendarResponse, SocialPost } from '@movivo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getSocialCalendar: vi.fn(),
  createSocialPost: vi.fn(),
  updateSocialPost: vi.fn(),
  setSocialPostStatus: vi.fn(),
  deleteSocialPost: vi.fn(),
  updateBrandProfile: vi.fn(),
  createSocialNetwork: vi.fn(),
  archiveSocialNetwork: vi.fn(),
  saveSocialMetric: vi.fn(),
  deleteSocialMedia: vi.fn(),
  suggestSocial: vi.fn(),
  uploadSocialMedia: vi.fn(),
  socialMediaUrl: (id: string) => `/api/dashboard/control/marketing/social/media/${id}/file`,
}));
vi.mock('@/lib/social-api', () => api);

import { SocialCalendarDashboard } from './social-calendar-dashboard';

const post = (over: Partial<SocialPost>): SocialPost => ({
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Erros no agachamento',
  networks: ['INSTAGRAM', 'TIKTOK'],
  format: 'CARROSSEL',
  status: 'READY',
  pillar: 'EDUCACAO',
  scheduledAt: '2099-12-02T21:00:00.000Z',
  caption: 'Legenda',
  hashtags: '#treino',
  notes: '',
  assigneeId: null,
  assigneeName: null,
  publishedLinks: {},
  publishedAt: null,
  mediaIds: [],
  createdAt: '2099-11-01T12:00:00.000Z',
  updatedAt: '2099-11-01T12:00:00.000Z',
  ...over,
});

const response: SocialCalendarResponse = {
  data: {
    today: '2099-11-30',
    posts: [
      post({}),
      post({
        id: '22222222-2222-4222-8222-222222222222',
        title: 'Post esquecido',
        status: 'DRAFT',
        networks: ['X'],
        pillar: null,
        scheduledAt: '2099-11-01T12:00:00.000Z',
      }),
      post({
        id: '33333333-3333-4333-8333-333333333333',
        title: 'Bastidores da equipe',
        status: 'IDEA',
        networks: [],
        scheduledAt: null,
        notes: 'Mostrar o dia a dia',
      }),
    ],
    profiles: (
      [
        ['INSTAGRAM', 'Instagram', 2200],
        ['TIKTOK', 'TikTok', 4000],
        ['YOUTUBE', 'YouTube', 5000],
        ['LINKEDIN', 'LinkedIn', 3000],
        ['X', 'X (Twitter)', 280],
        ['ORKUT', 'Orkut', 1000],
      ] as const
    ).map(([network, name, captionLimit], index) => ({
      network,
      name,
      icon: network === 'ORKUT' ? ('GENERIC' as const) : network,
      captionLimit,
      handle: network === 'INSTAGRAM' ? 'movivo' : null,
      url: null,
      notes: null,
      position: index,
      archived: network === 'ORKUT',
    })),
    metrics: [
      { network: 'INSTAGRAM', month: '2099-10', followers: 100, reach: null, engagement: null },
      { network: 'INSTAGRAM', month: '2099-11', followers: 150, reach: null, engagement: null },
    ],
    media: [
      {
        id: '44444444-4444-4444-8444-444444444444',
        title: 'Logo',
        fileName: 'logo.png',
        mimeType: 'image/png',
        sizeBytes: 2048,
        uploadedByName: null,
        createdAt: '2099-11-01T12:00:00.000Z',
        usedInPosts: 0,
      },
    ],
    team: [{ id: '55555555-5555-4555-8555-555555555555', name: 'Rodrigo' }],
    aiAvailable: true,
  },
  meta: { generatedAt: '2099-11-30T12:00:00.000Z', timezone: 'America/Sao_Paulo', dataQuality: [] },
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2099-11-30T15:00:00Z'));
  for (const fn of Object.values(api)) {
    if (typeof fn === 'function' && 'mockReset' in fn) (fn as ReturnType<typeof vi.fn>).mockReset();
  }
  api.getSocialCalendar.mockResolvedValue(response);
  for (const fn of [api.createSocialPost, api.updateSocialPost, api.setSocialPostStatus]) {
    fn.mockResolvedValue({ data: { id: 'x' } });
  }
});

afterEach(() => vi.useRealTimers());

describe('SocialCalendarDashboard', () => {
  it('resume o calendário e mostra o post na agenda do mês', async () => {
    render(<SocialCalendarDashboard />);
    const summary = await screen.findByRole('region', { name: 'Resumo do calendário' });
    expect(summary).toHaveTextContent('1 atrasado(s)');
    expect(summary).toHaveTextContent('Ideias no banco1');
    const agenda = screen.getByRole('region', { name: 'Agenda, área rolável' });
    expect(within(agenda).getByText('Post esquecido')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Próximo mês' }));
    expect(screen.getByText('Dezembro de 2099')).toBeVisible();
    expect(
      within(screen.getByRole('region', { name: 'Agenda, área rolável' })).getByText(
        'Erros no agachamento',
      ),
    ).toBeVisible();
  });

  it('filtra a agenda por rede', async () => {
    render(<SocialCalendarDashboard />);
    await screen.findByRole('region', { name: 'Agenda, área rolável' });
    await userEvent.selectOptions(screen.getByLabelText('Filtrar por rede'), 'INSTAGRAM');
    expect(
      within(screen.getByRole('region', { name: 'Agenda, área rolável' })).queryByText(
        'Post esquecido',
      ),
    ).toBeNull();
  });

  it('próximas publicações trazem o atrasado e o botão de marcar publicado', async () => {
    render(<SocialCalendarDashboard canWrite />);
    const upcoming = await screen.findByRole('region', { name: 'O que vem por aí' });
    expect(within(upcoming).getByText('Atrasado')).toBeVisible();
    await userEvent.click(
      within(upcoming).getByRole('button', { name: 'Marcar Erros no agachamento como publicado' }),
    );
    const dialog = screen.getByRole('dialog');
    await userEvent.type(
      within(dialog).getByLabelText('Link no Instagram'),
      'https://instagram.com/p/abc',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Marcar como publicado' }));
    await waitFor(() =>
      expect(api.setSocialPostStatus).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111', {
        status: 'PUBLISHED',
        publishedLinks: { INSTAGRAM: 'https://instagram.com/p/abc' },
      }),
    );
  });

  it('guarda ideia rápida no banco', async () => {
    render(<SocialCalendarDashboard canWrite />);
    const ideas = await screen.findByRole('region', { name: 'Banco de ideias' });
    expect(within(ideas).getByText('Bastidores da equipe')).toBeVisible();
    await userEvent.type(within(ideas).getByLabelText('Nova ideia'), 'Mitos da corrida');
    await userEvent.click(within(ideas).getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(api.createSocialPost).toHaveBeenCalledWith({
        title: 'Mitos da corrida',
        status: 'IDEA',
      }),
    );
  });

  it('novo post: conta caracteres por rede, usa a IA e envia com fuso de Brasília', async () => {
    api.suggestSocial.mockResolvedValue({
      data: { caption: 'Legenda da IA', hashtags: ['#treino', '#forca'], ideas: [] },
    });
    render(<SocialCalendarDashboard canWrite />);
    await userEvent.click(await screen.findByRole('button', { name: 'Novo post' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Título interno'), 'Dica de mobilidade');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'X (Twitter)' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sugerir com IA' }));
    await waitFor(() =>
      expect(within(dialog).getByLabelText('Legenda ou texto do post')).toHaveValue(
        'Legenda da IA',
      ),
    );
    expect(within(dialog).getByText('X (Twitter) 13/280')).toBeVisible();
    expect(within(dialog).getByLabelText('Hashtags')).toHaveValue('#treino #forca');
    const time = within(dialog).getByRole('textbox', { name: 'Horário' });
    await userEvent.clear(time);
    await userEvent.type(time, '1830');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(api.createSocialPost).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Dica de mobilidade',
          networks: ['X'],
          caption: 'Legenda da IA',
          scheduledAt: '2099-11-30T18:30:00-03:00',
          status: 'DRAFT',
        }),
      ),
    );
  });

  it('não salva texto acima do limite do X', async () => {
    render(<SocialCalendarDashboard canWrite />);
    await userEvent.click(await screen.findByRole('button', { name: 'Novo post' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Título interno'), 'Longo');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'X (Twitter)' }));
    await userEvent.click(within(dialog).getByLabelText('Legenda ou texto do post'));
    await userEvent.paste('a'.repeat(281));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('281 de 280');
    expect(api.createSocialPost).not.toHaveBeenCalled();
  });

  it('mostra as redes com seguidores e a variação do mês', async () => {
    render(<SocialCalendarDashboard canWrite />);
    const networks = await screen.findByRole('region', { name: 'Nossas redes' });
    expect(within(networks).getByText('@movivo')).toBeVisible();
    expect(within(networks).getByText('150')).toBeVisible();
    expect(within(networks).getAllByText('Perfil não cadastrado')).toHaveLength(4);
    expect(within(networks).queryByText('Orkut')).toBeNull();
  });

  it('cadastra rede nova: rede conhecida já traz nome e limite', async () => {
    api.createSocialNetwork.mockResolvedValue({ data: { network: 'THREADS' } });
    render(<SocialCalendarDashboard canWrite />);
    const networks = await screen.findByRole('region', { name: 'Nossas redes' });
    await userEvent.click(within(networks).getByRole('button', { name: 'Nova rede' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('option', { name: 'Instagram' })).toBeNull();
    await userEvent.selectOptions(within(dialog).getByLabelText('Rede'), 'THREADS');
    expect(within(dialog).getByLabelText('Nome')).toHaveValue('Threads');
    expect(within(dialog).getByLabelText('Limite de caracteres')).toHaveValue('500');
    await userEvent.type(within(dialog).getByLabelText('@ do perfil'), 'movivo');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cadastrar rede' }));
    await waitFor(() =>
      expect(api.createSocialNetwork).toHaveBeenCalledWith({
        name: 'Threads',
        icon: 'THREADS',
        captionLimit: 500,
        handle: 'movivo',
        url: '',
        notes: '',
      }),
    );
  });

  it('cadastra rede sem logo conhecido como "Outra"', async () => {
    api.createSocialNetwork.mockResolvedValue({ data: { network: 'KWAI' } });
    render(<SocialCalendarDashboard canWrite />);
    const networks = await screen.findByRole('region', { name: 'Nossas redes' });
    await userEvent.click(within(networks).getByRole('button', { name: 'Nova rede' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Kwai');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cadastrar rede' }));
    await waitFor(() =>
      expect(api.createSocialNetwork).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Kwai', icon: 'GENERIC', captionLimit: 2200 }),
      ),
    );
  });

  it('remove rede com confirmação', async () => {
    api.archiveSocialNetwork.mockResolvedValue({ data: { network: 'X' } });
    render(<SocialCalendarDashboard canWrite />);
    await userEvent.click(await screen.findByRole('button', { name: 'Editar X (Twitter)' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remover rede' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sim, remover' }));
    await waitFor(() => expect(api.archiveSocialNetwork).toHaveBeenCalledWith('X'));
  });

  it('só leitura: sem criar, publicar, guardar ideia ou enviar mídia', async () => {
    render(<SocialCalendarDashboard />);
    await screen.findByRole('region', { name: 'Agenda, área rolável' });
    expect(screen.queryByRole('button', { name: 'Novo post' })).toBeNull();
    expect(screen.queryByRole('button', { name: /como publicado/ })).toBeNull();
    expect(screen.queryByLabelText('Nova ideia')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Enviar mídia' })).toBeNull();
  });
});
