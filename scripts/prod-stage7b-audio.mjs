#!/usr/bin/env node
/**
 * STAGE 7b (Compatibility Wrapper):
 * Audio mixing (voiceover + music bed + ambient/SFX) is now executed inside
 * the authoritative `executeAuthoritativeRender()` pipeline via
 * `@cineflow/audio-renderer` (`mixAudio`) and `@cineflow/renderer`
 * (`renderRenderPlan`).
 *
 * This script is retained for CLI compatibility and verifies that the unified
 * audio mix metadata (`audio-mix.json`) is present.
 */
import { existsSync, readFileSync } from 'node:fs';
import { ctx } from './lib/ctx.mjs';

if (existsSync(ctx('audio-mix.json'))) {
  const mix = JSON.parse(readFileSync(ctx('audio-mix.json'), 'utf8'));
  console.log(`AUDIO_MIX_OK duration=${((mix.durationMs ?? 0) / 1000).toFixed(2)}s tracks=${mix.trackCount ?? 0}`);
} else {
  console.log('AUDIO_MIX_DEFERRED_TO_UNIFIED_RENDER');
}
