import { Module, type OnModuleInit } from '@nestjs/common';

import { AgentTaskRegistry } from '../../core/agents/agent-task-registry';
import {
  answerCases,
  answerEvidenceCases,
  recipeCases,
  answerTask,
  classifyCases,
  classifyTask,
  riskCases,
  riskTask,
  specialistAnswerTasks,
  substituteCases,
  substituteTask,
} from '../conversation/tasks';
import { answerV2ForCase } from '../conversation/answer-variants';
import { AgentCaseRunner } from '../conversation/agent/agent-case-runner';
import { withChatBaseline } from '../conversation/chat-baseline-cases';
import { foodLogCases, foodLogChecks, foodLogTask } from '../nutrition/food-log-task';
import {
  foodResolveCases,
  foodResolveChecks,
  foodResolveTask,
} from '../nutrition/food-resolve-task';
import { recordUpdateCases, recordUpdateTask } from '../conversation/record-update-task';
import { routeCases, routeInboundTask } from '../conversation/route-task';
import { safeAnswerCases, safeAnswerChecks } from '../conversation/safe-answer-cases';
import { safeAnswerTask } from '../conversation/safe-answer-task';
import { scheduleRequestCases, scheduleRequestTask } from '../conversation/schedule-request-task';
import { commentExamCases, commentExamTask, readExamTask } from '../medical/exam-tasks';
import {
  explainAssessmentTask,
  explainCases,
  raceFuelingCases,
  raceFuelingTask,
  raceIntakeCases,
  raceIntakeTask,
  readFuelingFeedbackTask,
} from '../races/race-tasks';
import { habitsCases, habitsTask, recoveryCases, recoveryTask } from '../progress/analyst-tasks';
import { trainingFollowUpTask, trainingTalkTask } from '../progress/training-follow-up-tasks';
import { nutritionFollowUpTask, nutritionTalkTask } from '../progress/nutrition-follow-up-tasks';
import { cycleReviewTask, cycleWrapUpTask } from '../reassessment/reassessment-tasks';
import { photoComparisonTask } from '../reassessment/photo-tasks';
import { conversationSummaryTask } from '../progress/conversation-summary-task';
import { memoryCurationTask } from '../progress/memory-tasks';
import { cycleCareCases, cycleCareTask } from '../progress/cycle-care-tasks';
import { followUpCases } from '../progress/follow-up-cases';
import { qualityReviewTask } from '../progress/message-quality-tasks';
import {
  commitmentNudgeTask,
  reengagementMessageTask,
  reengagementPlanTask,
  trackingGapTask,
} from '../progress/reengagement-tasks';
import { missedSessionMessageTask, missedSessionPlanTask } from '../progress/missed-session-tasks';
import { painAssessmentTask, painGuidanceTask } from '../progress/pain-tasks';
import {
  enduranceReviewTask,
  strengthReviewTask,
  workoutFeedbackTask,
} from '../progress/workout-feedback-tasks';
import { preferencesCases, preferencesTask, reviewCases, reviewTask } from '../progress/tasks';
import { screenshotCases } from '../vision/vision-cases';
import { imageKindTask, mealPhotoTask, workoutScreenshotTask } from '../vision/vision-tasks';
import { foodLogAckTask } from '../nutrition/food-chat-tasks';
import { mealAdaptCases, mealAdaptChecks, mealAdaptTask } from '../nutrition/meal-adapt-task';
import { recipeAdaptCases, recipeAdaptChecks, recipeTask } from '../nutrition/recipe-task';
import {
  specialistTalkTask,
  trainingDailyTask,
  wellbeingDailyTask,
} from '../progress/daily-specialists-tasks';
import {
  dayReviewTask,
  loggingGapMessageTask,
  loggingGapPlanTask,
} from '../progress/meal-routine-tasks';
import { strengthDomainCases } from './strength-domain-cases';

@Module({ providers: [AgentCaseRunner] })
export class ExecutionTasksModule implements OnModuleInit {
  constructor(private readonly registry: AgentTaskRegistry) {}

  onModuleInit(): void {
    this.registry.register(workoutScreenshotTask, screenshotCases);
    this.registry.register(mealPhotoTask, []);
    this.registry.register(imageKindTask, []);
    this.registry.register(mealAdaptTask, mealAdaptCases, mealAdaptChecks);
    this.registry.register(recipeTask, recipeAdaptCases, recipeAdaptChecks);
    this.registry.register(foodLogAckTask, []);
    this.registry.register(dayReviewTask, []);
    this.registry.register(trainingDailyTask, followUpCases[trainingDailyTask.id] ?? []);
    this.registry.register(wellbeingDailyTask, followUpCases[wellbeingDailyTask.id] ?? []);
    this.registry.register(specialistTalkTask, followUpCases[specialistTalkTask.id] ?? []);
    this.registry.register(loggingGapPlanTask, []);
    this.registry.register(loggingGapMessageTask, []);
    this.registry.register(foodLogTask, foodLogCases, foodLogChecks);
    this.registry.register(foodResolveTask, foodResolveCases, foodResolveChecks);
    this.registry.register(recordUpdateTask, recordUpdateCases);
    this.registry.register(scheduleRequestTask, scheduleRequestCases);
    this.registry.register(classifyTask, withChatBaseline(classifyTask.id, classifyCases));
    this.registry.register(routeInboundTask, routeCases);
    this.registry.register(
      answerTask,
      withChatBaseline(answerTask.id, [...answerCases, ...answerEvidenceCases]),
      {},
      { v2: answerV2ForCase('GENERAL') },
    );
    for (const [topic, task] of Object.entries(specialistAnswerTasks)) {
      this.registry.register(
        task,
        withChatBaseline(
          task.id,
          task === specialistAnswerTasks.NUTRITION
            ? recipeCases
            : (strengthDomainCases[task.id] ?? []),
        ),
        {},
        { v2: answerV2ForCase(topic as keyof typeof specialistAnswerTasks) },
      );
    }
    this.registry.register(safeAnswerTask, safeAnswerCases, safeAnswerChecks);
    this.registry.register(substituteTask, substituteCases);
    this.registry.register(riskTask, riskCases);
    this.registry.register(reviewTask, reviewCases);
    this.registry.register(preferencesTask, preferencesCases);
    this.registry.register(recoveryTask, recoveryCases);
    this.registry.register(habitsTask, habitsCases);
    this.registry.register(painAssessmentTask, []);
    this.registry.register(painGuidanceTask, []);
    this.registry.register(strengthReviewTask, strengthDomainCases[strengthReviewTask.id] ?? []);
    this.registry.register(enduranceReviewTask, []);
    this.registry.register(workoutFeedbackTask, []);
    this.registry.register(missedSessionPlanTask, []);
    this.registry.register(missedSessionMessageTask, []);
    this.registry.register(memoryCurationTask, []);
    this.registry.register(conversationSummaryTask, []);
    this.registry.register(reengagementPlanTask, followUpCases[reengagementPlanTask.id] ?? []);
    this.registry.register(reengagementMessageTask, []);
    this.registry.register(commitmentNudgeTask, []);
    this.registry.register(trackingGapTask, followUpCases[trackingGapTask.id] ?? []);
    this.registry.register(qualityReviewTask, []);
    this.registry.register(photoComparisonTask, []);
    this.registry.register(cycleReviewTask, strengthDomainCases[cycleReviewTask.id] ?? []);
    this.registry.register(cycleWrapUpTask, []);
    this.registry.register(nutritionFollowUpTask, followUpCases[nutritionFollowUpTask.id] ?? []);
    this.registry.register(trainingFollowUpTask, followUpCases[trainingFollowUpTask.id] ?? []);
    this.registry.register(trainingTalkTask, []);
    this.registry.register(nutritionTalkTask, []);
    this.registry.register(readExamTask, []);
    this.registry.register(commentExamTask, commentExamCases);
    this.registry.register(raceIntakeTask, raceIntakeCases);
    this.registry.register(explainAssessmentTask, explainCases);
    this.registry.register(raceFuelingTask, raceFuelingCases);
    this.registry.register(readFuelingFeedbackTask, []);
    this.registry.register(cycleCareTask, cycleCareCases);
  }
}
