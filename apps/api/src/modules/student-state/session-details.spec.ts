import { describe, expect, it } from 'vitest';

import { hyroxSessionContentSchema, runningSessionContentSchema } from '@movivo/shared';

import { sessionDetails } from './session-details';

describe('detalhes da sessão para o chat', () => {
  it('descreve a corrida com blocos, distâncias, tempos, zonas e ritmo de referência', () => {
    const content = runningSessionContentSchema.parse({
      modality: 'RUNNING',
      kind: 'INTERVALS',
      segments: [
        { type: 'WARMUP', durationSeconds: 900, target: { by: 'ZONE', zone: 'Z2' } },
        {
          type: 'WORK',
          repeat: 6,
          distanceMeters: 800,
          target: { by: 'PACE', secondsPerKm: { min: 260, max: 270 } },
        },
        {
          type: 'STEADY',
          distanceMeters: 5000,
          target: { by: 'ZONE', zone: 'Z2' },
          paceReference: { secondsPerKm: { min: 345, max: 375 }, treadmill: false },
        },
      ],
    });

    const details = sessionDetails(content);

    expect(details[0]).toBe('Intervalado');
    expect(details).toContain('Aquecimento: 15 min · zona 2');
    expect(details).toContain('Estímulo: 6 × 800 m · ritmo 4:20–4:30/km');
    expect(details.at(-1)).toMatch(/^Contínuo: 5 km · zona 2 \(ref\. ~5:45–6:15\/km/);
  });

  it('descreve o HYROX com voltas, corridas e estações com carga', () => {
    const content = hyroxSessionContentSchema.parse({
      modality: 'HYROX',
      kind: 'COMPROMISED_RUNNING',
      rounds: 3,
      blocks: [
        { type: 'RUN', distanceMeters: 1000, target: { by: 'ZONE', zone: 'Z3' } },
        { type: 'STATION', station: 'WALL_BALLS', reps: 20, loadKg: 6 },
        { type: 'REST', durationSeconds: 90 },
      ],
    });

    expect(sessionDetails(content)).toEqual([
      '3 voltas pelo circuito:',
      'Corrida 1 km · zona 3',
      'Wall balls: 20 reps (6 kg)',
      'Pausa 90 s',
    ]);
  });

  it('corta sessões longas no limite de linhas e de caracteres', () => {
    const content = hyroxSessionContentSchema.parse({
      modality: 'HYROX',
      kind: 'SIMULATION',
      blocks: Array.from({ length: 24 }, () => ({
        type: 'RUN',
        distanceMeters: 1000,
        target: { by: 'RPE', rpe: { min: 6, max: 7 } },
        paceReference: { secondsPerKm: { min: 300, max: 330 }, treadmill: false },
      })),
    });

    const details = sessionDetails(content);

    expect(details.length).toBeLessThanOrEqual(12);
    expect(details.join('').length).toBeLessThanOrEqual(700);
    expect(details.length).toBeLessThan(12);
  });
});
