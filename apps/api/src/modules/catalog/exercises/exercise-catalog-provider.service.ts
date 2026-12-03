import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { desc, sql } from 'drizzle-orm';

import { TenantDatabase } from '../../../core/database/tenant-database.service';
import { exerciseCatalogEntries, exerciseCatalogFavorites } from '../../../core/database/schema';
import {
  CATALOG_VERSION,
  EXERCISE_CATALOG as BOOTSTRAP_EXERCISE_CATALOG,
  type CatalogExercise,
  type ExerciseLevel,
  levelsFromMinLevel,
  lowestLevel,
} from './exercise-catalog';

const REFRESH_MS = 5 * 60_000;

export function levelsOfRow(row: {
  levels: readonly ExerciseLevel[] | null;
  minLevel: ExerciseLevel;
}): ExerciseLevel[] {
  return row.levels && row.levels.length > 0 ? [...row.levels] : levelsFromMinLevel(row.minLevel);
}

function dbErrorFields(error: unknown): { err: string; cause?: string; code?: string } {
  const cause = error instanceof Error ? error.cause : undefined;
  const code = (cause as { code?: unknown } | undefined)?.code;
  return {
    err: String(error),
    ...(cause !== undefined ? { cause: String(cause) } : {}),
    ...(typeof code === 'string' ? { code } : {}),
  };
}

/* v8 ignore start -- ramo sintético do `emitDecoratorMetadata` (design:paramtypes), não
 * lógica de aplicação: mesmo achado de `validation.service.ts`, independe de argumento
 * passado ao construtor. */
@Injectable()
/* v8 ignore stop */
export class ExerciseCatalogProvider implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ExerciseCatalogProvider.name);
  private snapshot: readonly CatalogExercise[] = BOOTSTRAP_EXERCISE_CATALOG;
  private byId: ReadonlyMap<string, CatalogExercise> = new Map(
    BOOTSTRAP_EXERCISE_CATALOG.map((e) => [e.id, e]),
  );
  private refreshTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly db?: TenantDatabase) {}

  async onModuleInit(): Promise<void> {
    if (!this.db) return;
    await this.ensureBootstrap();
    await this.refresh();
    this.refreshTimer = setInterval(() => {
      this.refresh().catch((error: unknown) => {
        this.logger.warn(
          { event: 'exercise_catalog_refresh_failed', ...dbErrorFields(error) },
          'refresh periódico do catálogo falhou — mantendo o snapshot anterior',
        );
      });
    }, REFRESH_MS);
    this.refreshTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.refreshTimer) clearInterval(this.refreshTimer);
    this.refreshTimer = null;
  }

  getAll(): readonly CatalogExercise[] {
    return this.snapshot;
  }

  getById(id: string): CatalogExercise | undefined {
    return this.byId.get(id);
  }

  isKnown(id: string): boolean {
    return this.byId.has(id);
  }

  async invalidate(): Promise<void> {
    if (!this.db) return;
    await this.refresh();
  }

  async refresh(): Promise<void> {
    if (!this.db) return;
    const rows = await this.db.runAsSystem(async (tx) => {
      return tx
        .select()
        .from(exerciseCatalogEntries)
        .orderBy(desc(exerciseCatalogEntries.exerciseKey), desc(exerciseCatalogEntries.version));
    });

    const favoritedKeys = await this.readFavoritedKeys(this.db);

    const latestByKey = new Map<string, (typeof rows)[number]>();
    for (const row of rows) {
      if (!latestByKey.has(row.exerciseKey)) latestByKey.set(row.exerciseKey, row);
    }

    const published: CatalogExercise[] = [];
    for (const row of latestByKey.values()) {
      if (row.status !== 'PUBLISHED') continue;
      published.push({
        id: row.exerciseKey,
        name: row.name,
        pattern: row.pattern,
        muscleGroups: row.muscleGroups,
        equipment: row.equipment,
        locations: row.locations,
        levels: levelsOfRow(row),
        contraindicatedFor: row.contraindicatedFor,
        substitutes: row.substitutes,
        ...(row.measurement ? { measurement: row.measurement } : {}),
        ...(row.durationSecondsRange ? { durationSecondsRange: row.durationSecondsRange } : {}),
        ...(row.minRestSeconds != null ? { minRestSeconds: row.minRestSeconds } : {}),
        ...(row.videoUrl ? { videoUrl: row.videoUrl } : {}),
        isFavorite: favoritedKeys.has(row.exerciseKey),
      });
    }

    if (published.length === 0) return;
    this.snapshot = published;
    this.byId = new Map(published.map((e) => [e.id, e]));
  }

  private async readFavoritedKeys(db: TenantDatabase): Promise<ReadonlySet<string>> {
    try {
      const rows = await db.runAsSystem(async (tx) =>
        tx
          .select({ exerciseKey: exerciseCatalogFavorites.exerciseKey })
          .from(exerciseCatalogFavorites),
      );
      return new Set(rows.map((row) => row.exerciseKey));
    } catch (error) {
      this.logger.warn(
        { event: 'exercise_catalog_favorites_read_failed', ...dbErrorFields(error) },
        'leitura de favoritos do catálogo falhou — snapshot segue atualizado, sem favoritos',
      );
      return new Set();
    }
  }

  private async ensureBootstrap(): Promise<void> {
    if (!this.db) return;
    await this.db.runAsSystem(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext('movivo.exercise_catalog.bootstrap'))`,
      );
      const rows = (await tx.execute(
        sql`SELECT count(*)::int AS count FROM exercise_catalog_entries`,
      )) as unknown as Array<{ count: number }>;
      if (Number(rows[0]?.count ?? 0) > 0) return;

      for (const exercise of BOOTSTRAP_EXERCISE_CATALOG) {
        await tx.insert(exerciseCatalogEntries).values({
          exerciseKey: exercise.id,
          name: exercise.name,
          pattern: exercise.pattern,
          muscleGroups: [...exercise.muscleGroups],
          equipment: [...exercise.equipment],
          locations: [...exercise.locations],
          levels: [...exercise.levels],
          minLevel: lowestLevel(exercise.levels),
          contraindicatedFor: [...exercise.contraindicatedFor],
          substitutes: [...exercise.substitutes],
          measurement: exercise.measurement ?? null,
          durationSecondsRange: exercise.durationSecondsRange ?? null,
          minRestSeconds: exercise.minRestSeconds ?? null,
          videoUrl: exercise.videoUrl ?? null,
          version: 1,
          status: 'PUBLISHED',
          changeNote: `Migração automática do catálogo legado (${CATALOG_VERSION}).`,
          createdBy: null,
        });
      }
    });
  }
}
