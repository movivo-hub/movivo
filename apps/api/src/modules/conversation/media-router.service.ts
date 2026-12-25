import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { AgentRunner, AgentTaskError } from '../../core/agents/agent-runner';
import {
  MEDIA_EXAM_EVENT,
  MEDIA_INBOUND_EVENT,
  type InboundMediaEvent,
} from '../../core/event-bus/events';
import { DomainEventBus } from '../../core/event-bus/event-bus.service';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import {
  WHATSAPP_BUBBLE_SEPARATOR,
  type WhatsappOutboundJob,
} from '../jobs/whatsapp-outbound.contract';
import type { PhotoInput } from '../nutrition/food-log.service';
import { imageKindTask, type ImageKindOutput } from '../vision/vision-tasks';
import { ConversationStore } from './conversation-store';
import { FoodChatService } from './food-chat.service';
import { UNREADABLE_PRINT_MESSAGE } from './messages';
import { ConversationOrchestrator } from './orchestrator.service';
import { WorkoutPrintService } from './workout-print.service';

type MealIntent = NonNullable<ImageKindOutput['mealIntent']>;

const NO_CONTEXT = {
  methodology: async () => ({ text: '', versions: {} }),
  state: async () => ({ slices: {}, version: 0 }),
};

export const BODY_PHOTO_MESSAGE =
  'Recebi a foto, mas por aqui eu não faço a avaliação física: ela acontece na reavaliação do seu ciclo, pelo link que eu te mando. Se era uma refeição, me conta por texto o que comeu.';
export const PHOTO_QUESTION_FALLBACK =
  'Não consegui ver bem os alimentos dessa foto. Me conta por texto o que tem no prato que eu te respondo.';
export const MEAL_PHOTO_FAILED_MESSAGE =
  'Não consegui ler bem essa foto do prato. Pode me contar por texto ou áudio o que você comeu?';
export const OTHER_IMAGE_MESSAGE =
  'Recebi a imagem, mas não identifiquei uma refeição nem um exame. Se for o seu prato, me manda de novo com uma legendinha ou me conta por texto o que comeu.';

@Injectable()
export class MediaRouterService implements OnModuleInit, OnModuleDestroy {
  private unregister?: () => void;

  constructor(
    private readonly events: DomainEventBus,
    private readonly runner: AgentRunner,
    private readonly foodChat: FoodChatService,
    private readonly store: ConversationStore,
    private readonly queues: QueueManager,
    private readonly orchestrator: ConversationOrchestrator,
    private readonly prints: WorkoutPrintService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(MediaRouterService.name);
  }

  onModuleInit(): void {
    this.unregister = this.events.register<InboundMediaEvent, boolean>(MEDIA_INBOUND_EVENT, (e) =>
      this.route(e),
    );
  }

  onModuleDestroy(): void {
    this.unregister?.();
  }

  async route(event: InboundMediaEvent): Promise<boolean> {
    if (event.mediaType === 'application/pdf') return this.toExam(event);
    const photo: PhotoInput = {
      mediaType: event.mediaType,
      base64: event.bytes.toString('base64'),
    };

    let kind: 'MEAL' | 'EXAM' | 'WORKOUT_SCREEN' | 'BODY' | 'OTHER';
    let intent: MealIntent;
    try {
      const run = await this.runner.run(
        imageKindTask,
        {
          caption: event.caption ?? null,
        },
        { userId: event.userId, sources: NO_CONTEXT, images: [{ type: 'image', ...photo }] },
      );
      kind = run.output.kind;
      intent = run.output.mealIntent ?? 'LOG';
    } catch (error) {
      if (!(error instanceof AgentTaskError)) throw error;
      this.logger.warn({ userId: event.userId }, 'foto sem classificação: segue como exame');
      return this.toExam(event);
    }

    switch (kind) {
      case 'MEAL':
        return this.meal(event, photo, intent);
      case 'EXAM':
        return this.toExam(event);
      case 'WORKOUT_SCREEN':
        return this.workout(event, photo);
      case 'BODY':
        await this.reply(event, 'body-photo', BODY_PHOTO_MESSAGE);
        return true;
      case 'OTHER':
        await this.reply(event, 'other-image', OTHER_IMAGE_MESSAGE);
        return true;
    }
  }

  private async toExam(event: InboundMediaEvent): Promise<boolean> {
    return (
      (await this.events.request<InboundMediaEvent, boolean>(MEDIA_EXAM_EVENT, event)) === true
    );
  }

  private async workout(event: InboundMediaEvent, image: PhotoInput): Promise<boolean> {
    const { userId, messageKey, caption = null } = event;
    const reply = await this.prints
      .record(userId, { image, caption, messageKey })
      .catch((error: unknown) => {
        this.logger.warn({ userId, err: error }, 'leitura do print do treino falhou');
        return UNREADABLE_PRINT_MESSAGE;
      });
    await this.reply(event, 'workout-screen', reply);
    return true;
  }

  private async meal(
    event: InboundMediaEvent,
    photo: PhotoInput,
    intent: MealIntent,
  ): Promise<boolean> {
    const caption = event.caption ?? null;
    try {
      if (intent === 'ASK') {
        const foods = await this.foodChat.describePhoto(event.userId, photo, caption);
        const answer =
          foods.length > 0
            ? await this.orchestrator.answerFoodPhoto(event.userId, caption ?? '', foods)
            : PHOTO_QUESTION_FALLBACK;
        await this.reply(event, 'meal-question', answer);
        return true;
      }
      const reply =
        intent === 'QUERY'
          ? await this.foodChat.queryPhoto(event.userId, photo, caption)
          : await this.foodChat.logPhoto(event.userId, photo, caption);
      await this.reply(
        event,
        intent === 'QUERY' ? 'meal-query' : 'meal-photo',
        reply.messages.join(WHATSAPP_BUBBLE_SEPARATOR),
      );
      return true;
    } catch (error) {
      this.logger.warn(
        { userId: event.userId, err: error instanceof Error ? error.message : 'erro' },
        'leitura da foto do prato falhou',
      );
      await this.reply(event, 'meal-photo-failed', MEAL_PHOTO_FAILED_MESSAGE);
      return true;
    }
  }

  private async reply(event: InboundMediaEvent, tag: string, text: string): Promise<void> {
    await this.store.persistTurn({
      userId: event.userId,
      direction: 'OUTBOUND',
      content: text,
      validationPassed: true,
    });
    const dedupeId = `${tag}_${event.messageKey}`;
    const job: WhatsappOutboundJob = {
      userId: event.userId,
      type: 'CONVERSATION_MESSAGE',
      text,
      dedupeId,
      recorded: true,
    };
    await this.queues.enqueue(QUEUE.whatsappOutbound, 'agent-message', job, {
      jobId: `agent-message_${dedupeId}`,
    });
  }
}
