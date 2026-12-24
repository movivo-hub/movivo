import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';

import { methodologyDomainSpec, type MethodologyDomain } from '@movivo/shared';

import type { MethodologyContext, PublishedMethodology } from '../../core/agents/agent-context';
import type { MethodologyFocus } from '../../core/agents/agent-task';
import { methodologyDocuments } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { renderMethodology } from './methodology-render';

const CACHE_TTL_MS = 60_000;

type PublishedDocument = typeof methodologyDocuments.$inferSelect;

@Injectable()
export class PublishedMethodologyReader implements PublishedMethodology {
  private cache: { at: number; docs: Map<string, PublishedDocument> } | null = null;

  constructor(private readonly db: TenantDatabase) {}

  async render(
    domains: readonly MethodologyDomain[],
    focus?: MethodologyFocus,
  ): Promise<MethodologyContext> {
    const published = await this.published();
    const parts: string[] = [];
    const versions: MethodologyContext['versions'] = {};
    const parameters: NonNullable<MethodologyContext['parameters']> = {};
    for (const domain of domains) {
      const doc = published.get(domain);
      if (!doc) continue;
      parts.push(
        renderMethodology(
          methodologyDomainSpec(domain),
          doc.version,
          doc.parameters,
          doc.guidance,
          focus?.[domain],
        ),
      );
      versions[domain] = doc.version;
      parameters[domain] = doc.parameters;
    }
    return { text: parts.join('\n\n'), versions, parameters };
  }

  async publishedOf(domain: MethodologyDomain): Promise<PublishedDocument | null> {
    return (await this.published()).get(domain) ?? null;
  }

  invalidate(): void {
    this.cache = null;
  }

  private async published(): Promise<Map<string, PublishedDocument>> {
    if (this.cache && Date.now() - this.cache.at < CACHE_TTL_MS) return this.cache.docs;
    const rows = await this.db.runAsSystem((tx) =>
      tx.select().from(methodologyDocuments).where(eq(methodologyDocuments.status, 'PUBLISHED')),
    );
    this.cache = { at: Date.now(), docs: new Map(rows.map((row) => [row.domain, row])) };
    return this.cache.docs;
  }
}
