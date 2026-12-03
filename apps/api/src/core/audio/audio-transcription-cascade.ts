import type { PinoLogger } from 'nestjs-pino';

import type { AudioTranscriptionInput, AudioTranscriptionPort } from './audio-transcription.port';

export interface AudioTranscriptionLeg {
  readonly name: 'OPENAI' | 'GROQ';
  readonly port: AudioTranscriptionPort;
}

export class AudioTranscriptionCascade implements AudioTranscriptionPort {
  constructor(
    private readonly legs: readonly AudioTranscriptionLeg[],
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(AudioTranscriptionCascade.name);
  }

  async transcribe(input: AudioTranscriptionInput): Promise<string> {
    if (this.legs.length === 0) {
      throw new Error(
        'Transcrição de áudio não configurada — nenhum fornecedor (OpenAI/Groq) tem ' +
          'chave e aprovação de dado de saúde ativas.',
      );
    }

    let lastError: unknown;
    for (const leg of this.legs) {
      try {
        return await leg.port.transcribe(input);
      } catch (error) {
        lastError = error;
        this.logger.warn(
          {
            event: 'audio_transcription_leg_failed',
            provider: leg.name,
            err: error instanceof Error ? error.message : 'erro desconhecido',
          },
          'perna da cascata de STT falhou — tentando a próxima',
        );
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new Error('Cascata de transcrição de áudio esgotada sem sucesso.');
  }
}
