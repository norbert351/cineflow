# CINEFLOW Provider Platform

Phase 3 delivers the Provider Layer and the Tool Layer. This is the only
gateway through which AI agents interact with external services. No agent
calls an external API directly, ever.

## 1. Layered architecture

```
AI Agent
   |
   v
Tool (packages/tools)
   |
   v
Provider (packages/providers)
   |
   v
External Service
```

The rule is absolute: agents talk to tools, tools talk to providers,
providers talk to external APIs. Bypassing the layer is a defect.

## 2. packages/providers

Thin wrappers around external services. A provider contains exactly:

| Concern | Where |
|---|---|
| Authentication | constructor config, env-driven |
| Rate limiting | ProviderBase token bucket, maxRps option |
| Retries | ProviderBase jittered exponential backoff |
| Timeouts | ProviderBase AbortController, timeoutMs option |
| Error normalization | errors.ts, always ProviderFailure |
| Response normalization | each provider maps to MediaItem / LlmResult / TtsResult |
| Health checks | health(), default last-failure based |
| Version support | per-provider config, model or API version |
| Metrics | metrics(), calls/failures/retries/latency |

No business logic lives in providers. Every failure is a normalized
ProviderFailure: provider, code, message, retryable, suggestedAction.
Retryable failures (timeout, rate_limited, server, network, quota) are
retried by ProviderBase; permanent failures (auth, not_found,
content_policy, invalid_response) surface immediately.

### Provider inventory

| Family | Providers |
|---|---|
| LLM | openai, claude |
| Stock media | pexels, pixabay, unsplash |
| AI generation | fal |
| Web research | firecrawl, searxng |
| Voice | google-tts, openai-tts, elevenlabs |
| Music | pixabay-music, zapsplat |
| Sound effects | pixabay, zapsplat |
| Rendering | remotion, ffmpeg, hyperframes |
| Storage | r2, s3, local |

Provider ids are canonical in packages/shared contracts/provider.ts and
never invented elsewhere.

### Gateway mode (AgentRouter)

Both LLM providers can point at an OpenAI-compatible / anthropic-compatible
gateway. Set the base URL and model in the environment:

| Env var | Meaning |
|---|---|
| `OPENAI_BASE_URL` | OpenAI-compatible base URL WITH `/v1` (e.g. https://agentrouter.org/v1) |
| `OPENAI_MODEL` | Default OpenAI model (e.g. gpt-5.5) |
| `ANTHROPIC_BASE_URL` | Anthropic-compatible base URL WITHOUT `/v1` (e.g. https://agentrouter.org) |
| `ANTHROPIC_AUTH_TOKEN` | Gateway key sent as a Bearer token (AgentRouter style) |
| `ANTHROPIC_MODEL` | Default Claude model (e.g. claude-opus-4-6) |

`ANTHROPIC_AUTH_TOKEN` takes precedence over `ANTHROPIC_API_KEY` and switches
the Claude provider to Bearer auth. Without it, the provider uses the native
`x-api-key` header against api.anthropic.com. The base URLs default to the
native endpoints, so unset values keep the standard behavior.

## 3. Standard response contract

Every provider normalizes to MediaItem:

provider, providerItemId, kind, url, downloadUrl, thumbnailUrl, license,
author, width, height, durationMs, mimeType, tags, score, hash.

Provider-specific response shapes never escape the provider layer. The
hash is attached by packages/media after download, not by providers.

## 4. packages/tools

High-level capabilities. Agents never know which provider produced a
result. A tool may combine several providers with fallback.

| Tool | Providers it can fan out to |
|---|---|
| search-stock-video | pexels, pixabay |
| search-images | pexels, pixabay, unsplash |
| generate-voice | google-tts, openai-tts, elevenlabs |
| generate-thumbnail | fal |
| generate-image | fal |
| search-music | pixabay-music, zapsplat |
| search-sound-effects | pixabay, zapsplat |
| search-web | firecrawl, searxng |
| scrape-web | firecrawl (searxng is search-only) |
| download-asset | storage via packages/media |
| upload-asset | storage |
| rank-assets | none, pure ranking |
| extract-metadata | packages/media prober |
| render-timeline | ffmpeg, remotion, hyperframes |
| compress-video | ffmpeg |

Multi-provider fallback lives in packages/tools/src/fallback.ts and
nowhere else. The pattern: try providers in order, stop when enough
results exist, merge, dedupe by providerItemId and URL, rank by score.

## 5. packages/media

Centralized media intelligence: download manager (hash while streaming,
dedupe by content hash), metadata extraction via ffprobe, quality
profiles, validation, preview extraction, asset lifecycle via
AssetStore. Every downloaded asset carries a QualityProfile that becomes
searchable in later phases.

## 6. packages/storage

Unified storage abstraction. LocalStorageDriver, S3StorageDriver, and
R2StorageDriver (S3-compatible) implement one StorageDriver interface.
Storage is interchangeable; callers never know the backend.

## 7. packages/cache

Seven cache namespaces on one store interface: provider, media,
thumbnail, research, llm, voice, rendering. MemoryCacheStore is the
reference backend; RedisCacheStore is the production backend. Cache
stats feed the observability metrics.

## 8. Security

API keys are centralized in environment config (packages/config) and
validated at boot. Keys never appear in code. Provider credentials are
optional: the platform boots without a provider whose key is absent.
Rotation is a config change, no code change.

## 9. Testing

Every provider spec mocks fetch. Zero tests touch the internet. Coverage
includes retries, timeouts, fallback, cache, deduplication, failure
recovery, storage, and metadata extraction. Adding a provider means
implementing one interface and registering it; agents and tools do not
change.

## 10. LLM cost control

LLM calls are expensive and gated. The editorial pipeline NEVER sends every
asset or frame to an LLM:

1. Media selection is deterministic: media-ranking scores candidates from
   tags, provenance, scene context and reuse counts (zero LLM).
2. Media cache is query-keyed and hash-keyed: identical assets across
   providers cost one fetch (StreamingSha256 dedup in packages/media).
3. Frame analysis hashes sampled frames (sha256 per second) and groups
   repeated ranges without any LLM involvement.
4. The only optional LLM paths are QA vision/audio providers (packages/
   video-qa/providers.ts), disabled by default. When enabled, the vision
   provider inspects at most 8 narration-anchored frames per QA run, and
   the audio provider runs one analysis per artifact. Results are issue
   evidence, never the gate itself: deterministic gates always run first.
5. Every expensive call site is confined to packages/video-qa; the
   production pipeline (research → render) makes no LLM calls at all.
