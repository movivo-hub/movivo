import { z } from 'zod';

import { controlCenterMetaSchema } from './control-center.schema';

export const conversationQualitySchema = z.enum(['legacy', 'v2']);
export const conversationContextSchema = z.enum(['legacy', 'turns']);
export const conversationEngineSchema = z.enum(['routes', 'agent']);

export const behaviorFlagsSchema = z.object({
  conversationQuality: conversationQualitySchema,
  conversationContext: conversationContextSchema,
  conversationEngine: conversationEngineSchema,
});
export type BehaviorFlags = z.infer<typeof behaviorFlagsSchema>;

export const behaviorFlagKeySchema = behaviorFlagsSchema.keyof();
export type BehaviorFlagKey = z.infer<typeof behaviorFlagKeySchema>;

export const DEFAULT_BEHAVIOR_FLAGS: Readonly<BehaviorFlags> = {
  conversationQuality: 'legacy',
  conversationContext: 'legacy',
  conversationEngine: 'routes',
};

export interface BehaviorFlagLabel {
  title: string;
  description: string;
  values: Readonly<Record<string, string>>;
}

export const BEHAVIOR_FLAG_LABELS: Readonly<Record<BehaviorFlagKey, BehaviorFlagLabel>> = {
  conversationQuality: {
    title: 'Qualidade das respostas',
    description: 'Tamanho proporcional à pergunta, raciocínio no chat e instruções enxutas.',
    values: { legacy: 'Atual', v2: 'Nova' },
  },
  conversationContext: {
    title: 'Contexto da conversa',
    description: 'Conversa em turnos, ficha do aluno estável e vários assuntos na mesma mensagem.',
    values: { legacy: 'Atual', turns: 'Nova' },
  },
  conversationEngine: {
    title: 'Motor do chat',
    description:
      'Agente com ferramentas no lugar das rotas fixas por intenção. Também muda a montagem dos protocolos e a explicação deles ao aluno.',
    values: { routes: 'Atual', agent: 'Novo' },
  },
};

export const behaviorFlagsUpdateSchema = behaviorFlagsSchema
  .partial()
  .refine((update) => Object.keys(update).length > 0, {
    message: 'Informe ao menos uma chave.',
  });
export type BehaviorFlagsUpdate = z.infer<typeof behaviorFlagsUpdateSchema>;

export const behaviorFlagsResponseSchema = z.object({
  data: z.object({ flags: behaviorFlagsSchema, canWrite: z.boolean() }),
  meta: controlCenterMetaSchema,
});
export type BehaviorFlagsResponse = z.infer<typeof behaviorFlagsResponseSchema>;
