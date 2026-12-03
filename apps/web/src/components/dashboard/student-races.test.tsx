import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ControlCenterApi from '@/lib/control-center-api';

import { incompatibleRace } from '../../../test/race-fixtures';

const { getStudentRaces } = vi.hoisted(() => ({ getStudentRaces: vi.fn() }));
vi.mock('@/lib/control-center-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ControlCenterApi>()),
  getStudentRaces,
}));

import { ControlCenterApiError } from '@/lib/control-center-api';

import { StudentRaces } from './student-races';

const STUDENT_ID = '22222222-2222-4222-8222-222222222222';

beforeEach(() => {
  getStudentRaces.mockReset();
});

describe('StudentRaces — Provas na ficha do aluno', () => {
  it('meta incompatível: rótulos em português, meta realista e testes, nunca o código', async () => {
    getStudentRaces.mockResolvedValue([incompatibleRace]);
    render(<StudentRaces studentId={STUDENT_ID} />);

    const race = await screen.findByRole('article', { name: 'Meia Maratona do Rio' });
    expect(getStudentRaces).toHaveBeenCalledWith(STUDENT_ID, expect.anything());
    expect(within(race).getByText('Prova-alvo (A)')).toBeVisible();
    expect(within(race).getByText(/Corrida de rua · 21,1 km · 14\/03\/2027/)).toBeVisible();
    expect(within(race).getByText(/Origem: WhatsApp/)).toBeVisible();
    expect(within(race).getByText('Incompatível com o momento atual')).toBeVisible();
    expect(within(race).getByText('1h30min (4:16/km)')).toBeVisible();
    expect(within(race).getByText('2h00min (5:41/km)')).toBeVisible();
    expect(within(race).getByText('1h57min a 2h06min')).toBeVisible();
    expect(within(race).getByText('Base alcançável no prazo')).toBeVisible();
    expect(within(race).getByText('Salto grande de volume semanal')).toBeVisible();
    expect(within(race).getByText('Taxa de suor · teste de suplementação (útil)')).toBeVisible();
    expect(within(race).getByText('Em revisão do nutricionista')).toBeVisible();
    expect(within(race).getByText('Cafeína: 200 mg · 60 min antes da largada')).toBeVisible();

    const trials = within(race).getByRole('region', {
      name: 'Testes de suplementação nos treinos',
    });
    expect(within(trials).getByText('Tolerância (meia dose)')).toBeVisible();
    expect(within(trials).getByText('Desconforto gástrico 3/10')).toBeVisible();
    expect(within(trials).getByText('Sintomas: Estufamento')).toBeVisible();
    expect(within(trials).getByText('Peso 70,4 → 69,5 kg')).toBeVisible();
    expect(
      within(trials).getByText('Subir o carboidrato para 45 g/h no próximo teste.'),
    ).toBeVisible();

    expect(document.body.textContent).not.toMatch(
      /INCOMPATIBLE|ROAD_RUN|WHATSAPP|PENDING_REVIEW|VOLUME_JUMP|FUELING_TRIAL|BLOATING|TOLERANCE|ACHIEVABLE|CAFFEINE/,
    );
  });

  it('sem provas mostra como o aluno registra uma', async () => {
    getStudentRaces.mockResolvedValue([]);
    render(<StudentRaces studentId={STUDENT_ID} />);
    expect(
      await screen.findByText(
        'O aluno ainda não registrou provas. Ele pode contar pelo WhatsApp a prova que quer fazer.',
      ),
    ).toBeVisible();
  });

  it('sem permissão mostra o estado de acesso negado', async () => {
    getStudentRaces.mockRejectedValue(
      new ControlCenterApiError(403, 'Seu papel não pode acessar este setor.'),
    );
    render(<StudentRaces studentId={STUDENT_ID} />);
    expect(await screen.findByText('Este setor não faz parte do seu acesso')).toBeVisible();
  });
});
