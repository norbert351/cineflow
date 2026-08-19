import { ProviderBase } from '../base.js';
import { failure, failureFromHttpStatus } from '../errors.js';
import type { ChannelVoiceProfileLike, TtsProvider, TtsRequest, TtsResult } from '../families.js';
import { hashArtifact } from '../hash.js';
import type { ProviderOptions } from '../types.js';

export interface VoiceboxConfig {
  /** Voicebox API base URL. Default http://127.0.0.1:8000 */
  baseUrl?: string;
  /** Default voice profile name or id used when the request has no profile. */
  defaultProfile?: string;
  /** Default engine when the request does not pin one (qwen, luxtts, ...). */
  defaultEngine?: string;
  /** Default model size when the request does not pin one (1.7B, 0.6B, ...). */
  defaultModelSize?: string;
  /** Default language code (en, zh, ja, ...). Default en. */
  defaultLanguage?: string;
  /** Narration cache. When provided, identical requests return cached audio. */
  cache?: NarrationCache;
}

/** Cache contract used by the provider. Keys are already tenant-scoped. */
export interface NarrationCache {
  get(key: string): Promise<TtsResult | undefined>;
  set(key: string, value: TtsResult): Promise<void>;
}

interface VoiceboxProfile {
  id: string;
  name: string;
  voice_type?: string;
  preset_engine?: string | null;
  preset_voice_id?: string | null;
  default_engine?: string | null;
  /** Optional: free-text description the profile author can fill in. */
  description?: string | null;
  /** Optional: tags the profile author can attach (e.g. ["deep","calm"]). */
  tags?: string[] | null;
}

interface GenerationStatusPayload {
  id: string;
  status: string;
  duration?: number | null;
  error?: string | null;
}

const DEFAULT_BASE_URL = 'http://127.0.0.1:8000';
const DEFAULT_LANGUAGE = 'en';
const DEFAULT_MODEL_SIZE = '1.7B';

/**
 * VoiceboxProvider: adapter around the external Voicebox local TTS service
 * (jamiepine/voicebox). Thin wrapper only: health, profile resolution,
 * generation kickoff, status polling, audio retrieval, cache. No business
 * logic, no script rewriting, no voice substitution. The rest of CineFlow
 * only ever sees the TtsProvider interface.
 */
export class VoiceboxProvider extends ProviderBase implements TtsProvider {
  readonly id = 'voicebox' as const;
  readonly capabilities = ['tts'] as const;

  private readonly baseUrl: string;
  private readonly defaultProfile?: string;
  private readonly defaultEngine?: string;
  private readonly defaultModelSize: string;
  private readonly defaultLanguage: string;
  private readonly cache?: NarrationCache;

  constructor(config: VoiceboxConfig = {}, options: ProviderOptions = {}) {
    super(options);
    this.baseUrl = (config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.defaultProfile = config.defaultProfile;
    this.defaultEngine = config.defaultEngine;
    this.defaultModelSize = config.defaultModelSize ?? DEFAULT_MODEL_SIZE;
    this.defaultLanguage = config.defaultLanguage ?? DEFAULT_LANGUAGE;
    this.cache = config.cache;
  }

  /**
   * Deterministic cache key. Includes narration text, voice profile, engine,
   * model, language, format, speed, and the tenant scope so identical
   * requests within one tenant reuse audio and nothing ever crosses tenants.
   */
  cacheKeyFor(request: TtsRequest): string {
    return hashArtifact(
      'voicebox',
      request.tenantId ?? 'default',
      request.text,
      request.profile ?? this.defaultProfile ?? '',
      request.voice ?? '',
      request.engine ?? this.defaultEngine ?? '',
      request.model ?? this.defaultModelSize,
      request.language ?? this.defaultLanguage,
      request.format ?? 'wav',
      request.speed ?? 1,
      JSON.stringify(request.voiceProfile ?? {}),
    );
  }

  async synthesize(request: TtsRequest): Promise<TtsResult> {
    const cacheKey = this.cacheKeyFor(request);
    if (this.cache) {
      const cached = await this.cache.get(cacheKey);
      if (cached !== undefined) return cached;
    }
    const result = await this.run(async (signal) => {
      const generation = await this.generate(request, signal);
      const audio = await this.fetchAudio(generation.id, signal);
      const durationMs = generation.duration !== null && generation.duration !== undefined
        ? Math.round(generation.duration * 1000)
        : undefined;
      return {
        artifactId: cacheKey,
        audio,
        mimeType: 'audio/wav',
        format: 'wav',
        durationMs,
        voiceId: generation.profileId,
        engine: generation.engine,
        model: generation.modelSize,
        transcript: request.text,
        metadata: {
          generationId: generation.id,
          source: 'voicebox',
        },
      };
    });
    if (this.cache) {
      await this.cache.set(cacheKey, result);
    }
    return result;
  }

  // ------------------------------------------------------------------ steps

  private async generate(
    request: TtsRequest,
    signal: AbortSignal,
  ): Promise<{ id: string; profileId: string; engine: string; modelSize: string; duration: number | undefined }> {
    await this.assertHealthy(signal);

    const profile = await this.resolveProfile(request.profile ?? request.voice, signal);
    this.assertVoiceCompatible(profile, request.voiceProfile);
    const engine = request.engine ?? this.defaultEngine ?? profile.default_engine ?? profile.preset_engine ?? 'qwen';
    const modelSize = request.model ?? this.defaultModelSize;

    const response = await this.fetchImpl(`${this.baseUrl}/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        profile_id: profile.id,
        text: request.text,
        language: request.language ?? this.defaultLanguage,
        engine,
        model_size: modelSize,
      }),
      signal,
    });
    const bodyText = await response.text();
    if (!response.ok) {
      throw failureFromHttpStatus(this.id, response.status, bodyText);
    }
    const body = JSON.parse(bodyText) as { id?: string; status?: string; error?: string | null };
    if (!body.id) {
      throw failure(this.id, 'GENERATION_FAILED', `voicebox /generate returned no generation id: ${bodyText.slice(0, 200)}`, false, 'check the voicebox logs');
    }

    const status = await this.pollUntilDone(body.id, signal);
    if (status.status === 'failed') {
      throw failure(this.id, 'GENERATION_FAILED', `voicebox generation ${body.id} failed: ${status.error ?? 'unknown error'}`, false, 'check the voicebox logs');
    }
    if (status.duration === null || status.duration === undefined) {
      // The generated narration is the timing authority. Without a measured
      // duration we cannot build a truthful timeline, so fail clearly.
      throw failure(this.id, 'TIMING_UNAVAILABLE', `voicebox generation ${body.id} completed without a duration`, false, 'check the voicebox service version');
    }
    return { id: body.id, profileId: profile.id, engine, modelSize, duration: status.duration };
  }

  /** GET /health. Any failure means the local service is not reachable. */
  private async assertHealthy(signal: AbortSignal): Promise<void> {
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/health`, { signal });
      if (!response.ok) {
        throw failureFromHttpStatus(this.id, response.status, await response.text());
      }
    } catch (error) {
      if (isProviderFailure(error)) throw error;
      // Never forward raw error text: fetch errors can embed headers or URLs
      // that contain credentials. Sanitize before wrapping.
      throw failure(this.id, 'VOICEBOX_UNAVAILABLE', `voicebox health check failed: ${sanitizeMessage((error as Error).message)}`, true, 'start the voicebox service or check VOICEBOX_BASE_URL');
    }
  }

  private async resolveProfile(nameOrId: string | undefined, signal: AbortSignal): Promise<VoiceboxProfile> {
    const response = await this.fetchImpl(`${this.baseUrl}/profiles`, { signal });
    const bodyText = await response.text();
    if (!response.ok) {
      throw failureFromHttpStatus(this.id, response.status, bodyText);
    }
    const profiles = JSON.parse(bodyText) as VoiceboxProfile[];
    const requested = nameOrId ?? this.defaultProfile;
    if (requested) {
      const match = profiles.find((profile) => profile.id === requested || profile.name === requested);
      if (!match) {
        throw failure(this.id, 'VOICE_NOT_FOUND', `voice profile '${requested}' not found on voicebox`, false, `create the profile in voicebox or use one of: ${profiles.map((profile) => profile.name).slice(0, 8).join(', ')}`);
      }
      return match;
    }
    if (profiles.length === 0) {
      throw failure(this.id, 'VOICE_NOT_FOUND', 'voicebox has no voice profiles; create one before generating narration', false, 'create a voice profile in the voicebox UI');
    }
    return profiles[0]!;
  }

  /**
   * Voice-profile compatibility check. The channel's voice profile is the
   * editorial contract: voiceCharacter, delivery, energy, emotion, pace,
   * authority, warmth, drama, pauseStyle, and what to avoid. When the
   * channel supplies one, the resolved Voicebox profile must not contradict
   * it. A hard contradiction (the profile's own identity advertises the
   * opposite of what the channel demands) fails with VOICE_PROFILE_INCOMPATIBLE
   * — never silently switching to an unsuitable voice.
   *
   * Deliberately conservative: we only fail on evidence, not on absence of
   * evidence. A profile with no description/tags passes (no contradiction);
   * a profile whose name/voice_type/description/tags explicitly contradict
   * the channel profile fails.
   */
  private assertVoiceCompatible(profile: VoiceboxProfile, channelProfile: ChannelVoiceProfileLike | undefined): void {
    if (!channelProfile) return;
    const haystack = `${profile.name} ${profile.voice_type ?? ''} ${profile.description ?? ''} ${(profile.tags ?? []).join(' ')}`.toLowerCase();

    const hardAvoid: Array<{ token: string; detail: string }> = [
      { token: 'cheerful', detail: 'cheerful voice' },
      { token: 'happy', detail: 'cheerful voice' },
      { token: 'energetic', detail: 'energetic voice' },
      { token: 'upbeat', detail: 'upbeat voice' },
      { token: 'child', detail: 'child-like voice' },
      { token: 'kids', detail: 'child-like voice' },
      { token: 'commercial', detail: 'commercial ad voice' },
      { token: 'robotic', detail: 'robotic voice' },
      { token: 'trailer', detail: 'dramatic trailer voice' },
    ];

    const avoided = (channelProfile.avoid ?? []).join(' ').toLowerCase();
    for (const rule of hardAvoid) {
      // The profile advertises a voice the channel explicitly avoids.
      if (haystack.includes(rule.token)) {
        const channelAlsoAvoids = avoided.includes(rule.token) || avoided.includes(rule.detail);
        if (channelAlsoAvoids) {
          throw failure(
            this.id,
            'VOICE_PROFILE_INCOMPATIBLE',
            `voicebox profile '${profile.name}' advertises a ${rule.detail} while the channel voice profile requires: ${channelProfile.voiceCharacter ?? 'no character specified'} and avoids '${channelProfile.avoid?.join(', ')}'`,
            false,
            'configure a voicebox profile that matches the channel voice profile (e.g. a calm authoritative narrator)',
          );
        }
      }
    }

    // The channel demands authority/gravitas; the profile must not advertise
    // the opposite (young, bright, playful).
    const demandsAuthority = /authorit|mature|deep|calm|serious|documentary/.test((channelProfile.voiceCharacter ?? '').toLowerCase());
    const contradictsAuthority = /young|bright|playful|girly|teen/.test(haystack);
    if (demandsAuthority && contradictsAuthority) {
      throw failure(
        this.id,
        'VOICE_PROFILE_INCOMPATIBLE',
        `voicebox profile '${profile.name}' reads as a young/bright/playful voice while the channel voice profile demands authority (${channelProfile.voiceCharacter})`,
        false,
        'configure a voicebox profile whose description/tags match the channel voice character',
      );
    }
  }

  /**
   * GET /generate/{id}/status is an SSE stream. Parse data: lines until the
   * generation is completed or failed. Duration (seconds) arrives in the
   * payload when available.
   */
  private async pollUntilDone(generationId: string, signal: AbortSignal): Promise<GenerationStatusPayload> {
    const response = await this.fetchImpl(`${this.baseUrl}/generate/${generationId}/status`, { signal });
    if (!response.ok) {
      throw failureFromHttpStatus(this.id, response.status, await response.text());
    }
    const reader = response.body?.getReader();
    if (!reader) {
      throw failure(this.id, 'GENERATION_FAILED', 'voicebox status endpoint returned no body stream', false, 'check the voicebox logs');
    }
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const payload = latestPayload(buffer);
        if (payload) {
          if (payload.status === 'completed' || payload.status === 'failed') {
            return payload;
          }
          buffer = '';
        }
      }
    } finally {
      reader.releaseLock();
    }
    throw failure(this.id, 'GENERATION_FAILED', 'voicebox status stream ended before completion', false, 'check the voicebox logs');
  }

  private async fetchAudio(generationId: string, signal: AbortSignal): Promise<Uint8Array> {
    const response = await this.fetchImpl(`${this.baseUrl}/audio/${generationId}`, { signal });
    if (!response.ok) {
      throw failureFromHttpStatus(this.id, response.status, await response.text());
    }
    const audio = new Uint8Array(await response.arrayBuffer());
    if (audio.length === 0) {
      throw failure(this.id, 'AUDIO_EMPTY', 'voicebox returned empty audio for a completed generation', false, 'retry the generation in voicebox');
    }
    return audio;
  }
}

function isProviderFailure(value: unknown): boolean {
  return typeof value === 'object' && value !== null && typeof (value as { code?: unknown }).code === 'string';
}

/** Redact anything that looks like a secret or credential from messages. */
function sanitizeMessage(message: string): string {
  return message
    .replace(/(sk-[A-Za-z0-9_-]{8,})/g, '[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]{8,}/gi, '$1[REDACTED]')
    .replace(/(api[_-]?key[=:"'\s]+)[A-Za-z0-9._-]{8,}/gi, '$1[REDACTED]')
    .slice(0, 300);
}

/** Pull the newest data: payload from an SSE buffer. */
function latestPayload(buffer: string): GenerationStatusPayload | undefined {
  let payload: GenerationStatusPayload | undefined;
  for (const line of buffer.split('\n')) {
    if (!line.startsWith('data: ')) continue;
    try {
      payload = JSON.parse(line.slice(6)) as GenerationStatusPayload;
    } catch {
      // skip malformed keep-alive lines
    }
  }
  return payload;
}
