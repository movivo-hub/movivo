import { Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, isNotNull } from 'drizzle-orm';

import {
  anamnesisSessionPhotos,
  bodyAssessments,
  nutritionPlans,
  trainingPlans,
  users,
} from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { localDate, weekdayOf } from '../../core/time/student-clock';
import { QUEUE } from '../jobs/jobs.config';
import { PlanDocumentRegistry, type PlanDocumentKind } from '../jobs/plan-document.registry';
import { QueueManager } from '../jobs/queue-manager.service';
import {
  WHATSAPP_BUBBLE_SEPARATOR,
  type WhatsappDocument,
  type WhatsappOutboundJob,
} from '../jobs/whatsapp-outbound.contract';
import { PlanViewService } from './plan-view.service';
import { ProtocolGuidanceService } from './protocol-guidance.service';
import { nutritionPlanPdf, protocolPdfFileName, trainingPlanPdf } from './protocol-pdf';

export function protocolsReadyBubbles(firstName: string | null): string[] {
  return [
    [
      firstName
        ? `${firstName}, seu protocolo de treino e dieta estão prontos.`
        : 'Seu protocolo de treino e dieta estão prontos.',
      'Se algo não combinar com a sua rotina ou preferências pessoais, é só nos avisar que a gente faz os ajustes para você.',
    ].join('\n\n'),
  ];
}

export const UNREAD_PHOTOS_MESSAGE =
  'Sobre as suas fotos: elas não permitiram uma avaliação física confiável, então montamos o plano com o que você contou. Na reavaliação do fim do ciclo você pode mandar novas: corpo inteiro, boa luz, roupa justa e a câmera na altura do quadril.';

export const PROTOCOLS_READY_DOCUMENTS: readonly WhatsappDocument[] = [
  {
    plan: 'treino',
    caption: '*Protocolo de treino*: sua semana e cada sessão em detalhe.',
  },
  {
    plan: 'alimentacao',
    caption: '*Protocolo alimentar*: metas do dia, refeições e orientações.',
  },
];

export function protocolUpdatedBubbles(
  domain: 'TRAINING' | 'NUTRITION',
  firstName: string | null,
  startsOn: string | null = null,
): string[] {
  const what = domain === 'TRAINING' ? 'protocolo de treino' : 'protocolo alimentar';
  const from = startsOn
    ? `vale a partir de ${weekdayOf(startsOn)}, ${startsOn.slice(8)}/${startsOn.slice(5, 7)}`
    : 'a partir de agora, siga só este';
  return [
    firstName
      ? `${firstName}, ajustamos seu ${what} com base no seu acompanhamento.`
      : `Ajustamos seu ${what} com base no seu acompanhamento.`,
    `O PDF abaixo substitui o anterior: ${from}. Se algo não encaixar na sua rotina, é só responder aqui.`,
  ];
}

export function protocolUpdatedDocument(domain: 'TRAINING' | 'NUTRITION'): WhatsappDocument {
  return domain === 'TRAINING'
    ? {
        plan: 'treino',
        caption: '*Protocolo de treino atualizado*: substitui a versão anterior.',
      }
    : {
        plan: 'alimentacao',
        caption: '*Protocolo alimentar atualizado*: substitui a versão anterior.',
      };
}

@Injectable()
export class PlanDelivery implements OnModuleInit {
  constructor(
    private readonly db: TenantDatabase,
    private readonly queues: QueueManager,
    private readonly plans: PlanViewService,
    private readonly planDocuments: PlanDocumentRegistry,
    private readonly guidance: ProtocolGuidanceService,
  ) {}

  onModuleInit(): void {
    this.planDocuments.register({ render: (userId, kind) => this.renderPdf(userId, kind) });
  }

  async renderPdf(userId: string, kind: PlanDocumentKind) {
    const plan = await this.plans.read(userId);
    if (!plan) return null;
    const student = await this.plans.readStudent(userId);
    const fullName = student.fullName?.trim() || plan.firstName;
    if (kind === 'prova') return null;
    if (kind === 'treino') {
      return plan.training
        ? {
            buffer: await trainingPlanPdf(plan, student),
            fileName: protocolPdfFileName(kind, fullName),
          }
        : null;
    }
    return plan.nutrition
      ? {
          buffer: await nutritionPlanPdf(plan, student),
          fileName: protocolPdfFileName(kind, fullName),
        }
      : null;
  }

  async sendWhenComplete(userId: string, idempotencyKey?: string): Promise<boolean> {
    const active = await this.db.runAsSystem(async (tx) => {
      const [training] = await tx
        .select({ id: trainingPlans.id })
        .from(trainingPlans)
        .where(and(eq(trainingPlans.userId, userId), eq(trainingPlans.status, 'ACTIVE')))
        .limit(1);
      const [nutrition] = await tx
        .select({ id: nutritionPlans.id })
        .from(nutritionPlans)
        .where(and(eq(nutritionPlans.userId, userId), eq(nutritionPlans.status, 'ACTIVE')))
        .limit(1);
      return training !== undefined && nutrition !== undefined;
    });
    return active ? this.sendProtocols(userId, idempotencyKey) : false;
  }

  async sendAfterPublish(
    userId: string,
    domain: 'TRAINING' | 'NUTRITION',
    idempotencyKey?: string,
  ): Promise<boolean> {
    return (await this.hadPreviousPlan(userId, domain))
      ? this.sendUpdate(userId, domain, idempotencyKey)
      : this.sendWhenComplete(userId, idempotencyKey);
  }

  async sendUpdate(
    userId: string,
    domain: 'TRAINING' | 'NUTRITION',
    idempotencyKey?: string,
  ): Promise<boolean> {
    const dedupeId = `plan-updated_${domain}_${userId}_${idempotencyKey ?? Date.now()}`;
    const job: WhatsappOutboundJob = {
      userId,
      type: 'CONVERSATION_MESSAGE',
      dedupeId,
      text: protocolUpdatedBubbles(
        domain,
        await this.firstName(userId),
        domain === 'TRAINING' ? await this.startsLater(userId) : null,
      ).join(WHATSAPP_BUBBLE_SEPARATOR),
      documents: [protocolUpdatedDocument(domain)],
    };
    await this.enqueueWithGuidance(userId, 'plan-updated', job);
    return true;
  }

  async sendProtocols(userId: string, idempotencyKey?: string): Promise<boolean> {
    const dedupeId = `plan-ready_${userId}_${idempotencyKey ?? Date.now()}`;
    const job: WhatsappOutboundJob = {
      userId,
      type: 'CONVERSATION_MESSAGE',
      dedupeId,
      text: [
        ...protocolsReadyBubbles(await this.firstName(userId)),
        ...((await this.photosWithoutReading(userId)) ? [UNREAD_PHOTOS_MESSAGE] : []),
      ].join(WHATSAPP_BUBBLE_SEPARATOR),
      documents: PROTOCOLS_READY_DOCUMENTS,
    };
    await this.enqueueWithGuidance(userId, 'plan-ready', job);
    return true;
  }

  private async enqueueWithGuidance(
    userId: string,
    name: string,
    job: WhatsappOutboundJob,
  ): Promise<void> {
    const pending = await this.guidance.pendingFor(userId);
    await this.queues.enqueue(
      QUEUE.whatsappOutbound,
      name,
      pending ? { ...job, closingText: pending.message } : job,
      { jobId: job.dedupeId },
    );
    if (pending) await this.guidance.markSent(pending.id);
  }

  private async hadPreviousPlan(userId: string, domain: 'TRAINING' | 'NUTRITION') {
    const table = domain === 'TRAINING' ? trainingPlans : nutritionPlans;
    const rows = await this.db.runAsSystem((tx) =>
      tx
        .select({ id: table.id })
        .from(table)
        .where(and(eq(table.userId, userId), isNotNull(table.deliveredVersion)))
        .limit(2),
    );
    return rows.length >= 2;
  }

  private async photosWithoutReading(userId: string): Promise<boolean> {
    if (await this.hadPreviousPlan(userId, 'TRAINING')) return false;
    return this.db.runAsSystem(async (tx) => {
      const [photo] = await tx
        .select({ id: anamnesisSessionPhotos.id })
        .from(anamnesisSessionPhotos)
        .where(eq(anamnesisSessionPhotos.userId, userId))
        .limit(1);
      if (!photo) return false;
      const [reading] = await tx
        .select({ id: bodyAssessments.id })
        .from(bodyAssessments)
        .where(eq(bodyAssessments.userId, userId))
        .limit(1);
      return reading === undefined;
    });
  }

  private async startsLater(userId: string): Promise<string | null> {
    const [plan] = await this.db.runAsSystem((tx) =>
      tx
        .select({ startsOn: trainingPlans.startsOn, timezone: users.timezone })
        .from(trainingPlans)
        .innerJoin(users, eq(users.id, trainingPlans.userId))
        .where(and(eq(trainingPlans.userId, userId), eq(trainingPlans.status, 'ACTIVE')))
        .limit(1),
    );
    return plan && plan.startsOn > localDate(new Date(), plan.timezone) ? plan.startsOn : null;
  }

  private async firstName(userId: string): Promise<string | null> {
    const [user] = await this.db.runAsSystem((tx) =>
      tx.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1),
    );
    return user?.name?.trim().split(/\s+/)[0] || null;
  }
}
