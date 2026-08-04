import { z } from 'zod';
import { channelConfigSchema } from './channel-config.js';
import { scriptOutputSchema } from './script.js';
import { timelinePlanningOutputSchema } from './timeline-planning.js';

export const audioPlanningInputSchema = z
  .object({
    channel: channelConfigSchema,
    script: scriptOutputSchema,
    timeline: timelinePlanningOutputSchema,
  })
  .strict();

export const voiceoverLineSchema = z
  .object({
    sceneId: z.string().min(1),
    text: z.string().min(1),
    ttsConfig: z
      .object({
        speed: z.number().min(0.5).max(2).default(1),
      })
      .strict()
      .optional(),
  })
  .strict();

export const musicCueSchema = z
  .object({
    sceneRange: z.tuple([z.string().min(1), z.string().min(1)]),
    cue: z.string().min(1),
    intensity: z.enum(['static', 'rising', 'falling', 'pulse']).default('static'),
    trackRef: z.string().min(1),
    duckingDb: z.number().nonnegative().default(6),
  })
  .strict();

export const sfxCueSchema = z
  .object({
    sceneId: z.string().min(1),
    cue: z.string().min(1),
    assetRef: z.string().min(1),
  })
  .strict();

export const audioLevelsSchema = z
  .object({
    voicePeakDb: z.number().max(0),
    musicPeakDb: z.number().max(0),
    integratedLoudnessLufs: z.number().min(-30).max(-9).default(-14),
  })
  .strict();

export const audioPlanningOutputSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    voiceover: z
      .object({
        provider: z.enum(['google-tts', 'openai-tts', 'elevenlabs', 'edge-tts']),
        voice: z.string().min(1),
        lines: z.array(voiceoverLineSchema).min(1),
      })
      .strict(),
    music: z.array(musicCueSchema).min(1),
    sfx: z.array(sfxCueSchema).default([]),
    levels: audioLevelsSchema,
  })
  .strict();

export type AudioPlanningInput = z.infer<typeof audioPlanningInputSchema>;
export type AudioPlanningOutput = z.infer<typeof audioPlanningOutputSchema>;
