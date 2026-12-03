import { Injectable } from '@nestjs/common';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';

import { AppConfigService } from '../../core/config';
import type { TenantRole } from '../../core/database';

export interface IssuedAccessToken {
  token: string;
  jti: string;
  expiresAt: number;
}

@Injectable()
export class TokenService {
  constructor(private readonly config: AppConfigService) {}

  signAccessToken(userId: string, role: TenantRole, jti: string = randomUUID()): IssuedAccessToken {
    const jwtConfig = this.config.jwt;
    const token = jwt.sign({ role }, jwtConfig.privateKey, {
      algorithm: jwtConfig.algorithm,
      subject: userId,
      jwtid: jti,
      keyid: jwtConfig.keyId,
      expiresIn: jwtConfig.accessTtl as jwt.SignOptions['expiresIn'],
    });
    const decoded = jwt.decode(token) as { exp: number };
    return { token, jti, expiresAt: decoded.exp };
  }

  generateRefreshSecret(): string {
    return randomBytes(32).toString('hex');
  }

  hashRefreshSecret(secret: string): string {
    return createHash('sha256').update(secret).digest('hex');
  }

  safeEqualHash(a: string, b: string): boolean {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    if (bufA.length !== bufB.length) return false;
    return timingSafeEqual(bufA, bufB);
  }
}
