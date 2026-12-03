import type { AudioTranscriptionConfig } from '../config/app-config.service';

export interface AudioTranscriptionInput {
  readonly audio: Buffer;
  readonly mimeType: string;
}

export interface AudioTranscriptionPort {
  transcribe(input: AudioTranscriptionInput): Promise<string>;
}

export const AUDIO_TRANSCRIPTION_PORT = Symbol('MOVIVO_AUDIO_TRANSCRIPTION_PORT');

export function isAudioTranscriptionConfigured(config: AudioTranscriptionConfig): boolean {
  const openaiReady = Boolean(config.openaiApiKey) && config.openaiHealthDataApproved;
  const groqReady = Boolean(config.groqApiKey) && config.groqHealthDataApproved;
  return openaiReady || groqReady;
}
