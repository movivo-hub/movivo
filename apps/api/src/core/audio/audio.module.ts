import { Global, Module } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { AppConfigService } from '../config';
import { AUDIO_TRANSCRIPTION_PORT, type AudioTranscriptionPort } from './audio-transcription.port';
import {
  AudioTranscriptionCascade,
  type AudioTranscriptionLeg,
} from './audio-transcription-cascade';
import { GroqTranscription } from './groq-transcription';
import { OpenAiTranscription } from './openai-transcription';

export function createAudioTranscription(
  config: AppConfigService,
  logger: PinoLogger,
): AudioTranscriptionPort {
  const audio = config.audioTranscription;
  const legs: AudioTranscriptionLeg[] = [];
  if (audio.openaiApiKey && audio.openaiHealthDataApproved) {
    legs.push({
      name: 'OPENAI',
      port: new OpenAiTranscription(() => config.audioTranscription.openaiApiKey, audio.timeoutMs),
    });
  }
  if (audio.groqApiKey && audio.groqHealthDataApproved) {
    legs.push({
      name: 'GROQ',
      port: new GroqTranscription(() => config.audioTranscription.groqApiKey, audio.timeoutMs),
    });
  }
  return new AudioTranscriptionCascade(legs, logger);
}

@Global()
@Module({
  providers: [
    {
      provide: AUDIO_TRANSCRIPTION_PORT,
      inject: [AppConfigService, PinoLogger],
      useFactory: createAudioTranscription,
    },
  ],
  exports: [AUDIO_TRANSCRIPTION_PORT],
})
export class AudioModule {}
