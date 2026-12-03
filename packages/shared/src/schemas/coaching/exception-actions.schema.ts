import { z } from 'zod';

export const approveExceptionRequestSchema = z.object({
  note: z.string().trim().max(1_000).optional(),
});

export const closeExceptionRequestSchema = z.object({
  note: z.string().trim().min(3).max(1_000),
});
export type CloseExceptionRequest = z.infer<typeof closeExceptionRequestSchema>;
