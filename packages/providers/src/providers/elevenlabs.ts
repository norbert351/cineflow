import { ProviderBase } from '../base.js';
import { hashArtifact } from '../hash.js';
import { failureFromHttpStatus } from '../errors.js';
import type { TtsProvider, TtsRequest, TtsResult } from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface ElevenLabsConfig {
  apiKey: string;
  defaultVoiceId?: string;
}

const DEFAULT_VOICE_ID = '21m00Tcm4TlvDq8ikWAM';

/**
 * ElevenLabs text-to-speech provider. Thin wrapper only: xi-api-key auth,
 * request normalization, raw binary response passthrough, error
 * normalization. No business logic.
 */
export class ElevenLabsProvider extends ProviderBase implements TtsProvider {
  readonly id = 'elevenlabs' as const;
  readonly capabilities = ['tts'] as const;

  private readonly apiKey: string;
  private readonly defaultVoiceId: string;

  constructor(config: ElevenLabsConfig, options: ProviderOptions = {}) {
    super(options);
    this.apiKey = config.apiKey;
    this.defaultVoiceId = config.defaultVoiceId ?? DEFAULT_VOICE_ID;
  }

  async synthesize(request: TtsRequest): Promise<TtsResult> {
    return this.run(async (signal) => {
      const voiceId = encodeURIComponent(request.voice ?? this.defaultVoiceId);
      const response = await this.fetchImpl(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'xi-api-key': this.apiKey,
        },
        body: JSON.stringify({
          text: request.text,
          model_id: 'eleven_multilingual_v2',
          voice_settings: { stability: 0.5, similarity_boost: 0.75 },
        }),
        signal,
      });
      if (!response.ok) {
        const text = await response.text();
        throw failureFromHttpStatus(this.id, response.status, text);
      }
      const audio = new Uint8Array(await response.arrayBuffer());
      return {
        artifactId: `elevenlabs-${hashArtifact(request.text, voiceId)}`,
        audio,
        mimeType: 'audio/mpeg',
        format: 'mp3',
        voiceId,
        engine: 'elevenlabs',
        model: 'eleven_multilingual_v2',
        transcript: request.text,
      };
    });
  }
}
