import { ProviderBase } from '../base.js';
import { hashArtifact } from '../hash.js';
import { failureFromHttpStatus } from '../errors.js';
import type { TtsProvider, TtsRequest, TtsResult } from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface OpenAiTtsConfig {
  apiKey: string;
  defaultVoice?: string;
}

const DEFAULT_VOICE = 'alloy';

const MIME_BY_FORMAT: Record<NonNullable<TtsRequest['format']>, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
};

/**
 * OpenAI audio speech provider. Thin wrapper only: auth header, request
 * normalization, raw binary response passthrough, error normalization.
 * No business logic.
 */
export class OpenAiTtsProvider extends ProviderBase implements TtsProvider {
  readonly id = 'openai-tts' as const;
  readonly capabilities = ['tts'] as const;

  private readonly apiKey: string;
  private readonly defaultVoice: string;

  constructor(config: OpenAiTtsConfig, options: ProviderOptions = {}) {
    super(options);
    this.apiKey = config.apiKey;
    this.defaultVoice = config.defaultVoice ?? DEFAULT_VOICE;
  }

  async synthesize(request: TtsRequest): Promise<TtsResult> {
    return this.run(async (signal) => {
      const response = await this.fetchImpl('https://api.openai.com/v1/audio/speech', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini-tts',
          input: request.text,
          voice: request.voice ?? this.defaultVoice,
          speed: request.speed ?? 1.0,
          response_format: request.format ?? 'mp3',
        }),
        signal,
      });
      if (!response.ok) {
        const text = await response.text();
        throw failureFromHttpStatus(this.id, response.status, text);
      }
      const audio = new Uint8Array(await response.arrayBuffer());
      const format = request.format ?? 'mp3';
      return {
        artifactId: `openai-tts-${hashArtifact(request.text, request.voice ?? this.defaultVoice)}`,
        audio,
        mimeType: MIME_BY_FORMAT[format],
        format,
        voiceId: request.voice ?? this.defaultVoice,
        engine: 'openai-tts',
        model: 'gpt-4o-mini-tts',
        transcript: request.text,
      };
    });
  }
}
