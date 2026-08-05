import type { MediaItem, WebSource } from '@cineflow/shared';

/**
 * Capability interfaces. Each maps to one row in docs/02-technical-
 * architecture.md section 4. A provider implements the interfaces for its
 * capabilities and nothing else.
 */

// ---------------------------------------------------------------------------
// LLM
// ---------------------------------------------------------------------------

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmRequest {
  messages: LlmMessage[];
  /** Optional JSON schema name. Provider returns structured output when set. */
  schemaName?: string;
  /** JSON schema for structured output. */
  jsonSchema?: Record<string, unknown>;
  maxTokens?: number;
  temperature?: number;
  model?: string;
}

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface LlmResult {
  text: string;
  usage: LlmUsage;
  model: string;
  /** Parsed structured output when jsonSchema was supplied. */
  structured?: unknown;
}

export interface LlmProvider {
  complete(request: LlmRequest): Promise<LlmResult>;
}

// ---------------------------------------------------------------------------
// Stock media (video and images)
// ---------------------------------------------------------------------------

export interface MediaSearchRequest {
  query: string;
  kind: 'video' | 'image';
  limit?: number;
  orientation?: 'landscape' | 'portrait' | 'square';
  minWidth?: number;
  minHeight?: number;
}

export interface StockMediaProvider {
  search(request: MediaSearchRequest): Promise<MediaItem[]>;
}

// ---------------------------------------------------------------------------
// AI image generation
// ---------------------------------------------------------------------------

export interface ImageGenRequest {
  prompt: string;
  aspectRatio?: 'landscape' | 'portrait' | 'square';
  width?: number;
  height?: number;
  negativePrompt?: string;
}

export interface ImageGenProvider {
  generate(request: ImageGenRequest): Promise<MediaItem>;
}

// ---------------------------------------------------------------------------
// Voice synthesis
// ---------------------------------------------------------------------------

export interface TtsRequest {
  text: string;
  voice?: string;
  speed?: number;
  format?: 'mp3' | 'wav' | 'ogg';
}

export interface TtsResult {
  /** Audio bytes. */
  audio: Uint8Array;
  mimeType: string;
  durationMs?: number;
}

export interface TtsProvider {
  synthesize(request: TtsRequest): Promise<TtsResult>;
}

// ---------------------------------------------------------------------------
// Music and sound effects
// ---------------------------------------------------------------------------

export interface AudioSearchRequest {
  query: string;
  kind: 'music' | 'sfx';
  limit?: number;
  durationMaxMs?: number;
  mood?: string;
}

export interface AudioSearchProvider {
  search(request: AudioSearchRequest): Promise<MediaItem[]>;
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

export interface RenderRequest {
  /** Absolute path to the render manifest (render-manifest.v1). */
  manifestPath: string;
  outputPath: string;
  width?: number;
  height?: number;
  fps?: number;
}

export interface RenderResult {
  outputPath: string;
  durationMs?: number;
  sizeBytes?: number;
}

export interface RenderProvider {
  render(request: RenderRequest): Promise<RenderResult>;
}

// ---------------------------------------------------------------------------
// Web research
// ---------------------------------------------------------------------------

export interface WebSearchRequest {
  query: string;
  limit?: number;
  /** Search engine to use when the provider supports it. */
  engine?: string;
}

export interface WebScrapeRequest {
  url: string;
  /** Limit markdown length. Default no limit. */
  maxLength?: number;
}

export interface WebResearchProvider {
  search(request: WebSearchRequest): Promise<WebSource[]>;
  scrape(request: WebScrapeRequest): Promise<WebSource>;
}
