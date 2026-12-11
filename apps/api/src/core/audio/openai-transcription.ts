import type { AudioTranscriptionInput, AudioTranscriptionPort } from './audio-transcription.port';
import { resolveSecret, type SecretSource } from '../config/secret-source';

const OPENAI_TRANSCRIPTION_URL = 'https://api.openai.com/v1/audio/transcriptions';
const MODEL = 'gpt-4o-mini-transcribe';

interface OpenAiTranscriptionResponse {
  text?: string;
}

export class OpenAiTranscription implements AudioTranscriptionPort {
  constructor(
    private readonly apiKeySource: SecretSource,
    private readonly timeoutMs: number,
  ) {}

  private get apiKey(): string {
    return resolveSecret(this.apiKeySource) ?? '';
  }

  async transcribe({ audio, mimeType }: AudioTranscriptionInput): Promise<string> {
    if (!this.apiKey) throw new Error('Provider de transcrição sem chave configurada.');
    const form = new FormData();
    form.append('model', MODEL);
    form.append('language', 'pt');
    form.append('file', new Blob([new Uint8Array(audio)], { type: mimeType }), 'audio.ogg');

    let response: Response;
    try {
      response = await fetch(OPENAI_TRANSCRIPTION_URL, {
        method: 'POST',
        signal: AbortSignal.timeout(this.timeoutMs),
        headers: { authorization: `Bearer ${this.apiKey}` },
        body: form,
      });
    } catch (cause) {
      throw new Error('Provider de transcrição indisponível.', { cause });
    }

    if (!response.ok) {
      throw new Error(`Provider de transcrição recusou a requisição (${response.status}).`);
    }

    const payload = (await response.json()) as OpenAiTranscriptionResponse;
    const text = payload.text?.trim();
    if (!text) throw new Error('Provider de transcrição devolveu texto vazio.');
    return text;
  }
}
