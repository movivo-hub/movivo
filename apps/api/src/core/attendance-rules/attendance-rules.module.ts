import { Global, Module } from '@nestjs/common';

import { FaqService } from './faq.service';
import { ForbiddenTopicsService } from './forbidden-topics.service';
import { L1GuardrailService } from './l1-guardrail.service';

const PROVIDERS = [FaqService, ForbiddenTopicsService, L1GuardrailService];

@Global()
@Module({
  providers: PROVIDERS,
  exports: PROVIDERS,
})
export class AttendanceRulesModule {}
