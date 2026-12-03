import { Injectable } from '@nestjs/common';
import argon2 from 'argon2';

const DUMMY_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$WIp9ebnsRJ6vW5pOx0Fxow$6z9ZOh8eB9p2R9i4KqCVS8u2HmKHrjsGXhtWvNpYenw';

@Injectable()
export class PasswordService {
  private readonly options: argon2.HashOptions = { type: argon2.argon2id };

  hash(plain: string): Promise<string> {
    return argon2.hash(plain, this.options);
  }

  async verify(hash: string | null, plain: string): Promise<boolean> {
    if (hash === null) {
      await argon2.verify(DUMMY_HASH, plain).catch(() => false);
      return false;
    }
    try {
      return await argon2.verify(hash, plain);
    } catch {
      return false;
    }
  }
}
