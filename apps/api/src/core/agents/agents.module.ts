import { Global, Module } from '@nestjs/common';

import { AiModule } from '../ai/ai.module';
import { PublishedAgentProfiles } from './agent-profile.reader';
import { AgentRunner } from './agent-runner';
import { AgentTaskRegistry } from './agent-task-registry';

@Global()
@Module({
  imports: [AiModule],
  providers: [AgentRunner, AgentTaskRegistry, PublishedAgentProfiles],
  exports: [AgentRunner, AgentTaskRegistry, PublishedAgentProfiles],
})
export class AgentsModule {}
