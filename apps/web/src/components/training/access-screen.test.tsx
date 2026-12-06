import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AccessScreen } from './access-screen';

describe('AccessScreen', () => {
  it('sem variante abre o dia, com o erro e o conteúdo extra', () => {
    const onOpen = vi.fn();
    render(
      <AccessScreen firstName="" busy={false} error="Link expirado." onOpen={onOpen}>
        <p>Extra</p>
      </AccessScreen>,
    );

    expect(screen.getByRole('heading', { name: 'Tudo pronto.' })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('Link expirado.');
    expect(screen.getByText('Extra')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /Abrir meu check-in/ }));
    expect(onOpen).toHaveBeenCalledOnce();
  });
});
