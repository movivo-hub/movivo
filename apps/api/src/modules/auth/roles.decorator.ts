import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';

import type { TenantRole } from '../../core/database';
import type { AuthenticatedUser } from './jwt.strategy';

export const ROLES_KEY = 'roles';

export const Roles = (...roles: TenantRole[]): MethodDecorator & ClassDecorator =>
  SetMetadata(ROLES_KEY, roles);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    return ctx.switchToHttp().getRequest<{ user: AuthenticatedUser }>().user;
  },
);
