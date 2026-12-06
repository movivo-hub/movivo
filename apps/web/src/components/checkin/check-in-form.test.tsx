import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ getCurrentCheckIn: vi.fn(), answerCheckIn: vi.fn() }));
vi.mock('@/lib/checkin-api', () => api);
vi.mock('@/lib/training-api', () => ({
  TrainingApiError: class extends Error {
    constructor(
      readonly status: number,
      message: string,
    ) {
      super(message);
    }
  },
}));

import { CheckInForm } from './check-in-form';

const CHECK_IN = {
  id: '55555555-5555-4555-8555-555555555555',
  questions: [
    { key: 'pain', prompt: 'Sentiu alguma dor?', type: 'YES_NO' as const, reason: 'segurança' },
    {
      key: 'energy',
      prompt: 'Como está a energia? (1 = sem energia, 5 = ótima)',
      type: 'SCALE_1_5' as const,
      reason: 'base',
    },
    {
      key: 'barrier',
      prompt: 'O que atrapalhou?',
      type: 'CHOICE' as const,
      options: ['Falta de tempo', 'Cansaço'],
      reason: 'adesão',
    },
    { key: 'weight_kg', prompt: 'Quanto você pesa?', type: 'NUMBER' as const, reason: 'peso' },
  ],
};

beforeEach(() => {
  window.scrollTo = vi.fn();
  api.getCurrentCheckIn.mockReset().mockResolvedValue(CHECK_IN);
  api.answerCheckIn.mockReset().mockResolvedValue(undefined);
});

describe('CheckInForm', () => {
  it('separa as perguntas em etapas e envia as respostas de cada tipo', async () => {
    render(<CheckInForm />);
    expect(await screen.findByRole('heading', { name: 'Seu corpo nesta semana' })).toBeVisible();
    expect(screen.queryByText('Como está a energia?')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Treino|Alimentação|Evolução/ })).toBeNull();

    const next = () => screen.getByRole('button', { name: 'Continuar' });
    expect(next()).toBeDisabled();
    await userEvent.click(screen.getByRole('radio', { name: 'Não' }));
    await userEvent.type(screen.getByLabelText('Quanto você pesa?'), '81,5');
    await userEvent.click(next());

    expect(await screen.findByRole('heading', { name: 'Como foi a sua semana' })).toBeVisible();
    expect(screen.getByText('1 = sem energia')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: '4' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Cansaço' }));
    await userEvent.click(screen.getByRole('button', { name: 'Enviar check-in' }));

    await waitFor(() => expect(api.answerCheckIn).toHaveBeenCalled());
    expect(api.answerCheckIn).toHaveBeenCalledWith(CHECK_IN.id, {
      pain: false,
      energy: 4,
      barrier: 'Cansaço',
      weight_kg: 81.5,
    });
    expect(await screen.findByRole('status')).toHaveTextContent(/Obrigado/);
  });

  it('peso fora da faixa trava a etapa e o peso é opcional', async () => {
    render(<CheckInForm />);
    await screen.findByRole('heading', { name: 'Seu corpo nesta semana' });
    await userEvent.click(screen.getByRole('radio', { name: 'Não' }));
    await userEvent.type(screen.getByLabelText('Quanto você pesa?'), '9');
    expect(screen.getByRole('alert')).toHaveTextContent('entre 30 e 300 kg');
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeDisabled();
    await userEvent.clear(screen.getByLabelText('Quanto você pesa?'));
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeEnabled();
  });

  it('Voltar mantém as respostas da etapa anterior', async () => {
    render(<CheckInForm />);
    await screen.findByRole('heading', { name: 'Seu corpo nesta semana' });
    await userEvent.click(screen.getByRole('radio', { name: 'Não' }));
    await userEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Voltar' }));
    expect(await screen.findByRole('radio', { name: 'Não' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('a pergunta de acompanhamento só aparece quando a anterior pede e sai junto se a resposta mudar', async () => {
    api.getCurrentCheckIn.mockResolvedValue({
      id: CHECK_IN.id,
      questions: [
        { key: 'pain', prompt: 'Sentiu alguma dor?', type: 'YES_NO' as const, reason: 'segurança' },
        {
          key: 'pain_where',
          prompt: 'Onde foi?',
          type: 'CHOICE' as const,
          options: ['Joelho', 'Ombro'],
          showIf: { key: 'pain', equals: true },
          reason: 'localiza',
        },
      ],
    });
    render(<CheckInForm />);
    await screen.findByText('Sentiu alguma dor?');
    expect(screen.queryByText('Onde foi?')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('radio', { name: 'Sim' }));
    expect(screen.getByRole('button', { name: 'Enviar check-in' })).toBeDisabled();
    await userEvent.click(await screen.findByRole('radio', { name: 'Joelho' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Não' }));
    expect(screen.queryByText('Onde foi?')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Enviar check-in' }));
    await waitFor(() => expect(api.answerCheckIn).toHaveBeenCalled());
    expect(api.answerCheckIn).toHaveBeenCalledWith(CHECK_IN.id, { pain: false });
  });

  it('sem check-in aberto avisa que o WhatsApp chama na hora certa', async () => {
    api.getCurrentCheckIn.mockResolvedValue(null);
    render(<CheckInForm />);
    expect(await screen.findByText('Nenhum check-in aberto agora')).toBeInTheDocument();
  });

  it('erro do servidor aparece e o envio continua disponível', async () => {
    api.answerCheckIn.mockRejectedValue(new Error('falta responder: pain'));
    api.getCurrentCheckIn.mockResolvedValue({
      id: CHECK_IN.id,
      questions: [CHECK_IN.questions[0]],
    });
    render(<CheckInForm />);
    await screen.findByText('Sentiu alguma dor?');
    await userEvent.click(screen.getByRole('radio', { name: 'Sim' }));
    await userEvent.click(screen.getByRole('button', { name: 'Enviar check-in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('falta responder: pain');
    expect(screen.getByRole('button', { name: 'Enviar check-in' })).toBeEnabled();
  });

  it.each([
    [401, 'Abra o link mais recente do check-in'],
    [500, 'Não foi possível carregar o check-in agora'],
  ])('falha %i ao abrir mostra a orientação certa', async (status, message) => {
    const { TrainingApiError } = await import('@/lib/training-api');
    api.getCurrentCheckIn.mockRejectedValue(new TrainingApiError(status, 'falhou'));
    render(<CheckInForm />);
    expect(await screen.findByText('Não conseguimos abrir o seu check-in')).toBeVisible();
    expect(screen.getByText(new RegExp(message))).toBeVisible();
  });

  it('texto livre e peso com orientação: o texto apagado não vai no envio', async () => {
    api.getCurrentCheckIn.mockResolvedValue({
      id: CHECK_IN.id,
      questions: [
        {
          key: 'weight_kg',
          prompt: 'Quanto você pesa? (em jejum, se puder)',
          type: 'NUMBER' as const,
          reason: 'peso',
        },
        {
          key: 'win',
          prompt: 'O que deu certo? (opcional; conte o que quiser)',
          type: 'TEXT' as const,
          reason: 'motivação',
        },
        {
          key: 'help_with',
          prompt: 'Em que podemos ajudar?',
          type: 'TEXT' as const,
          reason: 'apoio',
        },
      ],
    });
    render(<CheckInForm />);
    expect(await screen.findByText('Em jejum, se puder.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Continuar' }));

    expect(await screen.findByText('Conte o que quiser.')).toBeVisible();
    const win = screen.getByLabelText(/O que deu certo\?/);
    await userEvent.type(win, 'Treinei 4 vezes');
    await userEvent.type(screen.getByLabelText(/Em que podemos ajudar\?/), 'Nada');
    await userEvent.clear(screen.getByLabelText(/Em que podemos ajudar\?/));
    await userEvent.type(screen.getByLabelText(/Em que podemos ajudar\?/), '   ');
    await userEvent.click(screen.getByRole('button', { name: 'Enviar check-in' }));

    await waitFor(() => expect(api.answerCheckIn).toHaveBeenCalled());
    expect(api.answerCheckIn).toHaveBeenCalledWith(CHECK_IN.id, { win: 'Treinei 4 vezes' });
  });
});
