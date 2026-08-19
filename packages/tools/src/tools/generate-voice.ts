import type { TtsProvider, TtsResult, TtsRequest } from '@cineflow/providers';
import type { Tool, ToolContext } from '../types.js';

export interface GenerateVoiceInput {
  text: string;
  voice?: string;
  speed?: number;
  format?: 'mp3' | 'wav' | 'ogg';
  /** Voicebox: voice profile name or id. */
  profile?: string;
  /** Voicebox: TTS engine id (qwen, luxtts, kokoro, ...). */
  engine?: string;
  /** Voicebox: model size (1.7B, 0.6B, ...). */
  model?: string;
  /** Voicebox: language code (en, zh, ja, ...). */
  language?: string;
  /** The channel voice profile; the provider must verify compatibility. */
  voiceProfile?: TtsRequest['voiceProfile'];
  /** Tenant scope for cache isolation. */
  tenantId?: string;
}

/**
 * GenerateVoice: text to speech. Local-first: when a Voicebox provider is
 * registered it is the preferred provider and its failure is surfaced
 * directly (VOICEBOX_UNAVAILABLE, VOICE_NOT_FOUND, ...) instead of silently
 * substituting a paid cloud TTS. Only when no Voicebox provider exists do we
 * fall back to the remaining providers in registration order.
 */
export class GenerateVoiceTool implements Tool<GenerateVoiceInput, TtsResult> {
  readonly id = 'generate-voice' as const;
  readonly description = 'synthesize voiceover audio from text';

  async execute(input: GenerateVoiceInput, context: ToolContext): Promise<TtsResult> {
    const providers = context.providers.byCapability('tts') as unknown as (TtsProvider & { id: string })[];
    if (providers.length === 0) {
      throw new Error('no tts providers registered');
    }
    const request: TtsRequest = {
      text: input.text,
      voice: input.voice,
      speed: input.speed,
      format: input.format,
      profile: input.profile,
      engine: input.engine,
      model: input.model,
      language: input.language,
      voiceProfile: input.voiceProfile,
      tenantId: input.tenantId,
    };

    const voicebox = providers.find((provider) => provider.id === 'voicebox');
    if (voicebox) {
      return voicebox.synthesize(request);
    }

    const failures: string[] = [];
    for (const provider of providers) {
      try {
        return await provider.synthesize(request);
      } catch (error) {
        failures.push(`${provider.id}: ${(error as Error).message}`);
      }
    }
    throw new Error(`all tts providers failed: ${failures.join('; ')}`);
  }
}
