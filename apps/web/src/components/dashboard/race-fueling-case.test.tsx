import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExceptionDetail as ExceptionDetailData, FuelingProtocol } from '@movivo/shared';

import type * as ControlCenterApi from '@/lib/control-center-api';

import {
  FUELING_CASE_ID,
  fuelingProtocolView,
  incompatibleRace,
  PROTOCOL_ID,
} from '../../../test/race-fixtures';

const api = vi.hoisted(() => ({
  getException: vi.fn(),
  getExceptionDecisions: vi.fn(),
  getRaceFuelingByCase: vi.fn(),
  regenerateRaceFueling: vi.fn(),
  approveException: vi.fn(),
  rejectException: vi.fn(),
}));
vi.mock('@/lib/control-center-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ControlCenterApi>()),
  ...api,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { ControlCenterApiError } from '@/lib/control-center-api';

import { ExceptionDetail } from './exception-detail';

const STUDENT_ID = '22222222-2222-4222-8222-222222222222';

function detail(): ExceptionDetailData {
  return {
    case: {
      id: FUELING_CASE_ID,
      kind: 'PROTOCOL_REVIEW',
      priority: 'NORMAL',
      status: 'OPEN',
      domain: 'NUTRITION',
      summary: 'Protocolo de suplementação da prova aguardando revisão.',
      createdAt: new Date(Date.now() - 3_600_000).toISOString(),
      assignedStaffId: null,
      reviewUrgency: 'OPTIONAL',
      autoReleaseAt: new Date(Date.now() + 23 * 3_600_000).toISOString(),
      userId: STUDENT_ID,
      resolution: null,
      resolvedAt: null,
      canResolve: true,
    },
    student: { id: STUDENT_ID, name: 'Ana Souza', timezone: 'America/Sao_Paulo' },
    proposal: {
      id: '35555555-5555-4555-8555-555555555555',
      actionType: 'PUBLISH_RACE_FUELING',
      action: { type: 'PUBLISH_RACE_FUELING', protocolId: PROTOCOL_ID },
      rationale: [],
      evidence: [],
      assumptions: [],
      uncertainty: 'MEDIUM',
      expectedOutcome: 'Aluno testa o protocolo nos longões.',
      status: 'PENDING',
    },
    decision: null,
    safety: null,
    state: { goals: {}, adherence: {} },
  };
}

const byCase = {
  protocol: fuelingProtocolView,
  race: incompatibleRace.details,
  assessment: incompatibleRace.assessment,
  trials: incompatibleRace.trials,
};

const putCalls: { url: string; body: { protocol: FuelingProtocol } }[] = [];
let putResponse: () => Response;

beforeEach(() => {
  putCalls.length = 0;
  Object.values(api).forEach((fn) => fn.mockReset());
  api.getException.mockResolvedValue(detail());
  api.getExceptionDecisions.mockResolvedValue([]);
  api.getRaceFuelingByCase.mockResolvedValue(byCase);
  api.regenerateRaceFueling.mockResolvedValue({ status: 'QUEUED' });
  putResponse = () => new Response('{}', { status: 500 });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        putCalls.push({
          url,
          body: JSON.parse(String(init.body)) as { protocol: FuelingProtocol },
        });
        return putResponse();
      }
      return new Response('{}');
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Caso de protocolo de prova na Fila', () => {
  it('mostra prova, avaliação, limites e protocolo em português, sem códigos', async () => {
    render(<ExceptionDetail id={FUELING_CASE_ID} />);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Protocolo de suplementação da prova' }),
    ).toBeVisible();
    expect(api.getRaceFuelingByCase).toHaveBeenCalledWith(FUELING_CASE_ID, expect.anything());
    const assessment = await screen.findByRole('region', { name: 'Avaliação da meta' });
    expect(within(assessment).getByText('Incompatível com o momento atual')).toBeVisible();
    expect(within(assessment).getByText('2h00min (5:41/km)')).toBeVisible();
    const limits = screen.getByRole('region', { name: 'Limites calculados para este aluno' });
    expect(within(limits).getByText('30–60 g/h')).toBeVisible();
    expect(within(limits).getByText('Cafeína: 140–210 mg')).toBeVisible();
    const protocol = screen.getByRole('region', { name: 'Protocolo proposto' });
    expect(within(protocol).getByText('Durante a prova')).toBeVisible();
    expect(within(protocol).getByText('Gel de carboidrato: 1 unidade')).toBeVisible();
    expect(screen.getByText(/Revisão opcional · libera automaticamente em/)).toBeVisible();
    expect(screen.getByRole('region', { name: 'Sua decisão' })).toBeVisible();
    expect(document.body.textContent).not.toMatch(
      /PUBLISH_RACE_FUELING|INCOMPATIBLE|DAYS_BEFORE|DURING|CAFFEINE|TOLERANCE/,
    );
  });

  it('edita os alvos e um passo e grava pelo PUT do protocolo', async () => {
    const saved = {
      ...fuelingProtocolView,
      protocol: {
        ...fuelingProtocolView.protocol,
        targets: { ...fuelingProtocolView.protocol.targets, carbGPerHour: 55 },
      },
    };
    putResponse = () => Response.json(saved);
    const user = userEvent.setup();
    render(<ExceptionDetail id={FUELING_CASE_ID} />);

    await user.click(await screen.findByRole('button', { name: 'Editar protocolo' }));
    expect(screen.queryByRole('region', { name: 'Sua decisão' })).toBeNull();
    const carb = screen.getByRole('spinbutton', { name: 'Carboidrato por hora de prova (g/h)' });
    await user.clear(carb);
    await user.type(carb, '55');
    const instruction = screen.getByRole('textbox', { name: 'Instrução (passo 2)' });
    await user.clear(instruction);
    await user.type(instruction, 'Um gel com água a cada 20 minutos.');
    await user.click(screen.getByRole('button', { name: 'Salvar protocolo' }));

    expect(await screen.findByText(/Protocolo salvo/)).toBeVisible();
    expect(putCalls).toHaveLength(1);
    expect(putCalls[0]?.url).toBe(`/api/dashboard/control/races/fueling/${PROTOCOL_ID}`);
    expect(putCalls[0]?.body.protocol.targets.carbGPerHour).toBe(55);
    expect(putCalls[0]?.body.protocol.steps[1]?.instruction).toBe(
      'Um gel com água a cada 20 minutos.',
    );
    expect(screen.getByText(/55 g\/h de carboidrato/)).toBeVisible();
  });

  it('mostra a mensagem da API quando a edição sai dos limites', async () => {
    putResponse = () =>
      Response.json(
        { message: 'Carboidrato por hora fora do limite calculado para o aluno (30–60 g/h).' },
        { status: 400 },
      );
    const user = userEvent.setup();
    render(<ExceptionDetail id={FUELING_CASE_ID} />);

    await user.click(await screen.findByRole('button', { name: 'Editar protocolo' }));
    const carb = screen.getByRole('spinbutton', { name: 'Carboidrato por hora de prova (g/h)' });
    await user.clear(carb);
    await user.type(carb, '90');
    await user.click(screen.getByRole('button', { name: 'Salvar protocolo' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Carboidrato por hora fora do limite calculado para o aluno (30–60 g/h).',
    );
    expect(screen.getByRole('button', { name: 'Salvar protocolo' })).toBeVisible();
  });

  it('pede ajuste aos agentes e avisa que o novo protocolo chega à Fila', async () => {
    const user = userEvent.setup();
    render(<ExceptionDetail id={FUELING_CASE_ID} />);

    const decision = await screen.findByRole('region', { name: 'Sua decisão' });
    await user.type(
      within(decision).getByLabelText('Pedir ajuste aos agentes'),
      'Trocar o gel por bebida esportiva.',
    );
    await user.click(within(decision).getByRole('button', { name: 'Pedir ajuste aos agentes' }));

    await waitFor(() =>
      expect(api.regenerateRaceFueling).toHaveBeenCalledWith(
        PROTOCOL_ID,
        'Trocar o gel por bebida esportiva.',
      ),
    );
    expect(await screen.findByText(/o novo chega à Fila do Profissional/)).toBeVisible();
  });

  it('quem não é nutricionista vê o aviso de acesso', async () => {
    api.getRaceFuelingByCase.mockRejectedValue(
      new ControlCenterApiError(403, 'Seu papel não pode acessar este setor.'),
    );
    render(<ExceptionDetail id={FUELING_CASE_ID} />);
    expect(
      await screen.findByText('Só o nutricionista (CRN) revisa o protocolo de prova.'),
    ).toBeVisible();
  });
});
