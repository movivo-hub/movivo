import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/landing/fonts', () => ({ landingFontVariables: 'test-fonts' }));

import { SubscriptionFrame } from './subscription-frame';

const CREF = 'Orientação supervisionada por profissional de Educação Física registrado no CREF.';

describe('SubscriptionFrame', () => {
  it('mostra a linha do CREF no rodapé por padrão', () => {
    render(<SubscriptionFrame>conteúdo</SubscriptionFrame>);
    expect(screen.getByText(CREF)).toBeInTheDocument();
  });

  it('esconde a linha do CREF quando a tela pede', () => {
    render(<SubscriptionFrame showCredential={false}>conteúdo</SubscriptionFrame>);
    expect(screen.queryByText(CREF)).not.toBeInTheDocument();
    expect(screen.getByText('conteúdo')).toBeInTheDocument();
  });
});
