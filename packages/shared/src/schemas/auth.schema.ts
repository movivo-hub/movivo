import { z } from 'zod';

import { phoneE164Schema } from './anamnesis.schema';

export const loginSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(1).max(200),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const mfaChallengeTokenSchema = z.string().regex(/^[0-9a-f]{64}$/);

export const mfaCodeSchema = z
  .string()
  .trim()
  .min(6)
  .max(14)
  .regex(/^[0-9A-Za-z -]+$/, 'Código inválido.');

export const mfaSetupSchema = z.object({ challengeToken: mfaChallengeTokenSchema });
export const mfaChallengeCodeSchema = z.object({
  challengeToken: mfaChallengeTokenSchema,
  code: mfaCodeSchema,
});

export type MfaSetupInput = z.infer<typeof mfaSetupSchema>;
export type MfaChallengeCodeInput = z.infer<typeof mfaChallengeCodeSchema>;

export const mfaStepSchema = z.enum(['verify', 'setup']);
export type MfaStep = z.infer<typeof mfaStepSchema>;

export const mfaChallengeResponseSchema = z.object({
  mfa: z.object({ step: mfaStepSchema, challengeToken: mfaChallengeTokenSchema }),
});
export type MfaChallengeResponse = z.infer<typeof mfaChallengeResponseSchema>;

export const mfaSetupResponseSchema = z.object({
  secret: z.string(),
  otpauthUri: z.string(),
  account: z.string(),
});
export type MfaSetupResponse = z.infer<typeof mfaSetupResponseSchema>;

export const updateAccountProfileSchema = z
  .object({
    name: z.string().trim().min(1).max(255).optional(),
    phoneNumber: phoneE164Schema.optional(),
  })
  .refine((value) => value.name !== undefined || value.phoneNumber !== undefined, {
    message: 'Informe ao menos um campo para atualizar.',
  });

export type UpdateAccountProfileInput = z.infer<typeof updateAccountProfileSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(12).max(200),
});

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
