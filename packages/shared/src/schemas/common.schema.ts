import { z } from 'zod';

import { SubscriptionStatus } from '../enums';

export const uuidSchema = z.uuid();

export const isoDateTimeSchema = z.iso.datetime();

export const subscriptionStatusSchema = z.enum(SubscriptionStatus);

export const paginationQuerySchema = z.object({
  cursor: z.string().min(1).max(512).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
