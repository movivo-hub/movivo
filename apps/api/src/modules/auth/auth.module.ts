import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';

import { AuditService } from '../admin/audit.service';
import { AuthAuditService } from './auth-audit.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { CapabilitiesGuard } from './capabilities.guard';
import { JwtStrategy } from './jwt.strategy';
import { MfaService } from './mfa.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { PasswordService } from './password.service';
import { RolesGuard } from './roles.guard';
import { TokenDenylistService } from './token-denylist.service';
import { TokenService } from './token.service';
import { UserRoleCacheService } from './user-role-cache.service';
import { StepUpGuard } from './step-up.guard';
import { StepUpService } from './step-up.service';

@Module({
  imports: [PassportModule.register({})],
  controllers: [AuthController],
  providers: [
    AuthService,
    AuthAuditService,
    AuditService,
    MfaService,
    TokenService,
    TokenDenylistService,
    PasswordService,
    UserRoleCacheService,
    JwtStrategy,
    JwtAuthGuard,
    RolesGuard,
    CapabilitiesGuard,
    StepUpService,
    StepUpGuard,
  ],
  exports: [
    PassportModule,
    AuthService,
    AuthAuditService,
    MfaService,
    TokenService,
    PasswordService,
    UserRoleCacheService,
    JwtAuthGuard,
    RolesGuard,
    CapabilitiesGuard,
    StepUpService,
    StepUpGuard,
  ],
})
export class AuthModule {}
