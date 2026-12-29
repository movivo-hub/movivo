import { afterEach, describe, expect, it, vi } from 'vitest';

const resolveShortLink = vi.hoisted(() => vi.fn());
vi.mock('./short-link-api', () => ({ resolveShortLink }));

import { shortLinkRoute } from './short-link-route';

const GET = shortLinkRoute('/reavaliacao/acessar');
const open = (code: string) =>
  GET(new Request(`https://movivo.test/reavaliacao/${code}`), {
    params: Promise.resolve({ code }),
  });

afterEach(() => resolveShortLink.mockReset());

describe('shortLinkRoute', () => {
  it('leva para o destino do link curto', async () => {
    resolveShortLink.mockResolvedValue('https://movivo.test/reavaliacao/acessar#token=abc');
    const response = await open('XcTJFfnN');
    expect(resolveShortLink).toHaveBeenCalledWith('XcTJFfnN');
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(
      'https://movivo.test/reavaliacao/acessar#token=abc',
    );
  });

  it('código antigo ou desconhecido abre a página de entrada, nunca um erro técnico', async () => {
    resolveShortLink.mockResolvedValue(null);
    const response = await open('zzzzzzzz');
    expect(response.status).toBe(302);
    expect(new URL(response.headers.get('location') ?? '').pathname).toBe('/reavaliacao/acessar');
  });
});
