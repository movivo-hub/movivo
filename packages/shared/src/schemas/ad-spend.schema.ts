import { z } from 'zod';

import { CANONICAL_CHANNELS } from '../attribution';

const isoDate = z.iso.date({ error: 'Data deve ser válida e estar em `YYYY-MM-DD`.' });

export const adSpendChannelSchema = z.enum(CANONICAL_CHANNELS);

export const createAdSpendSchema = z.object({
  channel: adSpendChannelSchema,
  campaign: z.string().trim().min(1).max(160),
  spentOn: isoDate,
  amountCents: z.number().int().positive().max(1_000_000_000),
});
export type CreateAdSpendInput = z.input<typeof createAdSpendSchema>;

export const reverseAdSpendSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});
