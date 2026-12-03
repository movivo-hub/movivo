import { Module, type OnModuleInit } from '@nestjs/common';

import { AgentTaskRegistry } from '../../core/agents/agent-task-registry';
import { registerPlanningTasks } from './tasks/registry';

@Module({})
export class PlanningTasksModule implements OnModuleInit {
  constructor(private readonly registry: AgentTaskRegistry) {}

  onModuleInit(): void {
    registerPlanningTasks(this.registry);
  }
}
