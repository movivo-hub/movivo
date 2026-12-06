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
  posture: [
    {
      region: 'FEET',
      degree: 'MILD',
      finding: 'Pontas dos pés levemente para fora.',
      seenIn: ['FRONT'],
    },
  ],
  symmetry: null,
  strengths: [],
  photoCount: 4,
  comparisonSummary: null,
  limitations: [],
};

function summary() {
  return screen.getByRole('list', { name: 'Resumo da avaliação física' });
}

function rows(name: string) {
  return within(screen.getByRole('list', { name })).getAllByRole('listitem');
}

describe('PhysiqueSummary', () => {
  it('mostra a gordura estimada, a contagem e todos os grupos e segmentos', () => {
    render(<PhysiqueSummary physique={BASE} />);

    expect(summary()).toHaveTextContent('18,5–22%');
    expect(summary()).toHaveTextContent('ponto médio de 20,3%');
    const counts = within(summary()).getAllByRole('listitem');
    expect(counts[1]).toHaveTextContent('Pontos fortes1grupo muscular');
    expect(counts[2]).toHaveTextContent('Equilibrados0grupos musculares');
    expect(screen.getByText('Fotos lidas:').nextSibling).toHaveTextContent('4');
    expect(screen.getByText('± 1,8 ponto percentual')).toBeVisible();

    const groups = rows('Grupos musculares');
    expect(groups).toHaveLength(9);
    expect(groups[0]).toHaveTextContent('Peitoral');
    expect(groups[0]).toHaveTextContent('Ponto forte');
    expect(groups[1]).toHaveTextContent('A desenvolver');
    expect(groups[2]).toHaveTextContent('Sem leitura');

    const posture = rows('Avaliação postural');
    expect(posture).toHaveLength(7);
    expect(posture.at(-1)).toHaveTextContent('Leve');
    expect(posture.at(-1)).toHaveTextContent('Visto na foto de frente.');
    expect(screen.getByText('Nenhum segmento com alteração marcante.')).toBeVisible();
    expect(screen.queryByText(/avaliação profissional presencial/)).not.toBeInTheDocument();
    expect(screen.getByText('Nenhum destaque na leitura.')).toBeVisible();
    expect(screen.getByText('As fotos não permitiram comparar os lados.')).toBeVisible();
  });

  it('avaliação antiga, sem leitura física, mostra só a gordura e explica', () => {
    render(
      <PhysiqueSummary physique={{ ...BASE, bodyFatRange: null, muscleGroups: [], posture: [] }} />,
    );

    expect(within(summary()).getAllByRole('listitem')).toHaveLength(1);
    expect(summary()).toHaveTextContent('As fotos não permitiram estimar');
    expect(summary()).not.toHaveTextContent('%');
    expect(screen.queryByRole('list', { name: 'Grupos musculares' })).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Avaliação postural' })).not.toBeInTheDocument();
    expect(screen.getByText(/antes da leitura física completa/)).toBeVisible();
    expect(screen.getByText('não estimada')).toBeVisible();
  });

  it('com alteração marcante, destaca e recomenda a avaliação presencial', () => {
    render(
      <PhysiqueSummary
        physique={{
          ...BASE,
          previous: { assessedOn: '2026-08-01', bodyFatRange: { min: 20, max: 24 } },
          comparisonSummary: 'Abdômen mais definido que na avaliação anterior.',
          strengths: ['Peitoral desenvolvido.'],
          limitations: ['Luz lateral na foto de costas.'],
          posture: [
            {
              region: 'SHOULDERS',
              degree: 'NOTABLE',
              finding: 'Um ombro mais alto.',
              seenIn: ['FRONT', 'BACK'],
            },
            { region: 'PELVIS', degree: 'NOTABLE', finding: 'Quadril inclinado.', seenIn: [] },
          ],
        }}
      />,
    );

    expect(screen.getByText('2 segmentos com alteração marcante.')).toBeVisible();
    expect(screen.getByText('Visto na foto de frente, costas.')).toBeVisible();
    expect(screen.getByText(/procure uma avaliação profissional presencial/)).toBeVisible();
    expect(
      screen.getByText(/Ponto médio 1,7 ponto percentual abaixo da avaliação anterior/),
    ).toBeVisible();
    expect(screen.getByText(/dentro da margem de erro/)).toBeVisible();
    expect(screen.getByText('Abdômen mais definido que na avaliação anterior.')).toBeVisible();
    expect(screen.getByText('Peitoral desenvolvido.', { selector: 'span' })).toBeVisible();
    expect(screen.getByText('Luz lateral na foto de costas.')).toBeVisible();
  });
});
