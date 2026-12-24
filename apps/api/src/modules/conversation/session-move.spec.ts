import { describe, expect, it } from 'vitest';

import {
  dayLabel,
  nearestFreeDay,
  resolveDay,
  resolveSession,
  saysCannotTrain,
  type WeekSession,
} from './session-move';

const TODAY = '2026-11-25';
const week: WeekSession[] = [
  {
    scheduledSessionId: '1',
    planSessionKey: 'LOWER_A',
    title: 'Membros Inferiores A',
    date: '2026-11-25',
    slot: 'MORNING',
  },
  {
    scheduledSessionId: '2',
    planSessionKey: 'UPPER_A',
    title: 'Superior A — peito e costas',
    date: '2026-11-26',
    slot: 'MORNING',
  },
  {
    scheduledSessionId: '3',
    planSessionKey: 'B',
    title: 'Treino B — glúteos e posterior',
    date: '2026-11-27',
    slot: 'MORNING',
  },
  {
    scheduledSessionId: '4',
    planSessionKey: 'RUN_EASY',
    title: 'Corrida leve',
    date: '2026-11-28',
    slot: 'ANY',
  },
];

describe('dia de destino', () => {
  it.each([
    ['hoje', '2026-11-25'],
    ['amanhã', '2026-11-26'],
    ['pra sexta', '2026-11-27'],
    ['sábado', '2026-11-28'],
    ['segunda', '2026-11-30'],
  ])('"%s" → %s', (text, expected) => {
    expect(resolveDay(text, TODAY)).toBe(expected);
  });
  it('sem dia', () => expect(resolveDay('quando der', TODAY)).toBeNull());
});

describe('treino citado', () => {
  it('pela letra', () => {
    const m = resolveSession('o treino B', week, TODAY);
    expect(m.kind === 'HIT' && m.session.planSessionKey).toBe('B');
  });
  it('pelo dia', () => {
    const m = resolveSession('o treino de hoje', week, TODAY);
    expect(m.kind === 'HIT' && m.session.planSessionKey).toBe('LOWER_A');
    const q = resolveSession('o de quinta', week, TODAY);
    expect(q.kind === 'HIT' && q.session.planSessionKey).toBe('UPPER_A');
  });
  it('pelo grupo', () => {
    const m = resolveSession('superior', week, TODAY);
    expect(m.kind === 'HIT' && m.session.planSessionKey).toBe('UPPER_A');
    const p = resolveSession('peito', week, TODAY);
    expect(p.kind === 'HIT' && p.session.planSessionKey).toBe('UPPER_A');
    const r = resolveSession('a corrida', week, TODAY);
    expect(r.kind === 'HIT' && r.session.planSessionKey).toBe('RUN_EASY');
  });
  it('perna casa dois treinos de inferiores: pergunta qual', () => {
    expect(resolveSession('perna', week, TODAY).kind).toBe('AMBIGUOUS');
  });
  it('reconhece quando ele não pode treinar no dia', () => {
    for (const text of [
      'amanhã não consigo treinar, passa pra sábado',
      'quinta não vou poder, joga pra sexta',
      'amanhã tenho um compromisso',
    ]) {
      expect(saysCannotTrain(text)).toBe(true);
    }
    expect(saysCannotTrain('passa o treino de amanhã para sábado')).toBe(false);
  });
  it('dia livre mais perto do pedido, sem hoje nem o dia de que ele saiu', () => {
    const taken = [{ ...(week[0] as WeekSession), date: '2026-11-28' }];
    expect(nearestFreeDay('2026-11-28', '2026-11-26', taken, TODAY)).toBe('2026-11-27');
    expect(nearestFreeDay('2026-11-29', '2026-11-28', [], '2026-11-28')).toBeNull();
  });
  it('rótulo do dia', () => {
    expect(dayLabel('2026-11-25', TODAY)).toBe('hoje');
    expect(dayLabel('2026-11-26', TODAY)).toBe('amanhã');
    expect(dayLabel('2026-11-27', TODAY)).toBe('sexta');
  });
});
