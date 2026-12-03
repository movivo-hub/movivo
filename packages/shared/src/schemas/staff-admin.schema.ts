import { z } from 'zod';

import { controlCenterMetaSchema } from './control-center.schema';

export const STAFF_ROLES = [
  'ADMIN',
  'PROFESSIONAL',
  'MARKETING',
  'FINANCE',
  'SUPPORT',
  'ENGINEERING',
  'DPO',
] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  ADMIN: 'Administrador (tudo)',
  PROFESSIONAL: 'Profissional (CREF/CRN)',
  MARKETING: 'Marketing',
  FINANCE: 'Financeiro',
  SUPPORT: 'Suporte',
  ENGINEERING: 'Engenharia',
  DPO: 'Encarregado de dados (DPO)',
};

export const STAFF_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Ativo',
  INACTIVE: 'Desativado',
  SUSPENDED: 'Suspenso',
  INVITED: 'Convite pendente',
};

export const staffMemberSchema = z.object({
  id: z.uuid(),
  name: z.string().nullable(),
  email: z.string(),
  role: z.enum(STAFF_ROLES),
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED', 'INVITED']),
  mfaEnabled: z.boolean(),
  activeSessions: z.number().int(),
  lastSeenAt: z.string().nullable(),
  createdAt: z.string(),
  isSelf: z.boolean(),
});
export type StaffMember = z.infer<typeof staffMemberSchema>;

export const staffListResponseSchema = z.object({
  data: z.object({
    members: z.array(staffMemberSchema),
    emailConfigured: z.boolean(),
  }),
  meta: controlCenterMetaSchema,
});
export type StaffListResponse = z.infer<typeof staffListResponseSchema>;

export const staffInviteInputSchema = z.object({
  name: z.string().trim().min(2, { error: 'Informe o nome.' }).max(120),
  email: z.email({ error: 'E-mail inválido.' }).max(255),
  phone: z
    .string()
    .transform((value) => value.replace(/\D/g, ''))
    .refine((value) => /^\d{12,15}$/.test(value), { error: 'Telefone com DDI e DDD.' }),
  role: z.enum(STAFF_ROLES),
});
export type StaffInviteInput = z.input<typeof staffInviteInputSchema>;

export const staffRoleInputSchema = z.object({ role: z.enum(STAFF_ROLES) });

export const staffActionResponseSchema = z.object({
  data: z.object({
    message: z.string(),
    inviteLink: z.string().nullable().optional(),
  }),
  meta: controlCenterMetaSchema,
});

export const staffPasswordSchema = z
  .string()
  .min(12, { error: 'Use pelo menos 12 caracteres.' })
  .max(128)
  .refine((value) => /[A-Za-z]/.test(value) && /\d/.test(value), {
    error: 'Misture letras e números.',
  });

export const inviteAcceptSchema = z.object({
  token: z.string().min(20).max(100),
  password: staffPasswordSchema,
});
