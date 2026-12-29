import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MagicAccess } from './magic-access';

const replace = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));

type Reply = { ok: boolean; body?: unknown } | Error | Promise<never>;

const fetchMock = vi.fn();

function routes(table: Record<string, Reply | Reply[]>) {
  const queues = new Map(
    Object.entries(table).map(([key, value]) => [key, Array.isArray(value) ? [...value] : [value]]),
  );
  fetchMock.mockImplementation((url: string) => {
    const key = [...queues.keys()].find((path) => url.startsWith(path));
    const queue = key ? queues.get(key) : undefined;
    const reply = queue && queue.length > 1 ? queue.shift() : queue?.[0];
    if (!reply) return Promise.resolve({ ok: false, json: async () => ({}) });
    if (reply instanceof Promise) return reply;
    if (reply instanceof Error) return Promise.reject(reply);
    return Promise.resolve({
      ok: reply.ok,
      json: async () => {
        if (reply.body === undefined) throw new Error('sem corpo');
        return reply.body;
      },
    });
  });
}

function openWith(hash: string) {
  window.history.replaceState(null, '', `/hoje/acessar${hash}`);
}

beforeEach(() => {
  replace.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

describe('MagicAccess', () => {
  it('abre o destino pedido no link, na data pedida, e limpa o token da barra', async () => {
    routes({
      '/api/training/access/peek': { ok: true, body: { firstName: 'Ana' } },
      '/api/training/access': { ok: true, body: {} },
    });
    openWith('#token=abc&date=2026-12-05&next=/evolucao');
    render(<MagicAccess />);

    expect(await screen.findByRole('heading', { name: 'Tudo pronto, Ana.' })).toBeInTheDocument();
    expect(window.location.hash).toBe('');
    expect(screen.getByRole('list', { name: 'No seu check-in' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Abrir meu check-in/ }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/evolucao?date=2026-12-05'));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/training/access',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ token: 'abc' }) }),
    );
  });

  it('ignora destino e data fora da lista e segue sem nome quando a consulta falha', async () => {
    routes({
      '/api/training/access/peek': new Error('rede'),
      '/api/training/access': { ok: true, body: {} },
    });
    openWith('#token=abc&date=amanha&next=/dashboard');
    render(<MagicAccess />);

    fireEvent.click(screen.getByRole('button', { name: /Abrir meu check-in/ }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/hoje'));
    expect(screen.getByRole('heading', { name: 'Tudo pronto.' })).toBeInTheDocument();
  });

  it('sem token, entra direto quando já existe sessão ativa', async () => {
    routes({ '/api/training/day': { ok: true, body: {} } });
    openWith('');
    render(<MagicAccess />);

    fireEvent.click(screen.getByRole('button', { name: /Abrir meu check-in/ }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/hoje'));
  });

  it('sem token e sem sessão, avisa que o link veio incompleto', async () => {
    routes({ '/api/training/day': { ok: false, body: {} } });
    openWith('');
    render(<MagicAccess />);

    fireEvent.click(screen.getByRole('button', { name: /Abrir meu check-in/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Link incompleto');
    expect(screen.queryByRole('button', { name: /novo link/ })).not.toBeInTheDocument();
  });

  it('link já usado mas sessão ativa no aparelho: entra mesmo assim', async () => {
    routes({
      '/api/training/access/peek': { ok: true, body: {} },
      '/api/training/access': { ok: false, body: { message: 'Link usado.' } },
      '/api/training/day': { ok: true, body: {} },
    });
    openWith('#token=abc');
    render(<MagicAccess />);

    fireEvent.click(screen.getByRole('button', { name: /Abrir meu check-in/ }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/hoje'));
  });

  it('link recusado mostra o motivo e permite pedir um novo link', async () => {
    let release: (value: unknown) => void = () => {};
    routes({
      '/api/training/access/peek': { ok: true, body: { firstName: null } },
      '/api/training/access/resend': [
        new Promise<never>((resolve) => {
          release = resolve as never;
        }),
        { ok: true, body: { status: 'THROTTLED' } },
        { ok: false },
        new Error('rede'),
      ],
      '/api/training/access': [
        { ok: false, body: { message: 'Este link expirou.' } },
        { ok: false },
      ],
      '/api/training/day': { ok: false, body: {} },
    });
    openWith('#token=abc');
    render(<MagicAccess />);

    fireEvent.click(screen.getByRole('button', { name: /Abrir meu check-in/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Este link expirou.');

    fireEvent.click(screen.getByRole('button', { name: 'Receber novo link no WhatsApp' }));
    expect(await screen.findByRole('button', { name: 'Enviando...' })).toBeDisabled();
    release({ ok: true, json: async () => ({ status: 'SENT' }) });
    expect(await screen.findByRole('status')).toHaveTextContent('Enviamos um novo link');

    fireEvent.click(screen.getByRole('button', { name: 'Receber novo link no WhatsApp' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('já pediu'));

    fireEvent.click(screen.getByRole('button', { name: 'Receber novo link no WhatsApp' }));
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('Não foi possível enviar'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Receber novo link no WhatsApp' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Receber novo link no WhatsApp' })).toBeEnabled(),
    );
    expect(screen.getByRole('status')).toHaveTextContent('Não foi possível enviar');

    fireEvent.click(screen.getByRole('button', { name: /Abrir meu check-in/ }));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível abrir este link.'),
    );
  });

  it.each([
    [undefined, '#token=abc&next=/alimentacao', '/alimentacao'],
    ['/check-in' as const, '#token=abc', '/check-in'],
    ['/reavaliacao' as const, '#token=abc', '/reavaliacao'],
  ])('o novo link leva para a mesma página do link vencido (%s)', async (fixed, hash, next) => {
    routes({
      '/api/training/access/peek': { ok: true, body: {} },
      '/api/training/access/resend': { ok: true, body: { status: 'SENT' } },
      '/api/training/access': { ok: false, body: { message: 'Este link expirou.' } },
      '/api/training/day': { ok: false, body: {} },
    });
    openWith(hash);
    render(<MagicAccess fixedNext={fixed} />);

    fireEvent.click(screen.getAllByRole('button')[0] as HTMLElement);
    fireEvent.click(await screen.findByRole('button', { name: 'Receber novo link no WhatsApp' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Enviamos um novo link');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/training/access/resend',
      expect.objectContaining({ body: JSON.stringify({ token: 'abc', next }) }),
    );
  });

  it('mostra que está abrindo enquanto valida o link', async () => {
    routes({
      '/api/training/access/peek': { ok: true, body: {} },
      '/api/training/access': new Promise<never>(() => {}),
    });
    openWith('#token=abc');
    render(<MagicAccess />);

    fireEvent.click(screen.getByRole('button', { name: /Abrir meu check-in/ }));
    expect(await screen.findByRole('button', { name: /Abrindo/ })).toBeDisabled();
  });

  it.each([
    ['/check-in' as const, 'Check-in da semana', 'O que vamos perguntar', '/check-in'],
    ['/reavaliacao' as const, 'Reavaliação do ciclo', 'O que vamos revisar', '/reavaliacao'],
  ])(
    'com destino fixo %s usa o texto próprio e chama pelo nome',
    async (fixed, title, list, path) => {
      routes({
        '/api/training/access/peek': { ok: true, body: { firstName: 'Bia' } },
        '/api/training/access': { ok: true, body: {} },
      });
      openWith('#token=abc&next=/evolucao');
      render(<MagicAccess fixedNext={fixed} />);

      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
      expect(screen.getByRole('list', { name: list })).toBeInTheDocument();
      expect(await screen.findByText(/^Bia, /)).toBeInTheDocument();
      fireEvent.click(screen.getAllByRole('button')[0] as HTMLElement);
      await waitFor(() => expect(replace).toHaveBeenCalledWith(path));
    },
  );
});
