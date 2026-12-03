import { QUEUE } from './jobs.config';
import { type QueueManager } from './queue-manager.service';
import { type WhatsappOutboundJob } from './whatsapp-outbound.contract';

export async function enqueueStaffQueueAlert(
  queues: QueueManager,
  logger: { warn(obj: object, msg: string): void },
  input: { caseId: string; text: string },
): Promise<void> {
  const job: WhatsappOutboundJob = {
    userId: null,
    type: 'STAFF_QUEUE_ALERT',
    text: input.text,
    dedupeId: input.caseId,
  };
  try {
    await queues.enqueue(QUEUE.whatsappOutbound, 'staff-queue-alert', job, {
      jobId: `staff-queue-alert-${input.caseId}`,
    });
  } catch (err) {
    logger.warn(
      {
        event: 'staff_queue_alert_enqueue_failed',
        caseId: input.caseId,
        err: (err as Error).message,
      },
      'não foi possível enfileirar o alerta à equipe',
    );
  }
}
