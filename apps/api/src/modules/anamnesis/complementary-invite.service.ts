import { Injectable } from '@nestjs/common';

import { AppConfigService } from '../../core/config';
import { ShortLinkService } from '../short-link/short-link.service';
import { AnamnesisService } from './anamnesis.service';

@Injectable()
export class ComplementaryInviteService {
  constructor(
    private readonly anamnesis: AnamnesisService,
    private readonly shortLinks: ShortLinkService,
    private readonly config: AppConfigService,
  ) {}

  async createLink(userId: string): Promise<{ url: string; expiresAt: Date }> {
    const { token, expiresAt } = await this.anamnesis.startComplementary(userId);
    const site = this.config.whatsapp.publicSiteUrl;
    const code = await this.shortLinks.create(
      `${site}/anamnese/complementar#token=${token}`,
      expiresAt,
    );
    return { url: `${site}/anamnese/c/${code}`, expiresAt };
  }
}
