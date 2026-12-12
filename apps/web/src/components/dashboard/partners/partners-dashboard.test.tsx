import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ControlCenterApi from '@/lib/control-center-api';

import { partnerDistributionResponse } from '../../../../test/control-center-fixtures';

const { getPartnerDistribution } = vi.hoisted(() => ({ getPartnerDistribution: vi.fn() }));
vi.mock('@/lib/control-center-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ControlCenterApi>()),
  getPartnerDistribution,
}));
const api = vi.hoisted(() => ({
  replacePartners: vi.fn(),
  updatePartnerPerson: vi.fn(),
  deleteCompanyDocument: vi.fn(),
  uploadCompanyDocument: vi.fn(),
  companyDocumentDownloadUrl: (id: string) =>
    `/api/dashboard/control/partners/documents/${id}/download`,
}));
vi.mock('@/lib/partners-api', () => api);

import { PartnersDashboard } from './partners-dashboard';

const RODRIGO = '33333333-3333-4333-8333-333333333333';
const PEDRO = '44444444-4444-4444-8444-444444444444';

beforeEach(() => {
  getPartnerDistribution.mockReset();
  getPartnerDistribution.mockResolvedValue(partnerDistributionResponse);
  for (const fn of [
    api.replacePartners,
    api.updatePartnerPerson,
    api.deleteCompanyDocument,
    api.uploadCompanyDocument,
  ]) {
    fn.mockReset();
    fn.mockResolvedValue({});
  }
});

describe('PartnersDashboard', () => {
  it('resume a sociedade e mostra a composição somando 100%', async () => {
    render(<PartnersDashboard />);
    const summary = await screen.findByRole('region', { name: 'Resumo da sociedade' });
    expect(summary).toHaveTextContent('Composição desde 01/09/2026');
    expect(summary).toHaveTextContent('60%');
    expect(summary).toHaveTextContent('1 de 2');
    expect(summary).toHaveTextContent('1 vencido(s) ou vencendo em 30 dias');
    const composition = screen.getByRole('region', { name: 'Composição atual' });
    expect(composition).toHaveTextContent('Total100%');
  });

  it('nunca mostra o CPF inteiro e mostra o vesting conquistado', async () => {
    render(<PartnersDashboard />);
    const table = await screen.findByRole('table', { name: 'Sócios atuais' });
    expect(within(table).getByText('•••.•••.•89-01')).toBeVisible();
    expect(within(table).getByText('Não informado')).toBeVisible();
    expect(within(table).getByText('25% conquistado')).toBeVisible();
    expect(screen.getByText('Ex-sócios')).toBeVisible();
  });

  it('simula a distribuição guardando parte para o caixa', async () => {
    render(<PartnersDashboard />);
    const simulator = await screen.findByRole('region', { name: 'Simulador de distribuição' });
    expect(simulator).toHaveTextContent(/Para distribuir\s*R\$\s7\.000,00/);
    expect(simulator).toHaveTextContent(/R\$\s4\.200,00/);
    await userEvent.click(within(simulator).getByRole('tab', { name: 'No ano' }));
    expect(simulator).toHaveTextContent('Não há lucro para distribuir nesse período.');
  });

  it('histórico mostra de quanto para quanto mudou', async () => {
    render(<PartnersDashboard />);
    const history = await screen.findByRole('region', { name: 'Histórico de mudanças' });
    expect(history).toHaveTextContent('Saída do Joaquim');
    expect(history).toHaveTextContent('40% → 60%');
  });

  it('documento tem link de download e aviso de vencimento', async () => {
    render(<PartnersDashboard />);
    const table = await screen.findByRole('table', { name: 'Documentos da empresa' });
    expect(within(table).getByRole('link', { name: /Baixar/ })).toHaveAttribute(
      'href',
      '/api/dashboard/control/partners/documents/88888888-8888-4888-8888-888888888888/download',
    );
    expect(within(table).getByText('Vence em 11 dias')).toBeVisible();
  });

  it('só leitura: sem botões de alterar, editar, enviar ou excluir', async () => {
    render(<PartnersDashboard />);
    await screen.findByRole('region', { name: 'Composição atual' });
    expect(screen.queryByRole('button', { name: 'Alterar composição' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Editar dados/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Enviar documento' })).toBeNull();
  });

  it('alterar composição só salva quando soma 100% e envia a lista inteira', async () => {
    render(<PartnersDashboard canWrite />);
    await userEvent.click(await screen.findByRole('button', { name: 'Alterar composição' }));
    const dialog = screen.getByRole('dialog');
    const rodrigo = within(dialog).getByLabelText('Participação de Rodrigo em porcentagem');
    await userEvent.clear(rodrigo);
    await userEvent.type(rodrigo, '50');
    expect(within(dialog).getByRole('status')).toHaveTextContent('faltam 10%');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Adicionar sócio' }));
    await userEvent.type(
      within(dialog).getByLabelText('Nome do novo sócio da linha 3'),
      'Maria Nova',
    );
    await userEvent.type(
      within(dialog).getByLabelText('Participação de Maria Nova em porcentagem'),
      '10',
    );
    expect(within(dialog).getByRole('status')).toHaveTextContent('Total 100%');
    await userEvent.type(within(dialog).getByLabelText('Motivo'), 'Entrada da Maria');
    await userEvent.clear(within(dialog).getByLabelText('Vale a partir de'));
    await userEvent.type(within(dialog).getByLabelText('Vale a partir de'), '01/12/2026');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar composição' }));
    await waitFor(() =>
      expect(api.replacePartners).toHaveBeenCalledWith({
        mode: 'CHANGE',
        validFrom: '2026-12-01',
        reason: 'Entrada da Maria',
        partners: [
          { personId: RODRIGO, name: 'Rodrigo', shareBasisPoints: 5000 },
          { personId: PEDRO, name: 'Pedro', shareBasisPoints: 4000 },
          { personId: null, name: 'Maria Nova', shareBasisPoints: 1000 },
        ],
      }),
    );
  });

  it('remover sócio abre a composição sem ele e não deixa salvar sem redistribuir', async () => {
    render(<PartnersDashboard canWrite />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Remover Pedro da sociedade' }),
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByLabelText('Participação de Pedro em porcentagem')).toBeNull();
    await userEvent.clear(within(dialog).getByLabelText('Vale a partir de'));
    await userEvent.type(within(dialog).getByLabelText('Vale a partir de'), '01/12/2026');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar composição' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('somam 60%');
    expect(api.replacePartners).not.toHaveBeenCalled();
  });

  it('correção mantém a data da composição atual', async () => {
    render(<PartnersDashboard canWrite />);
    await userEvent.click(await screen.findByRole('button', { name: 'Alterar composição' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByLabelText(/Corrigir a composição atual/));
    expect(within(dialog).getByLabelText('Vale a partir de')).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('Motivo'), 'Percentual digitado errado');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar composição' }));
    await waitFor(() =>
      expect(api.replacePartners).toHaveBeenCalledWith(
        expect.objectContaining({ mode: 'CORRECTION', validFrom: '2026-09-01' }),
      ),
    );
  });

  it('editar sócio envia CPF só com dígitos e vesting completo', async () => {
    render(<PartnersDashboard canWrite />);
    await userEvent.click(await screen.findByRole('button', { name: 'Editar dados de Pedro' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('CPF'), '123.456.789-01');
    await userEvent.selectOptions(within(dialog).getByLabelText('Tem vesting?'), 'YES');
    const vestingStart = within(dialog).getByLabelText('Início do vesting');
    await userEvent.clear(vestingStart);
    await userEvent.type(vestingStart, '22/07/2026');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(api.updatePartnerPerson).toHaveBeenCalledWith(
        PEDRO,
        expect.objectContaining({
          name: 'Pedro',
          document: '12345678901',
          vestingStart: '2026-07-22',
          vestingCliffMonths: 12,
          vestingTotalMonths: 48,
        }),
      ),
    );
  });

  it('telefone e CPF ganham máscara enquanto digita', async () => {
    render(<PartnersDashboard canWrite />);
    await userEvent.click(await screen.findByRole('button', { name: 'Editar dados de Pedro' }));
    const dialog = screen.getByRole('dialog');
    const phone = within(dialog).getByLabelText('Telefone');
    await userEvent.type(phone, '11987');
    expect(phone).toHaveValue('(11) 987');
    await userEvent.type(phone, '654321');
    expect(phone).toHaveValue('(11) 98765-4321');
    await userEvent.type(phone, '99');
    expect(phone).toHaveValue('(11) 98765-4321');
    const cpf = within(dialog).getByLabelText('CPF');
    await userEvent.type(cpf, '1234567');
    expect(cpf).toHaveValue('123.456.7');
    await userEvent.type(cpf, '8901');
    expect(cpf).toHaveValue('123.456.789-01');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(api.updatePartnerPerson).toHaveBeenCalledWith(
        PEDRO,
        expect.objectContaining({ phone: '(11) 98765-4321', document: '12345678901' }),
      ),
    );
  });

  it('envia documento com arquivo e campos', async () => {
    render(<PartnersDashboard canWrite />);
    await userEvent.click(await screen.findByRole('button', { name: 'Enviar documento' }));
    const dialog = screen.getByRole('dialog');
    const file = new File(['conteudo'], 'Contrato social.pdf', { type: 'application/pdf' });
    await userEvent.upload(within(dialog).getByLabelText('Arquivo do documento'), file);
    expect(within(dialog).getByLabelText('Nome do documento')).toHaveValue('Contrato social');
    const documentDate = within(dialog).getByLabelText('Data do documento');
    await userEvent.clear(documentDate);
    await userEvent.type(documentDate, '10/11/2026');
    await userEvent.type(within(dialog).getByLabelText('Vence em (opcional)'), '10/11/2027');
    expect(documentDate).toHaveValue('10/11/2026');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar documento' }));
    await waitFor(() => expect(api.uploadCompanyDocument).toHaveBeenCalled());
    const form = api.uploadCompanyDocument.mock.calls[0]?.[0] as FormData;
    expect(form.get('title')).toBe('Contrato social');
    expect(form.get('category')).toBe('CONTRATO_SOCIAL');
    expect((form.get('file') as File).name).toBe('Contrato social.pdf');
  });
});
