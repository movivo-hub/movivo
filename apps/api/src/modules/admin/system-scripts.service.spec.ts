import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ControlCenterRole } from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import type { TenantDatabase } from '../../core/database/tenant-database.service';
import type { AuthenticatedUser } from '../auth/jwt.strategy';
import type { QueueManager } from '../jobs/queue-manager.service';
import type { ComplementaryCampaignService } from '../anamnesis/complementary-campaign.service';
import type { ExerciseCatalogProvider } from '../catalog/exercises/exercise-catalog-provider.service';
import type { AuditService } from './audit.service';
import type { FinanceService } from './finance.service';
import { SystemScriptsService } from './system-scripts.service';

const ADMIN: AuthenticatedUser = {
  userId: '11111111-1111-4111-8111-111111111111',
  role: ControlCenterRole.ADMIN,
  jti: '22222222-2222-4222-8222-222222222222',
};
const ENGINEER: AuthenticatedUser = { ...ADMIN, role: ControlCenterRole.ENGINEERING };

function fakeJob(
  data: Record<string, unknown>,
  state: {
    processedOn?: number;
    finishedOn?: number;
    failedReason?: string;
    returnvalue?: unknown;
  },
) {
  return { data, timestamp: 1_000, ...state };
}

function setup(
  jobs: unknown[] = [],
  { schedulers = [] as unknown[], auditRows = [] as unknown[] } = {},
) {
  const getJobs = vi.fn(async () => jobs);
  const getJobSchedulers = vi.fn(async () => schedulers);
  const enqueue = vi.fn(async () => 'job-1');
  const queues = {
    get: vi.fn(() => ({ getJobs, getJobSchedulers })),
    enqueue,
  } as unknown as QueueManager;
  const chain: Record<string, unknown> = {};
  for (const name of ['from', 'leftJoin', 'where', 'orderBy']) chain[name] = () => chain;
  chain.limit = async () => auditRows;
  const tx = { select: () => chain };
  const db = {
    runAsSystem: vi.fn((cb: (value: unknown) => Promise<unknown>) => cb(tx)),
  } as unknown as TenantDatabase;
  const append = vi.fn(async () => undefined);
  const audit = { append } as unknown as AuditService;
  const materializeRecurring = vi.fn(async () => ({ data: { created: 2 } }));
  const finance = { materializeRecurring } as unknown as FinanceService;
  const refresh = vi.fn(async () => undefined);
  const catalog = { refresh } as unknown as ExerciseCatalogProvider;
  const campaignRun = vi.fn(async () => ({ invited: 3, failed: 0 }));
  const campaign = { run: campaignRun } as unknown as ComplementaryCampaignService;
  const service = new SystemScriptsService(queues, db, audit, finance, catalog, campaign);
  return { service, enqueue, getJobs, append, materializeRecurring, refresh, campaignRun };
}

describe('SystemScriptsService.list', () => {
  it('lista crons, rotinas e scripts de terminal; terminal nunca é executável', async () => {
    const { service } = setup();
    const { data } = await service.list(ADMIN);
    const byKind = (kind: string) => data.scripts.filter((script) => script.kind === kind);

    expect(byKind('CRON').map((script) => script.id)).toEqual([
      'training-daily-scan',
      'plan-rollover-scan',
      'knowledge-research-weekly',
      'race-scan',
      'specialist-follow-up-scan',
      'meal-routine-scan',
      'care-scan',
      'cycle-reassessment-scan',
      'weekly-check-in-scan',
      'weekly-review-scan',
      'subscription-period-scan',
      'system-watch',
      'outbox-relay-scan',
    ]);
    expect(byKind('ROUTINE')).toHaveLength(3);
    expect(byKind('TERMINAL').length).toBeGreaterThan(0);
    for (const script of byKind('TERMINAL')) {
      expect(script.runnable).toBe(false);
      expect(script.command).toBeTruthy();
    }
  });

  it('mostra a última execução manual com o resumo do resultado', async () => {
    const { service } = setup([
      fakeJob(
        { kind: 'SCAN', manual: true, scriptId: 'training-daily-scan' },
        {
          processedOn: 2_000,
          finishedOn: 3_000,
          returnvalue: { status: 'SCANNED', eligible: 10, sent: 4 },
        },
      ),
      fakeJob(
        { kind: 'SCAN' },
        { processedOn: 9_000, finishedOn: 9_500, returnvalue: { sent: 99 } },
      ),
    ]);
    const { data } = await service.list(ADMIN);
    const workout = data.scripts.find((script) => script.id === 'training-daily-scan');

    expect(workout?.lastRun).toEqual({
      state: 'COMPLETED',
      at: new Date(3_000).toISOString(),
      summary: '10 elegíveis · 4 na fila de envio',
    });
  });

  it('marca a rotina financeira como não executável para quem não tem as permissões financeiras', async () => {
    const { service } = setup();
    const { data } = await service.list(ENGINEER);
    const finance = data.scripts.find((script) => script.id === 'finance-recurring-expenses');
    expect(finance?.runnable).toBe(false);
    expect(finance?.notRunnableReason).toMatch(/financeiras/);
  });
});

describe('SystemScriptsService.run', () => {
  it('enfileira o cron na própria fila com force, sem tocar no agendamento, e audita', async () => {
    const { service, enqueue, append } = setup();
    const { data } = await service.run(ADMIN, 'training-daily-scan');

    expect(data.status).toBe('ENQUEUED');
    expect(enqueue).toHaveBeenCalledWith(
      'training-daily',
      'manual-daily-training-scan',
      expect.objectContaining({
        kind: 'SCAN',
        force: true,
        manual: true,
        requestedBy: ADMIN.userId,
      }),
      { jobId: expect.stringMatching(/^manual-training-daily-scan-/) },
    );
    expect(append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        actorId: ADMIN.userId,
        action: 'system.script.run',
        changes: { script: 'training-daily-scan', kind: 'CRON', status: 'ENQUEUED', targets: 0 },
      }),
    );
  });

  it('recusa uma segunda execução enquanto a manual anterior está em andamento', async () => {
    const { service, enqueue } = setup([
      fakeJob(
        { kind: 'SCAN', manual: true, scriptId: 'subscription-period-scan' },
        { processedOn: 2_000 },
      ),
    ]);
    await expect(service.run(ADMIN, 'subscription-period-scan')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('permite nova execução depois que a anterior terminou', async () => {
    const { service, enqueue } = setup([
      fakeJob(
        { kind: 'SCAN', manual: true, scriptId: 'subscription-period-scan' },
        { processedOn: 2_000, finishedOn: 3_000, returnvalue: { created: 0 } },
      ),
    ]);
    await service.run(ADMIN, 'subscription-period-scan');
    expect(enqueue).toHaveBeenCalledOnce();
  });

  it('executa a atualização do catálogo de exercícios na hora', async () => {
    const { service, refresh, append } = setup();
    const { data } = await service.run(ADMIN, 'exercise-catalog-refresh');
    expect(refresh).toHaveBeenCalledOnce();
    expect(data.status).toBe('COMPLETED');
    expect(append).toHaveBeenCalledOnce();
  });

  it('dispara a campanha da anamnese complementar e informa quantos convites saíram', async () => {
    const { service, campaignRun, append } = setup();
    const { data } = await service.run(ADMIN, 'complementary-anamnesis-campaign');
    expect(campaignRun).toHaveBeenCalledOnce();
    expect(data.status).toBe('COMPLETED');
    expect(data.message).toMatch(/3 convite/);
    expect(append).toHaveBeenCalledOnce();
  });

  it('executa as despesas recorrentes só com permissão financeira', async () => {
    const { service, materializeRecurring } = setup();
    const { data } = await service.run(ADMIN, 'finance-recurring-expenses');
    expect(materializeRecurring).toHaveBeenCalledWith(ADMIN);
    expect(data.message).toMatch(/2 despesa/);

    await expect(service.run(ENGINEER, 'finance-recurring-expenses')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(materializeRecurring).toHaveBeenCalledOnce();
  });

  it('recusa script de terminal e id inexistente, sem auditar', async () => {
    const { service, append } = setup();
    await expect(service.run(ADMIN, 'reset-staff-mfa')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.run(ADMIN, 'nao-existe')).rejects.toBeInstanceOf(NotFoundException);
    expect(append).not.toHaveBeenCalled();
  });
});

describe('SystemScriptsService.list: agenda, execução automática e histórico', () => {
  it('mostra o próximo disparo e a última execução automática de cada cron', async () => {
    const auto = {
      ...fakeJob(
        { kind: 'SCAN' },
        { processedOn: 2_000, finishedOn: 3_000, returnvalue: { sent: 4 } },
      ),
      repeatJobKey: 'weekly-review-scan',
    };
    const { service } = setup([auto], {
      schedulers: [
        { key: 'weekly-review-scan', id: 'weekly-review-scan', next: 1_800_000_000_000 },
      ],
    });
    const { data } = await service.list(ADMIN);
    const weekly = data.scripts.find((script) => script.id === 'weekly-review-scan');
    expect(weekly?.nextRunAt).toBe(new Date(1_800_000_000_000).toISOString());
    expect(weekly?.lastAutoRun).toMatchObject({ state: 'COMPLETED' });
    expect(weekly?.lastRun).toBeNull();
    const routine = data.scripts.find((script) => script.kind === 'ROUTINE');
    expect(routine?.nextRunAt).toBeNull();
  });

  it('histórico vem da auditoria, com o nome de quem rodou; script desconhecido é ignorado', async () => {
    const { service } = setup([], {
      auditRows: [
        {
          createdAt: new Date('2026-11-30T12:00:00Z'),
          changes: { script: 'weekly-review-scan', kind: 'CRON', status: 'ENQUEUED' },
          actorName: 'Rodrigo',
        },
        { createdAt: new Date(), changes: { script: 'removido' }, actorName: null },
      ],
    });
    const { data } = await service.list(ADMIN);
    expect(data.history).toEqual([
      {
        at: '2026-11-30T12:00:00.000Z',
        scriptId: 'weekly-review-scan',
        scriptName: expect.any(String),
        kind: 'CRON',
        status: 'ENQUEUED',
        actorName: 'Rodrigo',
        targets: null,
      },
    ]);
  });
});

describe('SystemScriptsService.run para alunos específicos', () => {
  const ANA = '33333333-3333-4333-8333-333333333333';

  it('cron que aceita alunos leva a lista no job e na auditoria', async () => {
    const { service, enqueue, append } = setup();
    const { data } = await service.run(ADMIN, 'weekly-check-in-scan', { userIds: [ANA, ANA] });
    expect(enqueue).toHaveBeenCalledWith(
      expect.anything(),
      expect.any(String),
      expect.objectContaining({ force: true, userIds: [ANA] }),
      expect.anything(),
    );
    expect(data.message).toMatch(/1 aluno/);
    expect(append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ changes: expect.objectContaining({ targets: 1, userIds: [ANA] }) }),
    );
  });

  it('sem lista, roda para a base toda (sem userIds no job)', async () => {
    const { service, enqueue } = setup();
    await service.run(ADMIN, 'weekly-check-in-scan', {});
    const data = (enqueue.mock.calls[0] as unknown[])[2] as Record<string, unknown>;
    expect(data.userIds).toBeUndefined();
  });

  it('script da base toda recusa lista de alunos', async () => {
    const { service } = setup();
    await expect(
      service.run(ADMIN, 'outbox-relay-scan', { userIds: [ANA] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('id que não é UUID é recusado', async () => {
    const { service } = setup();
    await expect(service.run(ADMIN, 'care-scan', { userIds: ['abc'] })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('campanha da anamnese complementar convida só os escolhidos', async () => {
    const { service, campaignRun } = setup();
    await service.run(ADMIN, 'complementary-anamnesis-campaign', { userIds: [ANA] });
    expect(campaignRun).toHaveBeenCalledWith([ANA]);
  });

  it('agendamento da VPS não roda pela API', async () => {
    const { service } = setup();
    await expect(service.run(ADMIN, 'timer-backup')).rejects.toBeInstanceOf(BadRequestException);
  });
});
