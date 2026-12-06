import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { PlanPhysique } from '@movivo/shared';

import { PhysiqueSummary } from './physique-summary';

const BASE: PlanPhysique = {
  assessedOn: '2026-11-11',
  confidence: 'MEDIUM',
  bodyFatRange: { min: 18.5, max: 22 },
  previous: null,
  muscleGroups: [
    { region: 'BACK', status: 'TO_DEVELOP', note: 'Pouco volume nas costas.' },
    { region: 'CHEST', status: 'STRENGTH', note: 'Peitoral desenvolvido.' },
  ],
  notablePosture: [],
  symmetry: null,
  strengths: [],
};

function summary() {
  return screen.getByRole('list', { name: 'Resumo da avaliação física' });
}

describe('PhysiqueSummary', () => {
  it('primeira avaliação mostra a faixa estimada e a contagem por grupo', () => {
    render(<PhysiqueSummary physique={BASE} />);

    expect(summary()).toHaveTextContent('18,5–22%');
    expect(summary()).toHaveTextContent('Faixa estimada pelas fotos');
    const counts = within(summary()).getAllByRole('listitem');
    expect(counts[1]).toHaveTextContent('Pontos fortes1grupo muscular');
    expect(counts[2]).toHaveTextContent('Equilibrados0grupos musculares');
    const groups = within(screen.getByRole('list', { name: 'Grupos musculares' })).getAllByRole(
      'listitem',
    );
    expect(groups[0]).toHaveTextContent('Ponto forte');
    expect(groups[1]).toHaveTextContent('A desenvolver');
    expect(screen.queryByText('O que se destaca')).not.toBeInTheDocument();
    expect(screen.queryByText('Simetria')).not.toBeInTheDocument();
    expect(screen.queryByText(/postura/)).not.toBeInTheDocument();
  });

  it('sem faixa de gordura nem grupos avaliados mostra só o que existe', () => {
    render(
      <PhysiqueSummary
        physique={{
          ...BASE,
          bodyFatRange: null,
          previous: { assessedOn: '2026-08-01', bodyFatRange: { min: 20, max: 24 } },
          muscleGroups: [],
          symmetry: 'Lados equilibrados.',
        }}
      />,
    );

    expect(within(summary()).getAllByRole('listitem')).toHaveLength(1);
    expect(summary()).toHaveTextContent('–');
    expect(summary()).toHaveTextContent('As fotos não permitiram estimar');
    expect(summary()).not.toHaveTextContent('%');
    expect(screen.queryByRole('list', { name: 'Grupos musculares' })).not.toBeInTheDocument();
    expect(screen.getByText('Simetria')).toBeVisible();
    expect(screen.queryByText('O que se destaca')).not.toBeInTheDocument();
  });

  it('com destaques e mais de um ponto de postura, recomenda a avaliação presencial', () => {
    render(
      <PhysiqueSummary
        physique={{
          ...BASE,
          strengths: ['Peitoral desenvolvido.'],
          notablePosture: [
            { region: 'SHOULDERS', finding: 'Um ombro mais alto.' },
            { region: 'PELVIS', finding: 'Quadril inclinado.' },
          ],
        }}
      />,
    );

    expect(screen.getByText('O que se destaca')).toBeVisible();
    expect(screen.getByText('Pontos de atenção na postura')).toBeVisible();
    expect(screen.getByText(/procure uma avaliação profissional presencial/)).toBeVisible();
  });
});
