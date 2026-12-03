import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CaseConversation, SwapRequestContext } from './swap-case';

const at = (min: number) => new Date(Date.UTC(2026, 10, 25, 23, min)).toISOString();

describe('troca de exercício na Fila', () => {
  it('mostra o pedido: sessão, quem sai, quem entra (pedido pelo aluno), motivo e alcance', () => {
    render(
      <SwapRequestContext
        from="Mesa Flexora (Máquina)"
        to="Levantamento Terra com Pernas Estendidas"
        requestedByStudent
        context={{ sessionTitle: 'Inferiores A', reason: 'PREFERENCE', scope: 'PLAN' }}
      />,
    );
    const block = screen.getByRole('region', { name: 'Pedido de troca' });
    expect(within(block).getByText('Inferiores A')).toBeTruthy();
    const swap = within(block).getByLabelText(
      'Troca: Mesa Flexora (Máquina) por Levantamento Terra com Pernas Estendidas',
    );
    const from = within(swap).getByText('Mesa Flexora (Máquina)');
    expect(from.className).toContain('line-through');
    const to = within(swap).getByText('Levantamento Terra com Pernas Estendidas');
    expect(to.className).not.toContain('line-through');
    expect(swap.textContent?.indexOf('Mesa Flexora')).toBeLessThan(
      swap.textContent?.indexOf('→') ?? -1,
    );
    expect(swap.textContent?.indexOf('→')).toBeLessThan(
      swap.textContent?.indexOf('Levantamento Terra') ?? -1,
    );
    expect(within(swap).getByText('pedido pelo aluno')).toBeTruthy();
    expect(within(block).getByText('preferência do aluno')).toBeTruthy();
    expect(within(block).getByText('no protocolo')).toBeTruthy();
  });

  it('troca sem equivalente: o que sai riscado e o aviso no lugar do que entra', () => {
    render(
      <SwapRequestContext
        from="Sled Push"
        to={null}
        requestedByStudent={false}
        context={{ sessionTitle: null, reason: 'EQUIPMENT', scope: null }}
      />,
    );
    const swap = screen.getByLabelText('Troca de Sled Push sem equivalente');
    expect(within(swap).getByText('Sled Push').className).toContain('line-through');
    expect(within(swap).getByText('sem equivalente seguro no catálogo')).toBeTruthy();
  });

  it('mostra a conversa com autor, em ordem, e marca onde o caso foi aberto', () => {
    render(
      <CaseConversation
        studentName="Nádia"
        conversation={{
          caseAt: at(4),
          messages: [
            {
              id: '00000000-0000-4000-8000-000000000001',
              direction: 'INBOUND',
              origin: 'STUDENT',
              content: 'Pode trocar a mesa flexora por stiff no meu protocolo?',
              createdAt: at(3),
              afterCase: false,
            },
            {
              id: '00000000-0000-4000-8000-000000000002',
              direction: 'OUTBOUND',
              origin: 'AGENT',
              content: 'Combinado! A troca passa por uma checagem rápida.',
              createdAt: at(5),
              afterCase: true,
            },
          ],
        }}
      />,
    );
    const block = screen.getByRole('region', { name: 'Conversa' });
    const items = within(block).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(within(items[0] as HTMLElement).getByText('Nádia')).toBeTruthy();
    expect(items[1]?.textContent).toContain('Caso aberto aqui');
    expect(within(items[2] as HTMLElement).getByText('Movivo')).toBeTruthy();
  });
});
