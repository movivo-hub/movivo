import { ControlCenterCapability as Capability } from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import { CAPABILITIES_KEY } from '../../auth/capabilities.decorator';
import { AiQualityController } from './ai-quality.controller';
import { AiQualityService } from './ai-quality.service';

const NOW = new Date('2026-12-21T15:00:00.000Z');
const NO_COST = { totalBrl: 0, students: 0, averageBrl: null, medianBrl: null, p95Brl: null };

function setup(results: unknown[][]) {
  const tx = { execute: vi.fn(async () => results.shift()) };
  const db = { runAsSystem: vi.fn((work: (t: unknown) => unknown) => work(tx)) };
  return new AiQualityService(db as never);
}

describe('AiQualityService', () => {
  it('junta chat e chamadas na mesma semana e separa o texto fixo por motivo', async () => {
    const { data, meta } = await setup([
      [],
      [{ week: '2026-12-14', replies: 10, fixedReplies: 2 }],
      [
        { kind: 'CHAT_REPLY', total: 8 },
        { kind: 'FIXED_TECHNICAL', total: 2 },
      ],
      [
        { week: '2026-12-14', calls: 40, corrections: 4, costBrl: 1.5, students: 3 },
        { week: '2026-12-21', calls: 5, corrections: 0, costBrl: 0.1, students: 1 },
      ],
      [],
      [NO_COST],
    ]).overview(30, NOW);

    expect(data.periodDays).toBe(30);
    expect(data.chat).toEqual({ replies: 10, fixed: [{ kind: 'FIXED_TECHNICAL', total: 2 }] });
    expect(data.weeks).toEqual([
      {
        week: '2026-12-21',
        replies: 0,
        fixedReplies: 0,
        calls: 5,
        corrections: 0,
        costBrl: 0.1,
        students: 1,
      },
      {
        week: '2026-12-14',
        replies: 10,
        fixedReplies: 2,
        calls: 40,
        corrections: 4,
        costBrl: 1.5,
        students: 3,
      },
    ]);
    expect(meta.generatedAt).toBe(NOW.toISOString());
  });

  it('exige leitura do sistema e cai no período padrão quando vem outro', async () => {
    const overview = vi.fn();
    const controller = new AiQualityController({ overview } as never);
    controller.overview('45');
    controller.overview('90');
    expect(overview.mock.calls).toEqual([[30], [90]]);
    expect(Reflect.getMetadata(CAPABILITIES_KEY, AiQualityController.prototype.overview)).toEqual([
      Capability.SYSTEM_READ,
    ]);
  });
});
