import { Global, Module } from '@nestjs/common';

import { AiModule } from '../ai/ai.module';
import { PublishedAgentProfiles } from './agent-profile.reader';
import { AgentRunner } from './agent-runner';
import { AgentTaskRegistry } from './agent-task-registry';
import { ToolAgentRunner } from './tool-agent-runner';
import { RedisToolLedger } from './tool-ledger';

@Global()
@Module({
  imports: [AiModule],
  providers: [
    AgentRunner,
    AgentTaskRegistry,
    PublishedAgentProfiles,
    RedisToolLedger,
    ToolAgentRunner,
  ],
  exports: [AgentRunner, AgentTaskRegistry, PublishedAgentProfiles, ToolAgentRunner],
})
export class AgentsModule {}
