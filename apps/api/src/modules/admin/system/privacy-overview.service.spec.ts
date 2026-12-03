import { ControlCenterCapability as Capability } from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import { CAPABILITIES_KEY } from '../../auth/capabilities.decorator';
import { PrivacyOverviewController } from './privacy-overview.controller';
import { PrivacyOverviewService } from './privacy-overview.service';

function setup({ cipherOk = true, withoutMfa = 0 } = {}) {
  const results: unknown[][] = [
    [{ type: 'HEALTH_DATA', active: 10, revoked: 1 }],
    [{ last7d: 5, last30d: 20 }],
    [{ name: 'Ana', total: 5 }],
    [{ total: 7 }],
    [{ total: 12, anonymized: 1 }],
    [{ total: 2 }],
    [{ forced: 54 }],
    [{ total: 1 }],
    [{ active: 3, without_mfa: withoutMfa }],
    [
      {
        id: 9,
        action: 'HEALTH_DATA_VIEWED',
        entity_type: 'student',
        created_at: '2026-11-30T12:00:00Z',
        actor_name: 'Ana',
      },
    ],
  ];
  const tx = { execute: vi.fn(async () => results.shift() ?? []) };
  const db = { runAsSystem: vi.fn((cb: (t: unknown) => unknown) => cb(tx)) };
  const cipher = {
    encryptText: vi.fn(async (value: string) => `sealed:${value}`),
    decryptText: vi.fn(async (value: string) => {
      if (!cipherOk) throw new Error('chave errada');
      return value.replace('sealed:', '');
    }),
  };
  return new PrivacyOverviewService(db as never, cipher as never);
}

describe('PrivacyOverviewService', () => {
  it('agrega consentimentos, leituras de saúde e eventos sensíveis', async () => {
    const { data } = await setup().overview();
    expect(data.consents).toEqual([{ type: 'HEALTH_DATA', active: 10, revoked: 1 }]);
    expect(data.healthReads).toEqual({
      last7d: 5,
      last30d: 20,
      byActor: [{ name: 'Ana', total: 5 }],
    });
    expect(data.subjects).toEqual({ total: 12, anonymized: 1 });
    expect(data.controls.every((control) => control.ok)).toBe(true);
    expect(data.sensitiveEvents[0]).toEqual({
      id: 9,
      action: 'HEALTH_DATA_VIEWED',
      actorName: 'Ana',
      entityType: 'student',
      createdAt: '2026-11-30T12:00:00.000Z',
    });
  });

  it('aponta cifra quebrada e conta da equipe sem autenticador', async () => {
    const { data } = await setup({ cipherOk: false, withoutMfa: 2 }).overview();
    const byKey = new Map(data.controls.map((control) => [control.key, control]));
    expect(byKey.get('health-cipher')?.ok).toBe(false);
    expect(byKey.get('staff-mfa')).toMatchObject({
      ok: false,
      detail: expect.stringContaining('2 conta'),
    });
  });

  it('exige compliance e auditoria', () => {
    const handler = PrivacyOverviewController.prototype.overview as (...args: never[]) => unknown;
    expect(Reflect.getMetadata(CAPABILITIES_KEY, handler)).toEqual([
      Capability.COMPLIANCE_READ,
      Capability.AUDIT_READ,
    ]);
  });
});
