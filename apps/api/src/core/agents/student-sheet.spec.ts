import { describe, expect, it } from 'vitest';

import { studentNow } from '../time/student-clock';
import { DAY_TITLE, NOTHING_RECORDED, SHEET_TITLE, studentSheet } from './student-sheet';

const NOW = studentNow(new Date('2026-12-18T12:30:00.000Z'), 'America/Sao_Paulo');

describe('studentSheet', () => {
  it('ficha estável em ordem fixa, item simples numa linha, e o que muda no dia no bloco de hoje', () => {
    const { sheet, day } = studentSheet(
      {
        memory: {
          items: [
            { kind: 'ROUTINE', text: 'Plantão às quintas.' },
            { kind: 'HEALTH', text: 'Joelho', tags: ['dor', 'leve'], detail: { since: '2023' } },
          ],
        },
        training: {
          activePlan: { summary: 'Meia em 2 horas', phases: [] },
          next7Days: [{ date: '2026-12-19', kind: 'LONG_RUN' }],
        },
        goals: { primary: 'RACE_PREPARATION', secondary: ['HYROX_PREPARATION', 'BODY_DEFINITION'] },
        conversation: { summary: 'Combinamos treinar cedo.', replyingTo: 'Qual horário?' },
        observations: { items: [] },
      },
      NOW,
    );

    expect(sheet).toBe(
      [
        SHEET_TITLE,
        '## Perfil e objetivo',
        '### Objetivo\nprimary: RACE_PREPARATION\nsecondary: HYROX_PREPARATION, BODY_DEFINITION',
        '## Plano ativo',
        '### Treino\nactivePlan:\n  summary: Meia em 2 horas',
        '## Memória',
        '### Memória\nitems:\n- kind: ROUTINE; text: Plantão às quintas.\n- kind: HEALTH\n  text: Joelho\n  tags: dor, leve\n  detail:\n    since: 2023',
        '### Conversa\nsummary: Combinamos treinar cedo.',
      ].join('\n\n'),
    );
    expect(day).toBe(
      [
        DAY_TITLE,
        '## Agora\ndata: 2026-12-18\ndiaDaSemana: sexta-feira\nhora: 09:30\nfuso: America/Sao_Paulo',
        '## Agenda e treinos',
        '### Treino\nnext7Days:\n- date: 2026-12-19; kind: LONG_RUN',
        '## Observações recentes',
        '### Conversa\nreplyingTo: Qual horário?',
        `### Observações\n${NOTHING_RECORDED}`,
      ].join('\n\n'),
    );
  });

  it('frases viram itens, falso continua, data vira ISO e vazio some', () => {
    const { sheet } = studentSheet({
      identity: {
        lifeContext: { sleepHoursTypical: 7, notes: null, tags: [] },
        rationale: ['Três corridas por semana.', 'Força para o joelho.'],
        measured: new Date('2026-12-15T09:22:00.000Z'),
        levels: [[1, 2]],
      },
      safety: { healthConsent: false, activeSignals: [] },
      cycle: null,
      preferences: ['Treino de manhã', 'Mensagens curtas'],
      restrictions: 'sem glúten',
    });

    expect(sheet).toContain(
      [
        '### Identidade',
        'lifeContext:',
        '  sleepHoursTypical: 7',
        'rationale:',
        '- Três corridas por semana.',
        '- Força para o joelho.',
        'measured: 2026-12-15T09:22:00.000Z',
        'levels:',
        '- [1,2]',
      ].join('\n'),
    );
    expect(sheet).toContain('### Saúde\nhealthConsent: false');
    expect(sheet).toContain(`### Ciclo menstrual\n${NOTHING_RECORDED}`);
    expect(sheet).toContain('### Preferências\n- Treino de manhã\n- Mensagens curtas');
    expect(sheet).toContain('### Restrições\nsem glúten');
  });

  it('fatia dividida sem nada do dia fica só na ficha, e sem agora o dia não abre com o horário', () => {
    const { sheet, day } = studentSheet({ nutrition: { activePlan: { version: 3 }, today: null } });

    expect(sheet).toContain('### Nutrição\nactivePlan:\n  version: 3');
    expect(day).toBe(DAY_TITLE);
  });
});
