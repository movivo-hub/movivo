import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { IdeaChatDetailResponse, IdeaChatSummary } from '@movivo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  listIdeaChats: vi.fn(),
  getIdeaChat: vi.fn(),
  createIdeaChat: vi.fn(),
  sendIdeaMessage: vi.fn(),
  updateIdeaChat: vi.fn(),
  deleteIdeaChat: vi.fn(),
  saveChatIdea: vi.fn(),
  getConnectorInfo: vi.fn(),
  revokeConnector: vi.fn(),
}));
vi.mock('@/lib/idea-assistant-api', () => api);

import { IdeaAssistant } from './idea-assistant';

const meta = {
  generatedAt: '2026-11-30T15:00:00.000Z',
  timezone: 'America/Sao_Paulo' as const,
  dataQuality: [],
};
const CHAT = '33333333-3333-4333-8333-333333333333';
const MSG = '44444444-4444-4444-8444-444444444444';
const POST = '55555555-5555-4555-8555-555555555555';
const GRANT = '66666666-6666-4666-8666-666666666666';

const summary = (over: Partial<IdeaChatSummary> = {}): IdeaChatSummary => ({
  id: CHAT,
  title: 'Ideias de dezembro',
  channel: 'PANEL',
  clientName: null,
  archived: false,
  ideasCount: 1,
  savedCount: 0,
  lastMessageAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  createdByName: 'Rodrigo',
  ...over,
});

function detail(chat: IdeaChatSummary, saved = false): IdeaChatDetailResponse {
  return {
    data: {
      chat,
      messages: [
        {
          id: '77777777-7777-4777-8777-777777777777',
          role: 'USER',
          content: 'Ideias de vídeo?',
          ideas: [],
          model: null,
          failed: false,
          createdAt: meta.generatedAt,
        },
        {
          id: MSG,
          role: 'ASSISTANT',
          content: 'Aqui vão algumas.',
          ideas: [
            {
              title: 'Treino de 20 minutos',
              angle: 'Para quem viaja',
              format: 'VIDEO_CURTO',
              pillar: 'EDUCACAO',
              savedPostId: saved ? POST : null,
            },
          ],
          model: 'gemini-3.8-flash',
          failed: false,
          createdAt: meta.generatedAt,
        },
      ],
    },
    meta,
  };
}

function list(chats: IdeaChatSummary[], geminiReady = true) {
  return { data: { chats, geminiReady, geminiModel: 'gemini-3.8-flash' }, meta };
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  window.localStorage.clear();
  api.listIdeaChats.mockResolvedValue(
    list([
      summary(),
      summary({ id: GRANT, title: 'Claude · 30/11', channel: 'CONNECTOR', clientName: 'Claude' }),
    ]),
  );
  api.getIdeaChat.mockResolvedValue(detail(summary()));
  api.getConnectorInfo.mockResolvedValue({
    data: {
      mcpUrl: 'https://api.movivo.test/api/v1/mcp',
      grants: [
        {
          id: GRANT,
          clientName: 'Claude',
          staffName: 'Rodrigo',
          isMine: true,
          createdAt: meta.generatedAt,
          lastUsedAt: null,
        },
      ],
    },
    meta,
  });
});

describe('Assistente de ideias', () => {
  it('modo Gemini: lista só as conversas do painel, abre e salva uma ideia no banco', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    api.saveChatIdea.mockResolvedValue({
      data: { message: 'Ideia salva no banco de ideias.', postId: POST },
      meta,
    });
    render(<IdeaAssistant canWrite onSaved={onSaved} />);

    const conversations = await screen.findByRole('complementary', { name: 'Conversas' });
    expect(within(conversations).getByText('Ideias de dezembro')).toBeVisible();
    expect(within(conversations).queryByText('Claude · 30/11')).toBeNull();

    await user.click(within(conversations).getByText('Ideias de dezembro'));
    expect(await screen.findByText('Treino de 20 minutos')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Banco de ideias' }));

    await waitFor(() => expect(api.saveChatIdea).toHaveBeenCalledWith(CHAT, MSG, 0, 'IDEA'));
    expect(await screen.findByText('Salva no calendário')).toBeVisible();
    expect(onSaved).toHaveBeenCalled();
  });

  it('envia mensagem com Enter e mostra a resposta', async () => {
    const user = userEvent.setup();
    api.sendIdeaMessage.mockResolvedValue(detail(summary(), true));
    render(<IdeaAssistant canWrite onSaved={vi.fn()} />);
    await user.click(await screen.findByText('Ideias de dezembro'));
    const box = await screen.findByLabelText('Mensagem para o assistente');
    await user.type(box, 'Mais ideias{Enter}');
    await waitFor(() => expect(api.sendIdeaMessage).toHaveBeenCalledWith(CHAT, 'Mais ideias'));
  });

  it('arquivar e excluir (com confirmação)', async () => {
    const user = userEvent.setup();
    api.updateIdeaChat.mockResolvedValue(detail(summary({ archived: true })));
    api.deleteIdeaChat.mockResolvedValue({ data: { message: 'Conversa excluída.' }, meta });
    render(<IdeaAssistant canWrite onSaved={vi.fn()} />);
    await user.click(await screen.findByText('Ideias de dezembro'));

    await user.click(await screen.findByRole('button', { name: 'Arquivar conversa' }));
    expect(api.updateIdeaChat).toHaveBeenCalledWith(CHAT, { archived: true });

    await user.click(screen.getByRole('button', { name: 'Excluir conversa' }));
    expect(api.deleteIdeaChat).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog', { name: 'Excluir conversa?' });
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    await waitFor(() => expect(api.deleteIdeaChat).toHaveBeenCalledWith(CHAT));
    expect(await screen.findByText('Conversa excluída.')).toBeVisible();
  });

  it('seletor no conector: mostra o endereço, as conexões e lembra a escolha', async () => {
    const user = userEvent.setup();
    api.revokeConnector.mockResolvedValue({ data: { message: 'ok' }, meta });
    render(<IdeaAssistant canWrite onSaved={vi.fn()} />);
    await user.click(await screen.findByRole('tab', { name: 'Claude ou ChatGPT' }));

    expect(await screen.findByText('https://api.movivo.test/api/v1/mcp')).toBeVisible();
    expect(screen.getByText('Claude · 30/11')).toBeVisible();
    expect(window.localStorage.getItem('movivo.ideas.mode')).toBe('CONNECTOR');
    await user.click(screen.getByRole('button', { name: /Desconectar/ }));
    await waitFor(() => expect(api.revokeConnector).toHaveBeenCalledWith(GRANT));
  });

  it('sem chave do Gemini avisa onde configurar e não deixa abrir conversa', async () => {
    api.listIdeaChats.mockResolvedValue(list([], false));
    render(<IdeaAssistant canWrite onSaved={vi.fn()} />);
    expect(await screen.findByText('O Gemini ainda não está configurado')).toBeVisible();
    expect(screen.getByRole('button', { name: /Nova/ })).toBeDisabled();
  });
});
