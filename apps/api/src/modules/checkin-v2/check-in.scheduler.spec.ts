import { beforeEach, describe, expect, it, vi } from 'vitest';

const loadEligibleStudents = vi.hoisted(() => vi.fn());
vi.mock('../training/eligibility', async (original) => ({
  ...(await original<object>()),
  loadEligibleStudents,
}));

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import { trainingPlans } from '../../core/database/schema';
import { CheckInScheduler } from './check-in.scheduler';

const USER = 'e3f9286c-7372-4f53-8b25-401b2d161c14';
const LAST_SUNDAY = new Date('2027-01-10T15:00:00-03:00');
const EARLIER_SUNDAY = new Date('2027-01-03T15:00:00-03:00');
const PLAN = { id: 't1', startsOn: '2026-12-12', structure: { phases: [{ weeks: 4 }] } };

function build() {
  const checkIns = { open: vi.fn().mockResolvedValue(undefined) };
  const enqueue = vi.fn().mockResolvedValue(undefined);
  const scheduler = new CheckInScheduler(
    {} as never,
    { enqueue } as never,
    fakeTransaction([[trainingPlans, [PLAN]]]).db,
    checkIns as never,
    { shortUrl: vi.fn().mockResolvedValue('https://movivo.test/check-in/x') } as never,
    { allows: vi.fn().mockResolvedValue(true) } as never,
    { exists: vi.fn().mockResolvedValue(0), set: vi.fn() } as never,
    { forUser: (...parts: string[]) => parts.join(':') } as never,
    { setContext: vi.fn(), warn: vi.fn() } as never,
  );
  return { scheduler, checkIns, enqueue };
}

beforeEach(() => {
  loadEligibleStudents
    .mockReset()
    .mockResolvedValue([{ userId: USER, name: 'Ana Souza', timezone: 'America/Sao_Paulo' }]);
});

describe('check-in de domingo no fim do ciclo', () => {
  it('no domingo em que o ciclo termina sai só a reavaliação, sem dois formulários no mesmo dia', async () => {
    const { scheduler, checkIns, enqueue } = build();
    await expect(scheduler.scan(LAST_SUNDAY)).resolves.toMatchObject({ sent: 0 });
    expect(checkIns.open).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('nos outros domingos, ou quando a equipe manda enviar, o check-in sai', async () => {
    const regular = build();
    await expect(regular.scheduler.scan(EARLIER_SUNDAY)).resolves.toMatchObject({ sent: 1 });
    expect(regular.enqueue.mock.calls[0]?.[2]).toMatchObject({
      text: expect.stringContaining('Ana, hora do check-in da semana'),
    });
    const forced = build();
    await expect(forced.scheduler.scan(LAST_SUNDAY, { force: true })).resolves.toMatchObject({
      sent: 1,
    });
  });
});
