import { Module } from '@nestjs/common';

import { PublishedMethodologyModule } from '../methodology/published-methodology.module';
import { EvaluationService } from './evaluation.service';

@Module({
  imports: [PublishedMethodologyModule],
  providers: [EvaluationService],
  exports: [EvaluationService],
})
export class EvaluationModule {}
