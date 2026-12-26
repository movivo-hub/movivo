import { Injectable } from '@nestjs/common';

import type { FoodAllergy } from '@movivo/shared';

import { HealthCipherService } from '../../core/database/health-cipher.service';
import { HealthConsentService } from '../../core/database/health-consent.service';
import { studentHealthRecords } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { allergenTerms } from '../planning/calc/allergens';
import { fold } from '../planning/tasks/common';
import { StudentStateReader } from './student-state.reader';

export const allergySummary = ({ allergen, severity }: FoodAllergy) => `${allergen} (${severity})`;

@Injectable()
export class FoodAllergyService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly cipher: HealthCipherService,
    private readonly consent: HealthConsentService,
    private readonly state: StudentStateReader,
  ) {}

  async add(userId: string, allergy: FoodAllergy): Promise<boolean> {
    if (!(await this.consent.hasActiveForUser(userId))) return false;
    const { slices } = await this.state.read(userId, ['safety']);
    if (allergenTerms(slices).includes(fold(allergy.allergen))) return true;
    const payload = await this.cipher.encryptHealth(
      JSON.stringify({ summary: allergySummary(allergy) }),
    );
    await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .insert(studentHealthRecords)
        .values({ userId, kind: 'FOOD_ALLERGY', payload, origin: 'DECLARED' }),
    );
    return true;
  }
}
