import { type RedisOptions } from 'ioredis';

import { type AppConfigService } from '../../core/config';
import { buildRedisOptions } from '../../core/redis';

export const QUEUE = {
  aiResponse: 'ai-response',
  whatsappOutbound: 'whatsapp-outbound',
  whatsappMirror: 'whatsapp-mirror',
  trainingDaily: 'training-daily',
  checkIn: 'check-in',
  studentFollowUp: 'student-follow-up',
  planRollover: 'plan-rollover',
  cycleReassessment: 'cycle-reassessment',
  weeklyReview: 'weekly-review',
  conversionSequence: 'conversion-sequence',
  paymentReconciliation: 'payment-reconciliation',
  subscriptionPeriodScan: 'subscription-period-scan',
  outboxRelay: 'outbox-relay',
  domainEvents: 'domain-events',
  planGeneration: 'plan-generation',
  protocolAutoRelease: 'protocol-auto-release',
  medicalExam: 'medical-exam',
  wearableSync: 'wearable-sync',
  raceFueling: 'race-fueling',
  knowledgeProcessing: 'knowledge-processing',
  knowledgeResearch: 'knowledge-research',
  systemWatch: 'system-watch',
  sanity: 'sanity',
  deadLetter: 'dead-letter',
} as const;

export type QueueName = (typeof QUEUE)[keyof typeof QUEUE];

export interface QueueSpec {
  readonly attempts: number;
  readonly backoffMs: readonly number[];
  readonly concurrency: number;
  readonly lockMs?: number;
  readonly rateLimit?: { readonly max: number; readonly durationMs: number };
}

export const QUEUE_REGISTRY: Readonly<Record<QueueName, QueueSpec>> = {
  [QUEUE.aiResponse]: {
    attempts: 5,
    backoffMs: [3_000, 60_000, 300_000, 1_200_000],
    concurrency: 20,
    lockMs: 45_000,
    rateLimit: { max: 80, durationMs: 1_000 },
  },
  [QUEUE.whatsappOutbound]: {
    attempts: 60,
    backoffMs: [3_000, 9_000, 27_000, 81_000, 243_000],
    concurrency: 10,
    lockMs: 30_000,
    rateLimit: { max: 80, durationMs: 1_000 },
  },
  [QUEUE.whatsappMirror]: { attempts: 3, backoffMs: [3_000, 9_000, 27_000], concurrency: 5 },
  [QUEUE.trainingDaily]: { attempts: 3, backoffMs: [5_000, 15_000, 45_000], concurrency: 10 },
  [QUEUE.checkIn]: { attempts: 3, backoffMs: [5_000, 15_000, 45_000], concurrency: 10 },
  [QUEUE.studentFollowUp]: {
    attempts: 3,
    backoffMs: [10_000, 30_000, 90_000],
    concurrency: 4,
    lockMs: 300_000,
  },
  [QUEUE.planRollover]: { attempts: 3, backoffMs: [5_000, 15_000, 45_000], concurrency: 2 },
  [QUEUE.cycleReassessment]: {
    attempts: 3,
    backoffMs: [15_000, 60_000, 180_000],
    concurrency: 2,
    lockMs: 600_000,
  },
  [QUEUE.weeklyReview]: { attempts: 2, backoffMs: [15_000], concurrency: 4 },
  [QUEUE.conversionSequence]: {
    attempts: 3,
    backoffMs: [5_000, 30_000],
    concurrency: 5,
  },
  [QUEUE.paymentReconciliation]: {
    attempts: 5,
    backoffMs: [2_000, 10_000, 60_000, 300_000, 900_000],
    concurrency: 5,
    lockMs: 30_000,
  },
  [QUEUE.subscriptionPeriodScan]: {
    attempts: 3,
    backoffMs: [5_000, 15_000, 45_000],
    concurrency: 1,
  },
  [QUEUE.knowledgeProcessing]: {
    attempts: 4,
    backoffMs: [2_000, 10_000, 30_000, 120_000],
    concurrency: 2,
    lockMs: 120_000,
  },
  [QUEUE.knowledgeResearch]: {
    attempts: 2,
    backoffMs: [300_000],
    concurrency: 1,
    lockMs: 600_000,
  },
  [QUEUE.outboxRelay]: { attempts: 3, backoffMs: [1_000, 5_000, 15_000], concurrency: 1 },
  [QUEUE.domainEvents]: {
    attempts: 5,
    backoffMs: [2_000, 10_000, 30_000, 120_000, 600_000],
    concurrency: 10,
    lockMs: 180_000,
  },
  [QUEUE.planGeneration]: {
    attempts: 3,
    backoffMs: [10_000, 60_000, 300_000],
    concurrency: 3,
    lockMs: 600_000,
  },
  [QUEUE.protocolAutoRelease]: {
    attempts: 3,
    backoffMs: [5_000, 15_000, 45_000],
    concurrency: 5,
  },
  [QUEUE.systemWatch]: { attempts: 2, backoffMs: [60_000], concurrency: 1 },
  [QUEUE.sanity]: { attempts: 3, backoffMs: [50, 100, 200], concurrency: 2 },
  [QUEUE.medicalExam]: { attempts: 2, backoffMs: [30_000], concurrency: 2, lockMs: 300_000 },
  [QUEUE.wearableSync]: { attempts: 3, backoffMs: [10_000, 60_000, 300_000], concurrency: 3 },
  [QUEUE.raceFueling]: {
    attempts: 3,
    backoffMs: [30_000, 120_000, 600_000],
    concurrency: 3,
    lockMs: 300_000,
  },
  [QUEUE.deadLetter]: { attempts: 1, backoffMs: [], concurrency: 1 },
} as const;

export function resolveJobOptions(queue: QueueName): {
  attempts: number;
  backoff: { type: 'custom' };
  removeOnComplete: { age: number; count: number };
  removeOnFail: { age: number; count: number };
} {
  return {
    attempts: QUEUE_REGISTRY[queue].attempts,
    backoff: { type: 'custom' },
    removeOnComplete: { age: 3_600, count: 1_000 },
    removeOnFail: { age: 7 * 24 * 3_600, count: 5_000 },
  };
}

export function backoffDelay(queue: QueueName, attemptsMade: number): number {
  const delays = QUEUE_REGISTRY[queue].backoffMs;
  return delays[attemptsMade - 1] ?? delays[delays.length - 1] ?? 0;
}

export function buildBullConnection(config: AppConfigService): RedisOptions {
  return { ...buildRedisOptions(config), maxRetriesPerRequest: null };
}

export function bullPrefix(config: AppConfigService): string {
  return `${config.redis.keyPrefix}:bull`;
}
