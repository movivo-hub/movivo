import { z } from 'zod';

import { controlCenterMetaSchema } from './control-center.schema';

export const COMPONENT_STATES = ['OK', 'DEGRADED', 'DOWN', 'IDLE', 'NOT_CONFIGURED'] as const;
export type ComponentState = (typeof COMPONENT_STATES)[number];

export const COMPONENT_STATE_LABELS: Record<ComponentState, string> = {
  OK: 'Funcionando',
  DEGRADED: 'Com falhas',
  DOWN: 'Fora do ar',
  IDLE: 'Sem uso recente',
  NOT_CONFIGURED: 'Não configurado',
};

export const COMPONENT_GROUPS = ['INFRA', 'INTEGRATION', 'AI'] as const;
export type ComponentGroup = (typeof COMPONENT_GROUPS)[number];

export const COMPONENT_GROUP_LABELS: Record<ComponentGroup, string> = {
  INFRA: 'Infraestrutura',
  INTEGRATION: 'Integrações',
  AI: 'Inteligência artificial',
};

export const systemComponentSchema = z.object({
  key: z.string(),
  name: z.string(),
  group: z.enum(COMPONENT_GROUPS),
  state: z.enum(COMPONENT_STATES),
  latencyMs: z.number().nullable(),
  detail: z.string(),
});
export type SystemComponent = z.infer<typeof systemComponentSchema>;

export const systemRuntimeSchema = z.object({
  revision: z.string(),
  environment: z.string(),
  nodeVersion: z.string(),
  startedAt: z.string(),
  uptimeSeconds: z.number().int(),
  memoryRssMb: z.number(),
  heapUsedMb: z.number(),
  heapTotalMb: z.number(),
  loadAverage: z.array(z.number()),
  cpuCount: z.number().int(),
  timezone: z.string(),
});
export type SystemRuntime = z.infer<typeof systemRuntimeSchema>;

export const systemQueueSchema = z.object({
  name: z.string(),
  label: z.string(),
  waiting: z.number().int(),
  active: z.number().int(),
  delayed: z.number().int(),
  failed: z.number().int(),
  completed: z.number().int(),
  paused: z.boolean(),
});
export type SystemQueue = z.infer<typeof systemQueueSchema>;

export const failedJobSchema = z.object({
  queue: z.string(),
  queueLabel: z.string(),
  id: z.string(),
  name: z.string(),
  reason: z.string(),
  attempts: z.number().int(),
  failedAt: z.string().nullable(),
});
export type FailedJob = z.infer<typeof failedJobSchema>;

export const aiVendorHealthSchema = z.object({
  vendor: z.string(),
  name: z.string(),
  configured: z.boolean(),
  calls24h: z.number().int(),
  failed24h: z.number().int(),
  lastSuccessAt: z.string().nullable(),
  lastErrorAt: z.string().nullable(),
  lastErrorCode: z.string().nullable(),
});
export type AiVendorHealth = z.infer<typeof aiVendorHealthSchema>;

export const aiErrorGroupSchema = z.object({
  vendor: z.string(),
  model: z.string(),
  errorCode: z.string(),
  count: z.number().int(),
  lastAt: z.string(),
});

export const systemOpsSchema = z.object({
  checkedAt: z.string(),
  overall: z.enum(COMPONENT_STATES),
  components: z.array(systemComponentSchema),
  runtime: systemRuntimeSchema,
  queues: z.array(systemQueueSchema),
  failedJobs: z.array(failedJobSchema),
  ai: z.object({
    vendors: z.array(aiVendorHealthSchema),
    errors: z.array(aiErrorGroupSchema),
    calls24h: z.number().int(),
    failed24h: z.number().int(),
  }),
  outbox: z.object({
    pending: z.number().int(),
    oldestPendingAt: z.string().nullable(),
    stuckDeliveries: z.number().int(),
  }),
});
export type SystemOps = z.infer<typeof systemOpsSchema>;

export const systemOpsResponseSchema = z.object({
  data: systemOpsSchema,
  meta: controlCenterMetaSchema,
});
export type SystemOpsResponse = z.infer<typeof systemOpsResponseSchema>;

export const systemActionResponseSchema = z.object({
  data: z.object({ message: z.string() }).loose(),
  meta: controlCenterMetaSchema,
});

export const QUEUE_LABELS: Record<string, string> = {
  'ai-response': 'Respostas da IA no WhatsApp',
  'whatsapp-outbound': 'WhatsApp: envio de mensagens',
  'whatsapp-mirror': 'WhatsApp: espelho da conversa',
  'training-daily': 'Treino do dia',
  'check-in': 'Check-ins',
  'student-follow-up': 'Acompanhamento do aluno',
  'plan-rollover': 'Virada de plano',
  'cycle-reassessment': 'Reavaliação de ciclo',
  'weekly-review': 'Revisão semanal',
  'conversion-sequence': 'Sequência de conversão',
  'payment-reconciliation': 'Conciliação de pagamentos',
  'subscription-period-scan': 'Fim do período da assinatura',
  'outbox-relay': 'Outbox: publicação de eventos',
  'domain-events': 'Eventos de domínio',
  'plan-generation': 'Geração de plano',
  'protocol-auto-release': 'Liberação automática de protocolo',
  'medical-exam': 'Leitura de exames',
  'wearable-sync': 'Sincronização de relógios',
  'race-fueling': 'Provas e suplementação',
  'system-watch': 'Vigia do sistema',
  'knowledge-processing': 'Base de conhecimento',
  'knowledge-research': 'Pesquisa de evidências científicas',
  sanity: 'Verificação de saúde',
  'dead-letter': 'Falhas definitivas (dead letter)',
};

export function queueLabel(name: string): string {
  if (QUEUE_LABELS[name]) return QUEUE_LABELS[name];
  const text = name.replace(/[-_]+/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
