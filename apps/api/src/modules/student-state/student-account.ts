import { eq } from 'drizzle-orm';

import type { StudentIdentity } from '../../core/ai/pii-scrubber';
import { users } from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';

export interface StudentAccount {
  identity: StudentIdentity;
  timezone: string | null;
}

export async function readStudentAccount(
  tx: TenantTransaction,
  userId: string,
): Promise<StudentAccount> {
  const [row] = await tx
    .select({
      name: users.name,
      whatsappName: users.whatsappName,
      email: users.email,
      phoneNumber: users.phoneNumber,
      timezone: users.timezone,
    })
    .from(users)
    .where(eq(users.id, userId));
  return {
    identity: {
      fullName: row?.name ?? row?.whatsappName ?? null,
      email: row?.email ?? null,
      phoneNumber: row?.phoneNumber ?? null,
    },
    timezone: row?.timezone ?? null,
  };
}
