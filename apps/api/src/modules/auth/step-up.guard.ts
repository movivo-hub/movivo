import {
  applyDecorators,
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';

import type { AuthenticatedUser } from './jwt.strategy';
import { STEP_UP_HEADER, StepUpRequiredException, StepUpService } from './step-up.service';

export const STEP_UP_KEY = 'movivo:step-up';

@Injectable()
export class StepUpGuard implements CanActivate {
  constructor(private readonly stepUp: StepUpService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();
    if (!request.user) throw new StepUpRequiredException();
    const header = request.headers[STEP_UP_HEADER];
    await this.stepUp.assert(request.user, Array.isArray(header) ? header[0] : header);
    return true;
  }
}

export function RequireStepUp() {
  return applyDecorators(SetMetadata(STEP_UP_KEY, true), UseGuards(StepUpGuard));
}
