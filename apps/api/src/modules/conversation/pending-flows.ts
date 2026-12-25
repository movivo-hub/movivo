import { Inject, Injectable } from '@nestjs/common';
import { Redis } from 'ioredis';

import type { Weekday } from '@movivo/shared';

import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../core/redis';
import { FoodChatService } from './food-chat.service';
import { weekdayList } from './messages';

export const PENDING_FLOW = {
  swap: 'swap-pending',
  availability: 'availability-pending',
  openWorkout: 'open-workout',
  scheduleClarify: 'schedule-clarify',
} as const;
type PendingFlow = keyof typeof PENDING_FLOW;

interface PendingPayload {
  swap: { fromName: string; toName: string };
  availability: { availableWeekdays: Weekday[] };
  openWorkout: { title: string | null; performedOn: string };
  scheduleClarify: { intent: string };
}

const DESCRIBE: { [Flow in PendingFlow]: (payload: PendingPayload[Flow]) => string } = {
  swap: ({ fromName, toName }) =>
    `Troca oferecida, à espera da resposta dele: ${fromName} por ${toName}, só hoje ou no plano.`,
  availability: ({ availableWeekdays }) =>
    `À espera da confirmação dele: treinar nesta semana só em ${weekdayList(availableWeekdays)}.`,
  openWorkout: ({ title, performedOn }) =>
    `Treino do dia ${performedOn} começado e não encerrado${title ? `: ${title}` : ''}. Perguntamos quanto durou.`,
  scheduleClarify: () => 'Perguntamos um detalhe do pedido de agenda dele, à espera da resposta.',
};
const MEAL_QUESTION =
  'Perguntamos de qual refeição é a comida que ele contou, à espera da resposta.';

@Injectable()
export class PendingFlows {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    private readonly foodChat: FoodChatService,
  ) {}

  async describe(userId: string): Promise<string[]> {
    const [flows, mealOpen] = await Promise.all([
      Promise.all([
        this.describeFlow(userId, 'swap'),
        this.describeFlow(userId, 'availability'),
        this.describeFlow(userId, 'openWorkout'),
        this.describeFlow(userId, 'scheduleClarify'),
      ]),
      this.foodChat.hasOpenQuestion(userId),
    ]);
    return [...flows.flat(), ...(mealOpen ? [MEAL_QUESTION] : [])];
  }

  private async describeFlow<Flow extends PendingFlow>(
    userId: string,
    flow: Flow,
  ): Promise<string[]> {
    const raw = await this.redis.get(this.keys.forUser(userId, 'conversation', PENDING_FLOW[flow]));
    return raw ? [DESCRIBE[flow](JSON.parse(raw) as PendingPayload[Flow])] : [];
  }
}
