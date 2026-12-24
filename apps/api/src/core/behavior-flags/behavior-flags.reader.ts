import { Injectable } from '@nestjs/common';
import type { BehaviorFlags } from '@movivo/shared';

import { behaviorFlags } from '../database/schema';
import { TenantDatabase } from '../database/tenant-database.service';
import { behaviorFlagsFrom } from './behavior-flags';

const CACHE_TTL_MS = 30_000;

@Injectable()
export class BehaviorFlagsReader {
  private cache: { at: number; flags: BehaviorFlags } | null = null;

  constructor(private readonly db: TenantDatabase) {}

  async current(): Promise<BehaviorFlags> {
    if (this.cache && Date.now() - this.cache.at < CACHE_TTL_MS) return this.cache.flags;
    const rows = await this.db.runAsSystem((tx) =>
      tx.select({ key: behaviorFlags.key, value: behaviorFlags.value }).from(behaviorFlags),
    );
    const flags = behaviorFlagsFrom(rows);
    this.cache = { at: Date.now(), flags };
    return flags;
  }

  invalidate(): void {
    this.cache = null;
  }
}
