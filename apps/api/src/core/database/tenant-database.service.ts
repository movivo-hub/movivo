import { Inject, Injectable } from '@nestjs/common';
import { ControlCenterRole, type ControlCenterRole as ControlCenterRoleType } from '@movivo/shared';
import { sql } from 'drizzle-orm';

import { DRIZZLE } from './database.constants';
import { type DrizzleClient } from './database.module';

export type TenantRole = ControlCenterRoleType;

const ALLOWED_ROLES: ReadonlySet<string> = new Set(Object.values(ControlCenterRole));

export type TenantTransaction = Parameters<Parameters<DrizzleClient['transaction']>[0]>[0];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function setTenantContext(
  tx: TenantTransaction,
  userId: string | null,
  role: string,
  anamnesisSessionId?: string,
  anamnesisToken?: string,
): Promise<void> {
  if (anamnesisToken !== undefined) {
    await tx.execute(
      sql`SELECT set_config('app.current_user_id', ${userId}, true), set_config('app.current_role', ${role}, true), set_config('app.current_anamnesis_token', ${anamnesisToken}, true)`,
    );
    return;
  }
  if (anamnesisSessionId === undefined) {
    await tx.execute(
      sql`SELECT set_config('app.current_user_id', ${userId}, true), set_config('app.current_role', ${role}, true)`,
    );
    return;
  }
  await tx.execute(
    sql`SELECT set_config('app.current_user_id', ${userId}, true), set_config('app.current_role', ${role}, true), set_config('app.current_anamnesis_session_id', ${anamnesisSessionId}, true)`,
  );
}

@Injectable()
export class TenantDatabase {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleClient) {}

  async runAsUser<T>(
    userId: string,
    role: TenantRole,
    cb: (tx: TenantTransaction) => Promise<T>,
  ): Promise<T> {
    if (!UUID_RE.test(userId)) {
      throw new TypeError('runAsUser: userId inválido — esperado UUID.');
    }
    if (!ALLOWED_ROLES.has(role)) {
      throw new TypeError(`runAsUser: role inválida "${role}".`);
    }
    return this.db.transaction(async (tx) => {
      await setTenantContext(tx, userId, role);
      return cb(tx);
    });
  }

  async runAsSystem<T>(cb: (tx: TenantTransaction) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      await setTenantContext(tx, null, 'SYSTEM');
      return cb(tx);
    });
  }

  async runAsToken<T>(cb: (tx: TenantTransaction) => Promise<T>, token: string): Promise<T> {
    return this.db.transaction(async (tx) => {
      await setTenantContext(tx, null, 'ANONYMOUS', undefined, token);
      return cb(tx);
    });
  }

  async runAsTokenScoped<T>(
    sessionId: string,
    cb: (tx: TenantTransaction) => Promise<T>,
  ): Promise<T> {
    if (!UUID_RE.test(sessionId)) {
      throw new TypeError('runAsTokenScoped: sessionId inválido — esperado UUID.');
    }
    return this.db.transaction(async (tx) => {
      await setTenantContext(tx, null, 'ANONYMOUS', sessionId);
      return cb(tx);
    });
  }
}
