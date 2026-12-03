import { Module } from '@nestjs/common';

import { StudentStateModule } from '../student-state/student-state.module';
import { PhysiqueAssessmentService } from './physique-assessment.service';

@Module({
  imports: [StudentStateModule],
  providers: [PhysiqueAssessmentService],
  exports: [PhysiqueAssessmentService],
})
export class BodyAssessmentModule {}
