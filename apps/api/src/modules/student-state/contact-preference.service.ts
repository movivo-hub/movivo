import { Injectable } from '@nestjs/common';

import { TenantDatabase } from '../../core/database/tenant-database.service';
import { readContactPreferences, type ContactPreferences } from './contact-preferences';

@Injectable()
export class ContactPreferenceService {
  constructor(private readonly db: TenantDatabase) {}

  of(userId: string): Promise<ContactPreferences> {
    return this.db.runAsUser(userId, 'USER', (tx) => readContactPreferences(tx, userId));
  }
}
