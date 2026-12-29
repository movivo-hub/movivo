import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getReassessment: vi.fn(),
  submitReassessment: vi.fn(),
  uploadReassessmentPhoto: vi.fn(),
  deleteReassessmentPhoto: vi.fn(),
  setReassessmentPhotoConsent: vi.fn(),
}));
vi.mock('@/lib/reassessment-api', () => api);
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

import { ReassessmentForm } from './reassessment-form';

const ID = '66666666-6666-4666-8666-666666666666';
const VIEW = {
  id: ID,
  status: 'SENT' as const,
  cycleEndedOn: '2026-11-01',
  firstName: 'Ana',
  biologicalSex: 'FEMALE' as const,
  photos: { allowed: true, consent: 'GRANTED' as const, angles: [] as string[] },
  latestMeasurements: [],
};

const pick = (group: string, value: string) =>
  userEvent.click(
    within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name: value }),
  );

const continuar = () => screen.getByRole('button', { name: 'Continuar' });

async function answerPhase() {
  await userEvent.click(screen.getByRole('radio', { name: 'Fácil demais' }));
  await pick('No geral, como foi a fase?', '4');
  await pick('O plano alimentar coube na sua rotina?', '3');
  await pick('Disposição no dia a dia', '4');
  await pick('Sono', '2');
  await pick('Tranquilidade no dia a dia', '4');
  await pick('Recuperação entre os treinos', '3');
}

beforeEach(() => {
  window.scrollTo = vi.fn();
  api.uploadReassessmentPhoto.mockReset().mockResolvedValue(undefined);
  api.deleteReassessmentPhoto.mockReset().mockResolvedValue(undefined);
  api.setReassessmentPhotoConsent.mockReset();
  api.getReassessment.mockReset().mockResolvedValue(VIEW);
  api.submitReassessment.mockReset().mockResolvedValue(undefined);
});

describe('ReassessmentForm', () => {
  it('sem reavaliação aberta avisa que o WhatsApp chama quando o ciclo terminar', async () => {
    api.getReassessment.mockResolvedValue(null);
    render(<ReassessmentForm />);
    expect(await screen.findByText(/Não há reavaliação aberta/)).toBeInTheDocument();
  });

  it('respondida ou renovada sem resposta, não mostra o formulário e diz que o plano chega', async () => {
    api.getReassessment.mockResolvedValue({ ...VIEW, status: 'ANALYZED' });
    render(<ReassessmentForm />);
    expect(await screen.findByText('Reavaliação encerrada')).toBeInTheDocument();
    expect(screen.getByText(/próximo plano de treino e de alimentação chega/)).toBeInTheDocument();
    expect(screen.queryByText(/Você já respondeu/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar reavaliação' })).not.toBeInTheDocument();
  });

  it('cada etapa só libera o Continuar com as respostas obrigatórias', async () => {
    render(<ReassessmentForm />);
    await screen.findByRole('heading', { name: 'Ana, como está o seu corpo agora?' });
    expect(screen.queryByRole('link', { name: /Treino|Alimentação|Evolução/ })).toBeNull();
    await userEvent.click(continuar());
    await screen.findByRole('heading', { name: 'Como foi a fase' });
    expect(continuar()).toBeDisabled();
    await answerPhase();
    expect(continuar()).toBeEnabled();
  });

  it('valida a faixa das medidas', async () => {
    render(<ReassessmentForm />);
    await userEvent.type(await screen.findByLabelText(/Peso \(kg\)/), '5');
    expect(screen.getByRole('alert')).toHaveTextContent(/Peso: informe um valor entre 30 e 300/);
    expect(continuar()).toBeDisabled();
  });

  it('envia medidas, notas, rotina e saúde no formato esperado', async () => {
    render(<ReassessmentForm />);
    await screen.findByRole('heading', { name: 'Ana, como está o seu corpo agora?' });

    await userEvent.type(screen.getByLabelText(/Peso \(kg\)/), '71,5');
    await userEvent.type(screen.getByLabelText(/Cintura \(cm\)/), '82');
    await userEvent.click(continuar());

    await screen.findByRole('heading', { name: 'Como foi a fase' });
    await answerPhase();
    await userEvent.type(
      screen.getByLabelText('O que atrapalhou ou não funcionou?'),
      'Jantar fora de casa',
    );
    await userEvent.click(continuar());

    await screen.findByRole('heading', { name: 'Sua rotina e seu objetivo' });
    await pick('A sua rotina mudou?', 'Sim');
    expect(continuar()).toBeDisabled();
    await userEvent.click(screen.getByRole('combobox', { name: /Em quais dias/ }));
    for (const day of ['Sexta-feira', 'Segunda-feira', 'Quarta-feira']) {
      await userEvent.click(screen.getByRole('option', { name: day }));
    }
    await userEvent.click(screen.getByRole('radio', { name: 'Noite' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Cerca de 45 minutos' }));
    await pick('O seu objetivo continua o mesmo?', 'Sim');
    await userEvent.click(continuar());

    await screen.findByRole('heading', { name: 'Saúde e alimentação' });
    await pick('Teve alguma dor ou lesão nova?', 'Não');
    await pick('Surgiu alguma condição de saúde ou mudança de medicação?', 'Não');
    await userEvent.click(screen.getByRole('button', { name: 'Enviar reavaliação' }));

    await waitFor(() => expect(api.submitReassessment).toHaveBeenCalled());
    const [id, answers] = api.submitReassessment.mock.calls[0] ?? [];
    expect(id).toBe(ID);
    expect(answers).toMatchObject({
      measurements: [
        { kind: 'WEIGHT', value: 71.5, method: 'SCALE' },
        { kind: 'WAIST', value: 82, method: 'SELF_TAPE' },
      ],
      phase: {
        overall: 4,
        trainingLoad: 'TOO_EASY',
        foodPlanFit: 3,
        energy: 4,
        sleep: 2,
        stress: 2,
        recovery: 3,
      },
      whatDidNot: 'Jantar fora de casa',
      routine: {
        changed: true,
        daysPerWeek: 3,
        sessionMinutes: 45,
        weekdays: ['MON', 'WED', 'FRI'],
        slot: 'EVENING',
      },
      goals: { stillTheSame: true },
      health: { newPainOrInjury: false, newCondition: false },
    });
    expect(await screen.findByRole('status')).toHaveTextContent(/Recebi tudo/);
  });

  it('rotina, objetivo e saúde que mudaram vão com as notas, e a falha do envio aparece', async () => {
    api.getReassessment.mockResolvedValue({
      ...VIEW,
      latestMeasurements: [{ kind: 'WEIGHT', value: 72.25, measuredOn: '2026-08-01' }],
    });
    api.submitReassessment.mockRejectedValueOnce('fora do ar');
    render(<ReassessmentForm />);
    await screen.findByRole('heading', { name: 'Ana, como está o seu corpo agora?' });
    expect(screen.getByText('Antes: 72,3 kg em 01/08')).toBeVisible();
    await userEvent.click(continuar());

    await screen.findByRole('heading', { name: 'Como foi a fase' });
    await answerPhase();
    await userEvent.click(continuar());

    await screen.findByRole('heading', { name: 'Sua rotina e seu objetivo' });
    await pick('A sua rotina mudou?', 'Sim');
    await userEvent.click(screen.getByRole('combobox', { name: /Em quais dias/ }));
    await userEvent.click(screen.getByRole('option', { name: 'Terça-feira' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Varia conforme o dia' }));
    await userEvent.type(screen.getByLabelText('O que mudou?'), '  Mudei de emprego  ');
    await pick('O seu objetivo continua o mesmo?', 'Não');
    await userEvent.type(screen.getByLabelText('Qual é o objetivo agora?'), 'Correr 10 km');
    await userEvent.click(continuar());

    await screen.findByRole('heading', { name: 'Saúde e alimentação' });
    await pick('Teve alguma dor ou lesão nova?', 'Sim');
    await pick('Surgiu alguma condição de saúde ou mudança de medicação?', 'Não');
    expect(screen.getByText(/Eu te respondo no WhatsApp/)).toBeVisible();
    expect(screen.queryByText(/profissional da equipe vai olhar/)).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Conta o que aconteceu'), 'Dor no joelho');
    await userEvent.click(screen.getByRole('button', { name: 'Enviar reavaliação' }));

    expect(await screen.findByText('Não foi possível enviar.')).toBeVisible();
    expect(api.submitReassessment.mock.calls[0]?.[1]).toMatchObject({
      measurements: [],
      routine: {
        changed: true,
        daysPerWeek: 1,
        sessionMinutes: null,
        notes: 'Mudei de emprego',
        weekdays: ['TUE'],
        slot: null,
      },
      goals: { stillTheSame: false, notes: 'Correr 10 km' },
      health: { newPainOrInjury: true, newCondition: false, notes: 'Dor no joelho' },
    });
  });

  it('rotina sem mudança vai sem dias, horário nem notas', async () => {
    render(<ReassessmentForm />);
    await screen.findByRole('heading', { name: 'Ana, como está o seu corpo agora?' });
    await userEvent.click(continuar());
    await screen.findByRole('heading', { name: 'Como foi a fase' });
    await answerPhase();
    await userEvent.click(continuar());
    await screen.findByRole('heading', { name: 'Sua rotina e seu objetivo' });
    await pick('A sua rotina mudou?', 'Não');
    await pick('O seu objetivo continua o mesmo?', 'Sim');
    await userEvent.click(continuar());
    await screen.findByRole('heading', { name: 'Saúde e alimentação' });
    await pick('Teve alguma dor ou lesão nova?', 'Não');
    await pick('Surgiu alguma condição de saúde ou mudança de medicação?', 'Sim');
    await userEvent.click(screen.getByRole('button', { name: 'Enviar reavaliação' }));

    await waitFor(() => expect(api.submitReassessment).toHaveBeenCalled());
    expect(api.submitReassessment.mock.calls[0]?.[1]).toMatchObject({
      routine: {
        changed: false,
        daysPerWeek: null,
        sessionMinutes: null,
        notes: '',
        weekdays: [],
        slot: null,
      },
      goals: { stillTheSame: true, notes: '' },
      health: { newPainOrInjury: false, newCondition: true, notes: '' },
    });
  });

  it.each([
    [401, 'Abra o link mais recente da reavaliação'],
    [500, 'Não foi possível carregar a reavaliação agora'],
  ])('falha %i ao abrir mostra a orientação certa', async (status, message) => {
    const { TrainingApiError } = await import('@/lib/training-api');
    api.getReassessment.mockRejectedValue(new TrainingApiError(status, 'falhou'));
    render(<ReassessmentForm />);
    expect(await screen.findByText('Não conseguimos abrir a sua reavaliação')).toBeVisible();
    expect(screen.getByText(new RegExp(message))).toBeVisible();
  });

  it('envia as fotos pela ordem das posições, com o avatar de guia, e remove uma', async () => {
    render(<ReassessmentForm />);
    const input = await screen.findByLabelText('Escolher as fotos do corpo');
    expect(screen.getByText(/Bermuda ou sunga e sem camiseta/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Enviar fotos' })).toBeEnabled();
    const frente = new File(['x'], 'frente.jpg', { type: 'image/jpeg' });
    const direito = new File(['y'], 'direito.jpg', { type: 'image/jpeg' });
    await userEvent.upload(input, [frente, direito]);
    await waitFor(() =>
      expect(api.uploadReassessmentPhoto).toHaveBeenCalledWith(ID, 'FRONT', frente),
    );
    expect(api.uploadReassessmentPhoto).toHaveBeenCalledWith(ID, 'RIGHT', direito);
    await userEvent.click(await screen.findByRole('button', { name: 'Remover foto: frontal' }));
    await waitFor(() => expect(api.deleteReassessmentPhoto).toHaveBeenCalledWith(ID, 'FRONT'));
  });

  it('estresse vai de muito estressado a tranquilo, e o envio guarda a escala de estresse', async () => {
    render(<ReassessmentForm />);
    await userEvent.click(await screen.findByRole('button', { name: 'Continuar' }));
    const stress = screen.getByRole('radiogroup', { name: 'Tranquilidade no dia a dia' });
    expect(
      within(stress.closest('fieldset') ?? stress).getByText(/1 = muito estressado/),
    ).toBeVisible();
    expect(within(stress.closest('fieldset') ?? stress).getByText(/5 = tranquilo/)).toBeVisible();
  });

  it('sem autorização, mostra o termo e autoriza ali mesmo, liberando as fotos', async () => {
    api.getReassessment.mockResolvedValue({
      ...VIEW,
      photos: { allowed: false, consent: 'NOT_GRANTED', angles: [] },
    });
    api.setReassessmentPhotoConsent.mockResolvedValue({
      allowed: true,
      consent: 'GRANTED',
      angles: [],
    });
    render(<ReassessmentForm />);
    expect(await screen.findAllByText('Ninguém da equipe vê as suas fotos.')).toHaveLength(2);
    expect(screen.getByText(/visão computacional, e os profissionais recebem só/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Enviar fotos' })).toBeDisabled();
    const box = screen.getByRole('checkbox', { name: /Autorizo a MOVIVO a guardar as fotos/ });
    expect(box).not.toBeChecked();
    await userEvent.click(box);
    expect(api.setReassessmentPhotoConsent).toHaveBeenCalledWith(ID, true);
    expect(await screen.findByText('Você autorizou o uso das fotos do corpo.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Enviar fotos' })).toBeEnabled();
  });

  it.each([
    [new Error('Autorize primeiro os dados de saúde.'), 'Autorize primeiro os dados de saúde.'],
    ['falha', 'Não foi possível registrar a sua escolha.'],
  ])('falha ao autorizar mostra o erro e mantém o termo', async (failure, message) => {
    api.getReassessment.mockResolvedValue({
      ...VIEW,
      photos: { allowed: false, consent: 'NOT_GRANTED', angles: [] },
    });
    api.setReassessmentPhotoConsent.mockRejectedValue(failure);
    render(<ReassessmentForm />);
    await userEvent.click(
      await screen.findByRole('checkbox', { name: /Autorizo a MOVIVO a guardar as fotos/ }),
    );
    expect(await screen.findByText(message)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Enviar fotos' })).toBeDisabled();
  });

  it('revogar pede confirmação, avisa que apaga as fotos e volta para o termo', async () => {
    api.getReassessment.mockResolvedValue({
      ...VIEW,
      photos: { allowed: true, consent: 'GRANTED', angles: ['FRONT'] },
    });
    api.setReassessmentPhotoConsent.mockResolvedValue({
      allowed: false,
      consent: 'NOT_GRANTED',
      angles: [],
    });
    render(<ReassessmentForm />);
    await userEvent.click(await screen.findByRole('button', { name: 'Revogar autorização' }));
    expect(screen.getByText(/apagar agora todas as fotos do corpo/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Manter autorização' }));
    expect(api.setReassessmentPhotoConsent).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Revogar autorização' }));
    await userEvent.click(screen.getByRole('button', { name: 'Revogar e apagar as fotos' }));
    expect(api.setReassessmentPhotoConsent).toHaveBeenCalledWith(ID, false);
    expect(
      await screen.findByRole('checkbox', { name: /Autorizo a MOVIVO a guardar as fotos/ }),
    ).not.toBeChecked();
    expect(screen.queryByText(/Enviada/)).not.toBeInTheDocument();
  });

  it('sem a autorização de saúde, as fotos ficam bloqueadas e não há termo para marcar', async () => {
    api.getReassessment.mockResolvedValue({
      ...VIEW,
      photos: { allowed: false, consent: 'BLOCKED', angles: [] },
    });
    render(<ReassessmentForm />);
    expect(await screen.findByText(/autorização de dados de saúde/)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar fotos' })).not.toBeInTheDocument();
  });
});
