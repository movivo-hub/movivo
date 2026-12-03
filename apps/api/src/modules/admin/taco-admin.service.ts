import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  importTacoSchema,
  tacoFoodInputSchema,
  type TacoCatalogResponse,
  type TacoFoodsResponse,
} from '@movivo/shared';
import { and, eq, like, sql } from 'drizzle-orm';

import { foodItems } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { strictSafeParse } from '../../core/validation/strict-input';
import type { AuthenticatedUser } from '../auth/jwt.strategy';
import { FoodCatalogService } from '../catalog/foods/food-catalog.service';
import { searchName } from '../catalog/foods/food-totals';
import { parseTacoCsv, tacoImplausibility } from '../catalog/foods/taco-csv';
import { AuditService } from './audit.service';

const TIMEZONE = 'America/Sao_Paulo' as const;
const MAX_REPORTED_PROBLEMS = 5;
const TEAM_ORIGIN = 'Equipe';

@Injectable()
export class TacoAdminService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly foods: FoodCatalogService,
    private readonly audit: AuditService,
  ) {}

  async status(): Promise<TacoCatalogResponse> {
    return this.envelope(await this.summary(null));
  }

  async listFoods(): Promise<TacoFoodsResponse> {
    const rows = await this.db.runAsSystem((tx) =>
      tx
        .select({
          id: foodItems.id,
          source: foodItems.source,
          sourceCode: foodItems.sourceCode,
          name: foodItems.name,
          category: foodItems.category,
          per100g: foodItems.per100g,
          teamEditedAt: foodItems.teamEditedAt,
        })
        .from(foodItems)
        .where(eq(foodItems.active, true)),
    );
    const foods = rows
      .flatMap(({ source, sourceCode, teamEditedAt, ...rest }) => {
        if (!sourceCode) return [];
        const food = { ...rest, editedByTeam: teamEditedAt !== null };
        const dash = source === 'TACO' ? -1 : sourceCode.indexOf('-');
        return [
          dash > 0
            ? { ...food, origin: sourceCode.slice(0, dash), code: sourceCode.slice(dash + 1) }
            : { ...food, origin: source === 'TACO' ? null : 'Equipe', code: sourceCode },
        ];
      })
      .sort((a, b) => a.code.localeCompare(b.code, 'pt-BR', { numeric: true }));
    return {
      data: { foods },
      meta: { generatedAt: new Date().toISOString(), timezone: TIMEZONE, dataQuality: [] },
    };
  }

  async importCsv(actor: AuthenticatedUser, body: unknown): Promise<TacoCatalogResponse> {
    const result = strictSafeParse(importTacoSchema, body);
    if (!result.success) {
      throw new BadRequestException({ code: 'INVALID_INPUT', issues: result.error.issues });
    }
    const { csv, fileName } = result.data;

    let parsed: ReturnType<typeof parseTacoCsv>;
    try {
      parsed = parseTacoCsv(csv);
    } catch (error) {
      throw new BadRequestException({
        code: 'INVALID_TACO_CSV',
        message: error instanceof Error ? error.message : 'CSV da TACO ilegível.',
      });
    }
    if (parsed.foods.length === 0) {
      throw new BadRequestException({
        code: 'INVALID_TACO_CSV',
        message: 'Nenhum alimento com energia e macronutrientes foi encontrado no arquivo.',
      });
    }
    const problems = parsed.foods.flatMap((food) => {
      const problem = tacoImplausibility(food);
      return problem ? [`${food.sourceCode} ${food.name}: ${problem}`] : [];
    });
    if (problems.length > 0) {
      throw new BadRequestException({
        code: 'INVALID_TACO_CSV',
        message: `Valores fora do esperado (${problems.length} alimento(s)); nada foi importado. Ex.: ${problems
          .slice(0, MAX_REPORTED_PROBLEMS)
          .join('; ')}.`,
      });
    }

    const imported = await this.foods.importTaco(parsed.foods);
    await this.db.runAsSystem((tx) =>
      this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action: 'taco.import',
        entityType: 'food_catalog',
        entityId: actor.userId,
        changes: { imported, skipped: parsed.skipped, fileName: fileName ?? null },
      }),
    );
    return this.envelope(await this.summary({ imported, skipped: parsed.skipped }));
  }

  async createFood(actor: AuthenticatedUser, body: unknown): Promise<TacoFoodsResponse> {
    const input = this.parseFood(body);
    await this.db.runAsSystem(async (tx) => {
      const [last] = await tx
        .select({
          max: sql<
            number | null
          >`max((substring(${foodItems.sourceCode} from ${`${TEAM_ORIGIN}-([0-9]+)$`}))::int)`,
        })
        .from(foodItems)
        .where(and(eq(foodItems.source, 'CUSTOM'), like(foodItems.sourceCode, `${TEAM_ORIGIN}-%`)));
      const code = `${TEAM_ORIGIN}-${Number(last?.max ?? 0) + 1}`;
      const [row] = await tx
        .insert(foodItems)
        .values({
          source: 'CUSTOM',
          sourceCode: code,
          name: input.name,
          searchName: searchName(input.name),
          category: input.category,
          per100g: input.per100g,
          teamEditedAt: new Date(),
        })
        .returning({ id: foodItems.id });
      await this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action: 'food.create',
        entityType: 'food_item',
        entityId: row?.id ?? actor.userId,
        changes: { code, name: input.name, category: input.category },
      });
    });
    return this.listFoods();
  }

  async updateFood(
    actor: AuthenticatedUser,
    id: string,
    body: unknown,
  ): Promise<TacoFoodsResponse> {
    const input = this.parseFood(body);
    await this.db.runAsSystem(async (tx) => {
      const [before] = await tx
        .select({ name: foodItems.name, category: foodItems.category, per100g: foodItems.per100g })
        .from(foodItems)
        .where(and(eq(foodItems.id, id), eq(foodItems.active, true)));
      if (!before) throw new NotFoundException('Alimento não encontrado.');
      await tx
        .update(foodItems)
        .set({
          name: input.name,
          searchName: searchName(input.name),
          category: input.category,
          per100g: input.per100g,
          teamEditedAt: new Date(),
        })
        .where(eq(foodItems.id, id));
      await this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action: 'food.update',
        entityType: 'food_item',
        entityId: id,
        changes: { before, after: input },
      });
    });
    return this.listFoods();
  }

  async deleteFood(actor: AuthenticatedUser, id: string): Promise<TacoFoodsResponse> {
    await this.db.runAsSystem(async (tx) => {
      const [row] = await tx
        .update(foodItems)
        .set({ active: false, teamEditedAt: new Date() })
        .where(and(eq(foodItems.id, id), eq(foodItems.active, true)))
        .returning({ name: foodItems.name, sourceCode: foodItems.sourceCode });
      if (!row) throw new NotFoundException('Alimento não encontrado.');
      await this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action: 'food.delete',
        entityType: 'food_item',
        entityId: id,
        changes: { name: row.name, code: row.sourceCode },
      });
    });
    return this.listFoods();
  }

  private parseFood(body: unknown) {
    const result = strictSafeParse(tacoFoodInputSchema, body);
    if (!result.success) {
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message:
          result.error.issues[0]?.message && /[à-ú ]/i.test(result.error.issues[0].message)
            ? result.error.issues[0].message
            : 'Confira o nome, a categoria e os valores por 100 g.',
        issues: result.error.issues,
      });
    }
    return result.data;
  }

  private async summary(lastImport: { imported: number; skipped: number } | null) {
    return this.db.runAsSystem(async (tx) => {
      const counts = await tx
        .select({ source: foodItems.source, total: sql<number>`count(*)::int` })
        .from(foodItems)
        .where(eq(foodItems.active, true))
        .groupBy(foodItems.source);
      const categories = await tx
        .select({ name: foodItems.category, count: sql<number>`count(*)::int` })
        .from(foodItems)
        .where(sql`${foodItems.source} = 'TACO' and ${foodItems.active}`)
        .groupBy(foodItems.category)
        .orderBy(foodItems.category);
      const [latest] = await tx
        .select({ at: sql<Date | null>`max(${foodItems.updatedAt})` })
        .from(foodItems)
        .where(eq(foodItems.source, 'TACO'));
      const total = (source: string) => counts.find((row) => row.source === source)?.total ?? 0;
      return {
        tacoCount: total('TACO'),
        otherCount: counts.reduce((sum, row) => sum + row.total, 0) - total('TACO'),
        lastImportedAt: latest?.at ? new Date(latest.at).toISOString() : null,
        categories,
        lastImport,
      };
    });
  }

  private envelope(data: TacoCatalogResponse['data']): TacoCatalogResponse {
    return {
      data,
      meta: { generatedAt: new Date().toISOString(), timezone: TIMEZONE, dataQuality: [] },
    };
  }
}
