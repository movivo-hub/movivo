import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { AccountController } from './account.controller';
import { AccountService } from './account.service';
import { AvatarStorageService } from './avatar-storage.service';

@Module({
  imports: [AuthModule],
  controllers: [AccountController],
  providers: [AccountService, AvatarStorageService],
})
export class AccountModule {}
