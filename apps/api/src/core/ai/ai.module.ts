import { Module } from '@nestjs/common';

import { AppConfigService } from '../config';
import type { ModelVendorClient } from './ai.types';
import { MODEL_VENDOR_CLIENTS, ModelGateway, ModelRunRecorder } from './model-gateway';
import { ModelTierConfig } from './model-tier-config';
import { AnthropicVendor, DeepSeekVendor, GeminiVendor, OpenAiVendor } from './vendors';

@Module({
  providers: [
    {
      provide: MODEL_VENDOR_CLIENTS,
      inject: [AppConfigService],
      useFactory: (config: AppConfigService): ModelVendorClient[] => {
        const llm = config.llm;
        return [
          new DeepSeekVendor(() => config.llm.deepseekApiKey, llm.deepseekHealthDataApproved),
          new OpenAiVendor(() => config.llm.openaiApiKey, llm.openaiHealthDataApproved),
          new AnthropicVendor(() => config.llm.anthropicApiKey, llm.anthropicHealthDataApproved),
          new GeminiVendor(() => config.llm.geminiApiKey),
        ];
      },
    },
    ModelTierConfig,
    ModelRunRecorder,
    ModelGateway,
  ],
  exports: [ModelGateway, ModelTierConfig],
})
export class AiModule {}
