import { Injectable, type OnModuleInit } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { DomainEventHandlers, type DomainEvent } from '../domain-events/domain-event-handlers';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import { WorkerFactory } from '../jobs/worker.factory';
import type { PinnedModel } from '../../core/agents/agent-runner';
import { FOOD_CHANGE_DELAY_MS, FOOD_CHANGE_DOMAIN } from './food-change';
import { PlanGenerationService } from './plan-generation.service';
import { routineChangeDelay } from './routine-requests';

const RETRY_ON_RESOLVED_KINDS = new Set(['SAFETY']);

export interface PlanGenerationJob {
  userId: string;
  triggerEventId: string | null;
  exceptionCaseId?: string;
  pinnedModel?: PinnedModel;
}

@Injectable()
export class PlanGenerationWorker implements OnModuleInit {
  constructor(
    private readonly handlers: DomainEventHandlers,
    private readonly queues: QueueManager,
    private readonly workers: WorkerFactory,
    private readonly service: PlanGenerationService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(PlanGenerationWorker.name);
  }

  onModuleInit(): void {
    this.handlers.register({
      name: 'planning.generate-on-onboarding',
      eventTypes: ['OnboardingCompleted'],
      handle: (event) => this.enqueue(event),
    });
    this.handlers.register({
      name: 'planning.regenerate-on-routine-change',
      eventTypes: ['RoutineChangeRequested'],
      handle: async (event) => {
        if (!event.userId) return;
        const data: PlanGenerationJob = { userId: event.userId, triggerEventId: event.id };
        await this.queues.enqueue(QUEUE.planGeneration, 'routine', data, {
          jobId: `plan-routine_${event.id}`,
          delay: routineChangeDelay(event.payload),
        });
      },
    });
    this.handlers.register({
      name: 'planning.rebuild-nutrition-on-food-change',
      eventTypes: ['PreferenceObserved'],
      handle: async (event) => {
        if (!event.userId || event.payload.domain !== FOOD_CHANGE_DOMAIN) return;
        const data: PlanGenerationJob = { userId: event.userId, triggerEventId: event.id };
        await this.queues.enqueue(QUEUE.planGeneration, 'food-change', data, {
          jobId: `plan-food-change_${event.id}`,
          delay: FOOD_CHANGE_DELAY_MS,
        });
      },
    });
    this.handlers.register({
      name: 'planning.regenerate-on-race',
      eventTypes: ['RaceRegistered'],
      handle: async (event) => {
        if (!event.userId) return;
        const data: PlanGenerationJob = { userId: event.userId, triggerEventId: event.id };
        await this.queues.enqueue(QUEUE.planGeneration, 'race', data, {
          jobId: `plan-race_${event.id}`,
        });
      },
    });
    this.handlers.register({
      name: 'planning.generate-on-case-resolved',
      eventTypes: ['ExceptionResolved'],
      handle: async (event) => {
        const outcome = event.payload.outcome;
        if (outcome === 'MANUAL_DRAFT') return;
        if (outcome === 'ADJUSTMENT_REQUESTED') await this.enqueueFromCase(event, 'adjust');
        else if (outcome === 'REGENERATION_REQUESTED') {
          await this.enqueueFromCase(event, 'regenerate');
        } else if (String(event.payload.kind) === 'DECISION_FAILURE') {
          if (typeof event.payload.exceptionCaseId === 'string') {
            await this.enqueueFromCase(event, 'retry');
          } else await this.enqueue(event);
        } else if (RETRY_ON_RESOLVED_KINDS.has(String(event.payload.kind))) {
          await this.enqueue(event);
        }
      },
    });
    this.workers.create<PlanGenerationJob>(QUEUE.planGeneration, async (job) => {
      const { userId, triggerEventId, exceptionCaseId, pinnedModel } = job.data;
      const result = await this.service.withPinnedModel(pinnedModel, () =>
        job.name === 'adjust' && exceptionCaseId
          ? this.service.adjustFromCase(userId, exceptionCaseId, { triggerEventId })
          : job.name === 'regenerate' && exceptionCaseId
            ? this.service.regenerateFromCase(userId, exceptionCaseId, { triggerEventId })
            : job.name === 'routine' && triggerEventId
              ? this.service.regenerateForRoutine(userId, triggerEventId)
              : job.name === 'food-change' && triggerEventId
                ? this.service.regenerateNutritionForFood(userId, triggerEventId)
                : job.name === 'race' && triggerEventId
                  ? this.service.regenerateForRace(userId, triggerEventId)
                  : job.name === 'retry' && exceptionCaseId
                    ? this.service.retryFromFailureCase(userId, exceptionCaseId, {
                        triggerEventId,
                      })
                    : this.service.generate(userId, { triggerEventId }),
      );
      this.logger.info(
        { userId, job: job.name, status: result.status, pinnedModel },
        'plano gerado',
      );
      return result;
    });
  }

  private async enqueueFromCase(
    event: DomainEvent,
    name: 'adjust' | 'regenerate' | 'retry',
  ): Promise<void> {
    if (!event.userId) return;
    const data: PlanGenerationJob = {
      userId: event.userId,
      triggerEventId: event.id,
      exceptionCaseId: String(event.payload.exceptionCaseId),
    };
    await this.queues.enqueue(QUEUE.planGeneration, name, data, {
      jobId: `plan-${name}_${event.id}`,
    });
  }

  private async enqueue(event: DomainEvent): Promise<void> {
    if (!event.userId) return;
    const data: PlanGenerationJob = { userId: event.userId, triggerEventId: event.id };
    await this.queues.enqueue(QUEUE.planGeneration, 'generate', data, {
      jobId: `plan-generation_${event.id}`,
    });
  }
}
