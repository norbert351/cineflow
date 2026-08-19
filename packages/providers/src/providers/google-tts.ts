import { ProviderBase } from '../base.js';
import { hashArtifact } from '../hash.js';
import { failureFromHttpStatus } from '../errors.js';
import type { TtsProvider, TtsRequest, TtsResult } from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface GoogleTtsConfig {
  apiKey: string;
  defaultVoice?: string;
}

interface GoogleSynthesizeResponse {
  audioContent?: string;
}

const DEFAULT_VOICE = 'en-US-Chirp3-HD-Falcon';

/**
 * Google Cloud Text-to-Speech provider. Thin wrapper only: key auth,
 * request normalization, base64 response decoding, error normalization.
 * No business logic.
 */
export class GoogleTtsProvider extends ProviderBase implements TtsProvider {
  readonly id = 'google-tts' as const;
  readonly capabilities = ['tts'] as const;

  private readonly apiKey: string;
  private readonly defaultVoice: string;

  constructor(config: GoogleTtsConfig, options: ProviderOptions = {}) {
    super(options);
    this.apiKey = config.apiKey;
    this.defaultVoice = config.defaultVoice ?? DEFAULT_VOICE;
  }

  async synthesize(request: TtsRequest): Promise<TtsResult> {
    return this.run(async (signal) => {
      const response = await this.fetchImpl(
        `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(this.apiKey)}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            input: { text: request.text },
            voice: {
              languageCode: 'en-US',
              name: request.voice ?? this.defaultVoice,
            },
            audioConfig: { audioEncoding: 'MP3' },
          }),
          signal,
        },
      );
      const text = await response.text();
      if (!response.ok) {
        throw failureFromHttpStatus(this.id, response.status, text);
      }
      const body = JSON.parse(text) as GoogleSynthesizeResponse;
      const audio = Buffer.from(body.audioContent ?? '', 'base64');
      return {
        artifactId: `google-tts-${hashArtifact(request.text, request.voice ?? this.defaultVoice)}`,
        audio,
        mimeType: 'audio/mpeg',
        format: 'mp3',
        voiceId: request.voice ?? this.defaultVoice,
        engine: 'google-cloud-tts',
        transcript: request.text,
      };
    });
  }
}
