import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ControlCenterApi from '@/lib/control-center-api';

import { studentDetailResponse } from '../../../test/control-center-fixtures';

const { getStudent, startManualProtocol, requestModalityProtocol, push, search } = vi.hoisted(
  () => ({
    getStudent: vi.fn(),
    startManualProtocol: vi.fn(),
    requestModalityProtocol: vi.fn(),
    push: vi.fn(),
    search: { value: '' },
  }),
);
vi.mock('@/lib/control-center-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ControlCenterApi>()),
  getStudent,
  startManualProtocol,
  requestModalityProtocol,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams(search.value),
}));

import { ControlCenterApiError } from '@/lib/control-center-api';

import { StudentDetail } from './student-detail';

const ID = studentDetailResponse.data.student.id;

beforeEach(() => {
  getStudent.mockReset();
  startManualProtocol.mockReset();
  requestModalityProtocol.mockReset();
  push.mockReset();
  search.value = '';
});

function withStudent(patch: Record<string, unknown>) {
  return {
    ...studentDetailResponse,
    data: { student: { ...studentDetailResponse.data.student, ...patch } },
  };
}

describe('StudentDetail — ficha do Estado do Aluno', () => {
  it('mostra a leitura dos analistas do acompanhamento como hipótese', async () => {
    getStudent.mockResolvedValue(studentDetailResponse);
    render(<StudentDetail id={ID} />);
    const section = (await screen.findByRole('region', { name: 'Acompanhamento' })) as HTMLElement;
    expect(within(section).getByText(/hipóteses, não fatos/)).toBeVisible();
    expect(within(section).getByText('Hábitos')).toBeVisible();
    expect(within(section).queryByText('Recuperação')).toBeNull();
    expect(within(section).getByText(/Priorizar a sessão-chave/)).toBeVisible();
  });

  it('mostra quem é, plano, adesão, saúde e a linha do tempo do mais recente ao mais antigo', async () => {
    getStudent.mockResolvedValue(studentDetailResponse);
    render(<StudentDetail id={ID} />);

    expect(await screen.findByRole('heading', { name: 'Ana Souza' })).toBeVisible();
    expect(screen.getByText('ana@teste.com')).toBeVisible();
    expect(screen.getByText('Hipertrofia com consistência')).toBeVisible();
    expect(screen.getByRole('link', { name: /Voltar para a base de alunos/ })).toHaveAttribute(
      'href',
      '/dashboard/alunos',
    );
    expect(screen.getByText('Check-in enviado há 4 dias e ainda sem resposta')).toBeVisible();

    const labels = [
      'Anamnese enviada',
      'Plano de treino v2 publicado',
      'Assinatura mensal criada',
      '12 mensagens trocadas no dia',
      'Check-in respondido',
      'Caso aberto na fila de exceções',
    ];
    for (const label of labels) expect(screen.getByText(label)).toBeVisible();
    const history = screen.getByText('Do mais recente para o mais antigo.').closest('section');
    const order = within(history as HTMLElement)
      .getAllByRole('listitem')
      .map((item) => item.textContent ?? '');
    expect(order.findIndex((t) => t.includes('Caso aberto'))).toBeLessThan(
      order.findIndex((t) => t.includes('Anamnese enviada')),
    );
  });

  it('decisões da aba Saúde em português, sem códigos; sem o cartão de qualidade dos dados', async () => {
    getStudent.mockResolvedValue(
      withStudent({
        decisions: [
          {
            action: 'DEFINE_STRATEGY',
            verdict: 'EXECUTE',
            decidedBy: 'POLICY_ENGINE',
            createdAt: '2026-11-26T23:02:00.000Z',
          },
        ],
      }),
    );
    render(<StudentDetail id={ID} />);
    const health = (await screen.findByRole('region', { name: 'Saúde' })) as HTMLElement;
    expect(within(health).getByText('Definir a estratégia')).toBeVisible();
    expect(within(health).getByText(/executada pelas políticas/)).toBeVisible();
    expect(health.textContent).not.toMatch(/DEFINE_STRATEGY|EXECUTE/);
    expect(screen.queryByText(/Qualidade e cobertura dos dados/)).toBeNull();
  });

  it('sem plano nem estratégia diz que ainda não foi definido, nunca "undefined"', async () => {
    getStudent.mockResolvedValue(
      withStudent({
        plan: { training: null, nutrition: null, strategy: null, goal: null, modalities: [] },
        timeline: [],
        exceptions: [],
        decisions: [],
        executions: [],
      }),
    );
    const { container } = render(<StudentDetail id={ID} />);
    await screen.findByRole('heading', { name: 'Ana Souza' });
    expect(screen.getByText('Ainda não definida')).toBeVisible();
    expect(container.textContent).not.toContain('undefined');
  });

  it('editar treino e alimentação ficam à vista mesmo quando a geração falhou', async () => {
    const FAILURE = '7f0c9a3e-2b1d-4c5e-8f6a-1b2c3d4e5f60';
    getStudent.mockResolvedValue(
      withStudent({
        plan: {
          training: null,
          nutrition: null,
          strategy: null,
          goal: null,
          modalities: ['STRENGTH'],
        },
        exceptions: [
          {
            id: FAILURE,
            kind: 'DECISION_FAILURE',
            priority: 'HIGH',
            domain: 'NUTRITION',
            summary: 'Não foi possível gerar o plano automaticamente: falhou.',
            createdAt: '2026-11-26T12:00:00.000Z',
          },
        ],
      }),
    );
    startManualProtocol.mockResolvedValue({ exceptionCaseId: 'case-novo' });
    render(<StudentDetail id={ID} />);
    await screen.findByRole('heading', { name: 'Ana Souza' });
    expect(screen.getByRole('button', { name: 'Editar treino' })).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Editar alimentação' }));
    expect(startManualProtocol).toHaveBeenCalledWith(ID, {
      kind: 'NUTRITION',
      failureCaseId: FAILURE,
    });
    expect(push).toHaveBeenCalledWith('/dashboard/fila/case-novo');
  });

  it('outras modalidades: escolhe corrida e monta do zero ou pede aos agentes', async () => {
    getStudent.mockResolvedValue(studentDetailResponse);
    startManualProtocol.mockResolvedValue({ exceptionCaseId: 'case-zero' });
    requestModalityProtocol.mockResolvedValue({ status: 'QUEUED' });
    render(<StudentDetail id={ID} />);
    await screen.findByRole('heading', { name: 'Ana Souza' });
    expect(screen.getByText('Musculação')).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Outras modalidades' }));
    const dialog = await screen.findByRole('dialog', { name: 'Protocolo de treino' });
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /^Corrida/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Montar do zero' }));
    expect(startManualProtocol).toHaveBeenCalledWith(ID, {
      kind: 'TRAINING',
      modalities: ['STRENGTH', 'RUNNING'],
    });
    expect(push).toHaveBeenCalledWith('/dashboard/fila/case-zero');
  });

  it('sem permissão ou com erro mostra o estado do recurso, não a ficha', async () => {
    getStudent.mockRejectedValueOnce(new ControlCenterApiError(403, 'Sem acesso aos alunos.'));
    render(<StudentDetail id={ID} />);
    expect(
      await screen.findByRole('heading', { name: 'Este setor não faz parte do seu acesso' }),
    ).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Ana Souza' })).not.toBeInTheDocument();
  });
});
