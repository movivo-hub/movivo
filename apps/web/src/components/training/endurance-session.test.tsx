import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { MetricsSummary } from './endurance-session';

describe('MetricsSummary', () => {
  it('mostra tempo e ritmo do jeito que o aluno lê', () => {
    render(
      <MetricsSummary
        metrics={{ distanceMeters: 5_200, movingSeconds: 1_830, avgPaceSecondsPerKm: 352 }}
      />,
    );
    expect(screen.getByText('5,2 km')).toBeInTheDocument();
    expect(screen.getByText('5:52 /km')).toBeInTheDocument();
    expect(screen.getByText('Tempo')).toBeInTheDocument();
  });
});
