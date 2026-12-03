import { describe, expect, it } from 'vitest';

import {
  describeFieldPath,
  formatAgentFailure,
  humanizeCaseSummary,
  splitAgentFailure,
} from './agent-failure';

describe('describeFieldPath', () => {
  it('traduz caminhos de campo, contando a partir de 1', () => {
    expect(describeFieldPath('meals.0.options.1.items.4.swaps.0')).toBe(
      'Refeição 1 · opção 2 · alimento 5 · substituição 1',
    );
    expect(describeFieldPath('meals')).toBe('Refeições');
    expect(describeFieldPath('sessions.0.content.exercises')).toBe('Sessão 1 · exercícios');
    expect(describeFieldPath('strategy.energyStrategy')).toBe('Estratégia · estratégia de energia');
    expect(describeFieldPath('(raiz)')).toBe('Resposta do agente');
  });

  it('campo desconhecido nunca aparece cru', () => {
    expect(describeFieldPath('fooBar')).toBe('Protocolo');
    expect(describeFieldPath('meals.2.fooBar')).toBe('Refeição 3');
  });
});

describe('falha de geração', () => {
  it('formato novo: etapa em português e um problema por linha', () => {
    const summary = formatAgentFailure('nutrition.build_plan', [
      { path: 'meals', message: 'a proteína das refeições soma 134 g; a meta é 98 g' },
      { path: 'meals.0.options.0', message: 'a opção tem 25.7 g de proteína' },
    ]);
    expect(summary).not.toMatch(/nutrition\.build_plan|meals/);
    expect(splitAgentFailure(summary)).toEqual({
      headline:
        'Não foi possível gerar o plano automaticamente: a etapa “Nutrição: montar o plano alimentar” não produziu uma proposta válida.',
      problems: [
        'Refeições: a proteína das refeições soma 134 g; a meta é 98 g',
        'Refeição 1 · opção 1: a opção tem 25.7 g de proteína',
      ],
    });
  });

  it('formato antigo gravado: traduz e não quebra o problema que tem ";"', () => {
    const legacy =
      'Não foi possível gerar o plano automaticamente: o agente nutrition.build_plan não produziu uma saída válida: meals: a proteína das refeições soma 134 g; a meta de um dia de descanso é 98 g; meals.0.options.0: a opção tem 25.7 g de proteína';
    const { headline, problems } = splitAgentFailure(legacy);
    expect(headline).toContain('“Nutrição: montar o plano alimentar”');
    expect(headline).not.toContain('nutrition.build_plan');
    expect(problems).toEqual([
      'Refeições: a proteína das refeições soma 134 g; a meta de um dia de descanso é 98 g',
      'Refeição 1 · opção 1: a opção tem 25.7 g de proteína',
    ]);
    expect(humanizeCaseSummary(legacy)).not.toMatch(/nutrition\.build_plan|meals/);
  });

  it('resumo que não é de falha fica intacto', () => {
    expect(humanizeCaseSummary('Troca de exercício pedida pelo aluno')).toBe(
      'Troca de exercício pedida pelo aluno',
    );
  });
});

describe('códigos internos no resumo do caso', () => {
  it('ação, nível de autonomia e sinal de segurança viram português', () => {
    expect(
      humanizeCaseSummary(
        'Protocolo gerado pela IA aguardando revisão. política de autonomia v1: PUBLISH_TRAINING_PLAN = AUTO mudança no protocolo',
      ),
    ).toBe(
      'Protocolo gerado pela IA aguardando revisão. Política de autonomia (versão 1): publicar o protocolo de treino é automático mudança no protocolo',
    );
    expect(humanizeCaseSummary('Sinal de segurança: SEVERE_PAIN (URGENT). Meu joelho dói')).toBe(
      'Sinal de segurança: Dor forte (urgente). Meu joelho dói',
    );
    expect(
      humanizeCaseSummary('Mudança da IA no protocolo aguardando revisão (SUBSTITUTE_EXERCISE).'),
    ).toBe('Mudança da IA no protocolo aguardando revisão (trocar exercício).');
    expect(humanizeCaseSummary('A política exige decisão humana para RESCHEDULE_WEEK.')).toBe(
      'A política exige decisão humana para reorganizar a semana.',
    );
  });
});

describe('textos dos alertas', () => {
  it('fluxo da auditoria, abordagem dos agentes e parênteses vazios em português', () => {
    expect(
      humanizeCaseSummary(
        'Auditoria de qualidade: mensagem do fluxo training merece revisão (mensagem repetida).',
      ),
    ).toBe(
      'Auditoria de qualidade: mensagem de acompanhamento do treino merece revisão (mensagem repetida).',
    );
    expect(
      humanizeCaseSummary(
        'Aluno sem nenhum sinal há 9 dias (degrau 3 da escada de silêncio). Abordagem dos agentes: WARM_CHECK_IN. Ele sumiu.',
      ),
    ).toBe(
      'Aluno sem nenhum sinal há 9 dias (degrau 3 da escada de silêncio). Abordagem dos agentes: contato acolhedor. Ele sumiu.',
    );
    expect(
      humanizeCaseSummary('Resposta retida por regra de segurança dos profissionais ().'),
    ).toBe('Resposta retida por regra de segurança dos profissionais.');
    expect(
      humanizeCaseSummary(
        'A política exige decisão humana para RESCHEDULE_WEEK. o aluno pediu revisão humana',
      ),
    ).toBe(
      'A política exige decisão humana para reorganizar a semana. O aluno pediu revisão humana',
    );
    expect(humanizeCaseSummary('mudanças aguardam a equipe Proposta: reorganizar.')).toBe(
      'mudanças aguardam a equipe. Proposta: reorganizar.',
    );
  });
});
