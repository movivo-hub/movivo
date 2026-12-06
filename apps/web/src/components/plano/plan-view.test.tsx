import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { PlanRead } from '@movivo/shared';

import { dayLabel, PlanView } from './plan-view';

const PLAN: PlanRead = {
  firstName: 'Ana',
  student: {
    fullName: 'Ana Souza',
    ageYears: 31,
    initialWeightKg: 68.5,
    heightCm: 165,
    biologicalSex: 'FEMALE',
  },
  strategy: {
    title: 'Recomposição corporal',
    rationale: ['Você quer ganhar massa e tem gordura a perder ao mesmo tempo.'],
    energyStrategy: 'RECOMPOSITION',
    modalityFocus: ['STRENGTH'],
    indicators: [{ key: 'waist', label: 'Cintura', source: 'BODY', direction: 'DECREASE' }],
    reviewAfterWeeks: 6,
    openQuestions: [],
    studentMessage: 'Vamos treinar força e ajustar a alimentação, no seu ritmo.',
  },
  milestones: [
    {
      milestone: {
        indicatorKey: 'waist',
        description: 'Cintura 2 cm menor',
        condition: { kind: 'CHANGE_BY', delta: -2 },
        dueInWeeks: 8,
      },
      dueOn: '2026-12-30',
      status: 'PENDING',
    },
  ],
  tasks: [
    { title: 'Treinar 3 vezes', target: 3, progress: 1, windowEnd: '2026-11-08', status: 'OPEN' },
  ],
  training: {
    version: 1,
    startsOn: '2026-11-04',
    structure: {
      summary: 'Força de corpo inteiro, três vezes por semana.',
      modalityPriorities: [{ modality: 'STRENGTH', priority: 1 }],
      phases: [{ name: 'Base', focus: 'Adaptação', weeks: 4, endsWithDeload: false }],
      sessions: [
        {
          key: 'FORCA_A',
          title: 'Força A',
          purpose: 'Base de força',
          priority: 'KEY',
          weeklyFrequency: 3,
          estimatedMinutes: 50,
          estimatedRpe: 6,
          content: {
            modality: 'STRENGTH',
            focus: 'Corpo todo',
            exercises: [
              {
                exerciseId: 'agachamento_barra',
                name: 'Agachamento com barra',
                sets: 3,
                reps: { min: 8, max: 12 },
                loadStrategy: 'DOUBLE_PROGRESSION',
                rir: 2,
                restSeconds: 90,
              },
            ],
          },
        },
      ],
    },
    upcoming: [
      {
        date: '2026-11-05',
        slot: 'EVENING',
        status: 'PLANNED',
        planSessionKey: 'FORCA_A',
        title: 'Força A',
        modality: 'STRENGTH',
        minutes: 50,
      },
    ],
    baseWeek: [{ weekday: 'THU', slot: 'EVENING', planSessionKey: 'FORCA_A' }],
  },
  nutrition: {
    version: 1,
    startsOn: '2026-11-04',
    structure: {
      strategy: 'RECOMPOSITION',
      summary: 'Proteína distribuída ao longo do dia.',
      trainingDay: {
        energyKcal: { min: 2300, max: 2450 },
        proteinG: 170,
        carbsG: 250,
        fatG: 70,
        fiberG: 35,
        waterMl: 3000,
      },
      restDay: {
        energyKcal: { min: 2100, max: 2250 },
        proteinG: 170,
        carbsG: 200,
        fatG: 70,
        fiberG: 35,
        waterMl: 3000,
      },
      meals: [
        {
          slot: 'BREAKFAST',
          energyShare: 0.5,
          proteinG: 40,
          guidance: 'Comece com proteína.',
          examples: ['Ovos com pão'],
        },
        {
          slot: 'LUNCH',
          energyShare: 0.5,
          proteinG: 50,
          guidance: 'Prato completo.',
          examples: ['Arroz, feijão e frango'],
        },
      ],
      guidelines: ['Beba água ao longo do dia.'],
      supplements: [],
    },
  },
  physique: null,
};

describe('PlanView', () => {
  it('mostra estratégia, metas, treino e alimentação', () => {
    render(<PlanView plan={PLAN} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Plano de Ana' })).toBeInTheDocument();
    const sheet = screen
      .getByRole('heading', { name: 'Informações do aluno' })
      .closest('section') as HTMLElement;
    for (const [label, value] of [
      ['Nome:', 'Ana Souza'],
      ['Idade:', '31 anos'],
      ['Peso inicial:', '68,5 kg'],
      ['Altura:', '165 cm'],
      ['Sexo:', 'Feminino'],
    ]) {
      expect(within(sheet).getByText(label as string).nextElementSibling).toHaveTextContent(
        value as string,
      );
    }
    expect(within(sheet).getByText('Frequência:').nextElementSibling).toHaveTextContent(
      /x por semana/,
    );
    expect(screen.getByRole('heading', { name: 'Recomposição corporal' })).toBeInTheDocument();
    expect(screen.getByText(/Vamos treinar força/)).toBeInTheDocument();
    expect(screen.queryByText(/Você quer ganhar massa/)).not.toBeInTheDocument();
    expect(screen.getByText('Cintura')).toBeInTheDocument();
    expect(screen.getByText('Treinar 3 vezes')).toBeInTheDocument();
    expect(screen.getByText(/Cintura 2 cm menor/)).toBeInTheDocument();
    const exercises = screen.getByRole('table', { name: 'Exercício' });
    const row = within(exercises).getByText('Agachamento com barra').closest('[role="row"]');
    expect(row).toHaveTextContent('3');
    expect(row).toHaveTextContent('8–12 reps');
    expect(row).toHaveTextContent('1 min 30 s');
    expect(within(exercises).getByText(/Carga: dupla progressão/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sua semana base' })).toBeInTheDocument();
  });

  it('separa treino e alimentação em abas com o mesmo padrão e links para o PDF', async () => {
    const user = userEvent.setup();
    render(<PlanView plan={PLAN} pdfBaseUrl="https://api.test/plans/by-token/t/pdf" />);
    const tabs = screen.getByRole('tablist', { name: 'Partes do plano' });
    expect(within(tabs).getByRole('tab', { name: 'Treino' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('link', { name: 'Baixar o PDF do treino' })).toHaveAttribute(
      'href',
      'https://api.test/plans/by-token/t/pdf/treino',
    );
    await user.click(within(tabs).getByRole('tab', { name: 'Alimentação' }));
    const panel = screen.getByRole('tabpanel', { name: 'Alimentação' });
    expect(within(panel).getByRole('heading', { name: 'Metas do dia' })).toBeVisible();
    expect(within(panel).getByRole('heading', { name: 'Café da manhã' })).toBeVisible();
    expect(within(panel).getAllByText('2.300–2.450')).toHaveLength(2);
    expect(within(panel).getAllByText('2.100–2.250')).toHaveLength(2);
    expect(within(panel).getByRole('link', { name: 'Baixar o PDF da alimentação' })).toBeVisible();
    expect(document.getElementById('painel-treino')).not.toBeVisible();
  });

  it('não mostra travessão nos títulos vindos do plano', () => {
    const plan: PlanRead = {
      ...PLAN,
      training: PLAN.training && {
        ...PLAN.training,
        structure: {
          ...PLAN.training.structure,
          sessions: PLAN.training.structure.sessions.map((session) => ({
            ...session,
            title: 'Inferior B — complemento',
          })),
        },
      },
    };
    render(<PlanView plan={plan} />);
    expect(document.body.textContent).not.toContain('—');
    expect(screen.getAllByText(/Inferior B, complemento/).length).toBeGreaterThan(0);
  });

  it('deixa o respaldo dos profissionais e o aviso de segurança visíveis, sem a IA como autora', () => {
    render(<PlanView plan={PLAN} />);
    expect(
      screen.getByText(/profissionais de Educação Física e Nutrição da MOVIVO/),
    ).toBeInTheDocument();
    expect(screen.getByText(/não substituem acompanhamento presencial/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/inteligência artificial|\bIA\b/i);
  });

  it('funciona sem treino ou nutrição ativos', () => {
    render(<PlanView plan={{ ...PLAN, training: null, nutrition: null, strategy: null }} />);
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByText('Informações do treino')).not.toBeInTheDocument();
    expect(screen.queryByText('Informações do plano alimentar')).not.toBeInTheDocument();
  });

  it('mostra a avaliação física por foto só quando o aluno tem uma', () => {
    const { unmount } = render(<PlanView plan={PLAN} />);
    expect(screen.queryByRole('heading', { name: 'Sua avaliação física' })).not.toBeInTheDocument();
    unmount();

    render(
      <PlanView
        plan={{
          ...PLAN,
          physique: {
            assessedOn: '2026-11-11',
            confidence: 'LOW',
            bodyFatRange: { min: 22, max: 28 },
            previous: { assessedOn: '2026-08-01', bodyFatRange: { min: 24, max: 30 } },
            muscleGroups: [
              { region: 'CHEST', status: 'BALANCED', note: 'Volume proporcional aos ombros.' },
              { region: 'QUADS', status: 'STRENGTH', note: 'Volume anterior destacado.' },
              { region: 'GLUTES', status: 'NOT_ASSESSABLE', note: 'O short cobre a região.' },
            ],
            posture: [
              {
                region: 'SHOULDERS',
                degree: 'NOTABLE',
                finding: 'O ombro esquerdo parece mais alto.',
                seenIn: ['FRONT'],
              },
            ],
            symmetry: 'Sem diferenças marcantes de volume.',
            strengths: ['Quadríceps com volume destacado.'],
            photoCount: 4,
            comparisonSummary: null,
            limitations: [],
          },
        }}
      />,
    );
    const section = screen
      .getByRole('heading', { name: 'Sua avaliação física' })
      .closest('section') as HTMLElement;
    const summary = within(section).getByRole('list', { name: 'Resumo da avaliação física' });
    expect(summary).toHaveTextContent('22–28%');
    expect(within(summary).getAllByRole('listitem')).toHaveLength(4);
    expect(within(section).getByText(/24% a 30% em 01\/08\/2026/)).toBeVisible();
    const groups = within(
      within(section).getByRole('list', { name: 'Grupos musculares' }),
    ).getAllByRole('listitem');
    expect(groups[0]).toHaveTextContent('Peitoral');
    expect(groups[0]).toHaveTextContent('Equilibrado');
    expect(groups[5]).toHaveTextContent('Quadríceps');
    expect(groups[5]).toHaveTextContent('Ponto forte');
    expect(groups[7]).toHaveTextContent('Não avaliável');
    const posture = within(
      within(section).getByRole('list', { name: 'Avaliação postural' }),
    ).getAllByRole('listitem');
    expect(posture[1]).toHaveTextContent('Marcante');
    expect(
      within(section).getByText(/procure uma avaliação profissional presencial/),
    ).toBeVisible();
    expect(within(section).getByText(/Ninguém da equipe vê as suas fotos/)).toBeVisible();
    expect(document.body.textContent).not.toMatch(/inteligência artificial|\bIA\b/i);
    expect(document.body.textContent).not.toContain('—');
  });

  it('ficha de plano só de alimentação, sem dados do aluno', () => {
    render(
      <PlanView
        plan={{
          ...PLAN,
          firstName: null,
          student: null,
          strategy: null,
          milestones: [],
          tasks: [],
          training: null,
        }}
      />,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Seu plano' })).toBeInTheDocument();
    const sheet = screen
      .getByRole('heading', { name: 'Informações do aluno' })
      .closest('section') as HTMLElement;
    const valueOf = (label: string) => within(sheet).getByText(`${label}:`).nextElementSibling;
    for (const label of ['Nome', 'Idade', 'Objetivo', 'Peso inicial', 'Altura', 'Sexo']) {
      expect(valueOf(label)).toHaveTextContent('–');
    }
    expect(valueOf('Estratégia')).toHaveTextContent('Recomposição corporal');
    expect(valueOf('Refeições por dia')).toHaveTextContent('2');
    expect(valueOf('Data início do protocolo')).toHaveTextContent('04/11/2026');
    expect(valueOf('Data final do protocolo')).toHaveTextContent('–');
    expect(screen.queryByText('Sua estratégia')).not.toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Metas do dia' })).toBeInTheDocument();
  });

  it('ficha sem treino nem alimentação e com estratégia desconhecida', () => {
    const { unmount } = render(
      <PlanView plan={{ ...PLAN, training: null, nutrition: null, strategy: null }} />,
    );
    const valueOf = (label: string) =>
      within(
        screen
          .getByRole('heading', { name: 'Informações do aluno' })
          .closest('section') as HTMLElement,
      ).getByText(`${label}:`).nextElementSibling;
    expect(valueOf('Estratégia')).toHaveTextContent('–');
    expect(valueOf('Refeições por dia')).toHaveTextContent('–');
    expect(valueOf('Data início do protocolo')).toHaveTextContent('–');
    unmount();

    render(
      <PlanView
        plan={{
          ...PLAN,
          training: null,
          nutrition: PLAN.nutrition && {
            ...PLAN.nutrition,
            structure: {
              ...PLAN.nutrition.structure,
              strategy: 'CUSTOM' as NonNullable<PlanRead['nutrition']>['structure']['strategy'],
            },
          },
        }}
      />,
    );
    expect(valueOf('Estratégia')).toHaveTextContent('–');
  });

  it('ficha de plano só de treino usa o primeiro nome e mesociclo vazio', () => {
    render(
      <PlanView
        plan={{
          ...PLAN,
          student: {
            fullName: '  ',
            ageYears: null,
            initialWeightKg: null,
            heightCm: null,
            biologicalSex: null,
          },
          strategy: PLAN.strategy && { ...PLAN.strategy, indicators: [] },
          milestones: [],
          tasks: [],
          nutrition: null,
          training: PLAN.training && {
            ...PLAN.training,
            structure: { ...PLAN.training.structure, phases: [] },
          },
        }}
      />,
    );
    const valueOf = (label: string) =>
      within(
        screen
          .getByRole('heading', { name: 'Informações do aluno' })
          .closest('section') as HTMLElement,
      ).getByText(`${label}:`).nextElementSibling;
    expect(valueOf('Nome')).toHaveTextContent('Ana');
    expect(valueOf('Mesociclo')).toHaveTextContent('–');
    expect(valueOf('Frequência')).toHaveTextContent('3x por semana');
    expect(screen.getByText('Sua estratégia')).toBeInTheDocument();
    expect(screen.queryByText('O que vamos acompanhar')).not.toBeInTheDocument();
    expect(screen.queryByText('Suas metas')).not.toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });

  it('metas sem estratégia ocupam o bloco sozinhas', () => {
    render(<PlanView plan={{ ...PLAN, strategy: null }} />);
    expect(screen.getByText('Suas metas')).toBeInTheDocument();
    expect(screen.queryByText('Sua estratégia')).not.toBeInTheDocument();
  });

  it('formata o dia sem deslocar a data por fuso', () => {
    expect(dayLabel('2026-11-04', 'EVENING')).toBe('quarta, 04/11 · à noite');
    expect(dayLabel('2026-11-08', 'ANY')).toBe('domingo, 08/11');
  });
});
