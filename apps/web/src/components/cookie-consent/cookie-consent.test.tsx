import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const route = vi.hoisted(() => ({ pathname: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => route.pathname }));

import { CONSENT_EVENT, openCookiePreferences, readConsent } from '@/lib/consent';

import { CookieConsent, CookiePreferencesButton } from './cookie-consent';

beforeEach(() => {
  window.localStorage.clear();
  route.pathname = '/';
});

describe('CookieConsent', () => {
  it('pede a escolha na primeira visita, com aceitar e rejeitar no mesmo nível', async () => {
    render(<CookieConsent />);
    const banner = await screen.findByRole('region', { name: 'Aviso de cookies' });
    const accept = screen.getByRole('button', { name: 'Aceitar todos' });
    const reject = screen.getByRole('button', { name: 'Rejeitar opcionais' });
    expect(banner).toBeVisible();
    expect(accept.className).toBe(reject.className);
    expect(screen.getByRole('button', { name: 'Personalizar' })).toBeVisible();
  });

  it('aceitar grava o consentimento de análise e some', async () => {
    const listener = vi.fn();
    window.addEventListener(CONSENT_EVENT, listener);
    render(<CookieConsent />);
    await userEvent.click(await screen.findByRole('button', { name: 'Aceitar todos' }));
    expect(readConsent()?.analytics).toBe(true);
    expect(listener).toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Aviso de cookies' })).toBeNull();
    window.removeEventListener(CONSENT_EVENT, listener);
  });

  it('rejeitar grava análise desligada', async () => {
    render(<CookieConsent />);
    await userEvent.click(await screen.findByRole('button', { name: 'Rejeitar opcionais' }));
    expect(readConsent()?.analytics).toBe(false);
  });

  it('personalizar mostra essenciais travados e permite ligar só a análise', async () => {
    render(<CookieConsent />);
    await userEvent.click(await screen.findByRole('button', { name: 'Personalizar' }));
    expect(screen.getByText('Sempre ativos')).toBeVisible();
    const toggle = screen.getByRole('switch', { name: 'Análise de uso' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole('button', { name: 'Salvar preferências' }));
    expect(readConsent()?.analytics).toBe(true);
  });

  it('não volta a aparecer depois da escolha, mas o rodapé reabre as preferências', async () => {
    render(
      <>
        <CookieConsent />
        <CookiePreferencesButton />
      </>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Rejeitar opcionais' }));
    expect(screen.queryByRole('region', { name: 'Aviso de cookies' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Preferências de cookies' }));
    expect(screen.getByRole('switch', { name: 'Análise de uso' })).toBeVisible();
  });

  it('não aparece no painel interno', () => {
    route.pathname = '/dashboard/analytics';
    render(<CookieConsent />);
    act(() => openCookiePreferences());
    expect(screen.queryByRole('region', { name: 'Aviso de cookies' })).toBeNull();
  });
});
