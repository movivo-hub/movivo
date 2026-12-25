import { and, eq, isNull } from 'drizzle-orm';

import { studentPreferences } from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';

export const CONTACT_DOMAIN = 'COMMUNICATION';
export const NUTRITION_FOLLOW_UP = 'nutrition_follow_up';
export const MESSAGE_VOLUME = 'message_volume';

export interface ContactPreferences {
  nutrition: boolean;
  fewerMessages: boolean;
}

export const CONTACT_RULE =
  '"identity.contact", quando vier, é o que ele pediu sobre o nosso contato. "fewerMessages": escreva uma mensagem só, de poucas frases. "nutrition" falso: deixe a alimentação de fora, sem perguntar, cobrar nem comentar registro de refeição; se ele perguntar, responda.';

export function contactPreferencesOf(
  rows: readonly { key: string; value: unknown }[],
): ContactPreferences {
  const valueOf = (key: string) => rows.find((row) => row.key === key)?.value;
  return {
    nutrition: valueOf(NUTRITION_FOLLOW_UP) !== 'OFF',
    fewerMessages: valueOf(MESSAGE_VOLUME) === 'FEWER',
  };
}

export function contactRequests(contact: ContactPreferences): { contact?: ContactPreferences } {
  return contact.nutrition && !contact.fewerMessages ? {} : { contact };
}

export async function readContactPreferences(
  tx: TenantTransaction,
  userId: string,
): Promise<ContactPreferences> {
  return contactPreferencesOf(
    await tx
      .select({ key: studentPreferences.key, value: studentPreferences.value })
      .from(studentPreferences)
      .where(
        and(
          eq(studentPreferences.userId, userId),
          eq(studentPreferences.domain, CONTACT_DOMAIN),
          isNull(studentPreferences.supersededAt),
        ),
      ),
  );
}
