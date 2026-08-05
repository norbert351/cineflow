import type { TtsProvider, TtsResult } from '@cineflow/providers';
import type { Tool, ToolContext } from '../types.js';

export interface GenerateVoiceInput {
  text: string;
  voice?: string;
  speed?: number;
  format?: 'mp3' | 'wav' | 'ogg';
}

/**
 * GenerateVoice: text to speech. Tries TTS providers in registration order,
 * returns the first success. Agents never pick a voice provider.
 */
export class GenerateVoiceTool implements Tool<GenerateVoiceInput, TtsResult> {
  readonly id = 'generate-voice' as const;
  readonly description = 'synthesize voiceover audio from text';

  async execute(input: GenerateVoiceInput, context: ToolContext): Promise<TtsResult> {
    const providers = context.providers.byCapability('tts') as unknown as TtsProvider[];
    if (providers.length === 0) {
      throw new Error('no tts providers registered');
    }
    const failures: string[] = [];
    for (const provider of providers) {
      try {
        return await provider.synthesize({
          text: input.text,
          voice: input.voice,
          speed: input.speed,
          format: input.format,
        });
      } catch (error) {
        failures.push(`${(provider as unknown as { id: string }).id}: ${(error as Error).message}`);
      }
    }
    throw new Error(`all tts providers failed: ${failures.join('; ')}`);
  }
}
