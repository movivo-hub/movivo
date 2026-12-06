import { treadmillSpeedLabel } from '@movivo/shared';
import { describe, expect, it } from 'vitest';

import { referenceLabels, targetLabel, volume } from './plan-format';

describe('volume do bloco de corrida', () => {
  it.each([
    [5000, undefined, '5 km'],
    [1500, undefined, '1,5 km'],
    [400, undefined, '400 m'],
    [undefined, 600, '10 min'],
    [undefined, 90, '90 s'],
    [undefined, 45, '45 s'],
    [undefined, undefined, '0 s'],
  ])('%s m e %s s viram %s', (meters, seconds, expected) => {
    expect(volume(meters, seconds)).toBe(expected);
  });
});

describe('alvo do bloco de corrida', () => {
  it('descreve cada tipo de alvo', () => {
    expect(targetLabel({ by: 'ZONE', zone: 'Z2' })).toBe('zona 2');
    expect(targetLabel({ by: 'PACE', secondsPerKm: { min: 300, max: 330 } })).toBe(
      'ritmo 5:00–5:30/km',
    );
    expect(targetLabel({ by: 'HEART_RATE', bpm: { min: 130, max: 145 } })).toBe('FC 130–145 bpm');
    expect(targetLabel({ by: 'RPE', rpe: { min: 5, max: 6 } })).toBe('esforço 5–6/10');
  });
});

describe('ritmo e velocidade de referência', () => {
  it('sem referência mostra traço nos dois', () => {
    expect(referenceLabels(undefined)).toEqual({ pace: '–', speed: '–' });
  });

  it('mostra o ritmo aproximado e a velocidade da esteira', () => {
    const range = { min: 300, max: 360 };
    expect(referenceLabels({ secondsPerKm: range, treadmill: true })).toEqual({
      pace: '~5:00–6:00',
      speed: `~${treadmillSpeedLabel(range).replace(' km/h', '')}`,
    });
    expect(referenceLabels({ secondsPerKm: { min: 300, max: 300 }, treadmill: false }).pace).toBe(
      '~5:00',
    );
  });

  it('não repete o ritmo quando o próprio alvo já é ritmo', () => {
    const target = { by: 'PACE', secondsPerKm: { min: 300, max: 330 } } as const;
    expect(
      referenceLabels({ secondsPerKm: { min: 300, max: 330 }, treadmill: false }, target).pace,
    ).toBe('–');
  });
});
