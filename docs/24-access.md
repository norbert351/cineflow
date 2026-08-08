# Phase 16: Agent Access and Web Access

## Role in the pipeline

CineFlow is now a usable production platform with two access methods:

- **Agent access**: external agents (ChatGPT, Claude and similar) drive
  productions through authenticated, scoped, typed tools.
- **Web access**: a simple web application for non-technical users.

Both access methods call the SAME CineFlow API, the SAME control plane and
the SAME production engine. There is no second backend and no duplicated
production logic. CineFlow STOPS at the finished video: it never publishes
user videos to any social platform.

## LLM providers

Exactly two user-facing providers exist: **ChatGPT** (OPENAI) and
**Claude** (ANTHROPIC). The internal `LLMProvider` abstraction keeps the
engine clean:

```
LLMProvider
  -> OpenAIProvider    (OPENAI_API_KEY, validated model config)
  -> AnthropicProvider (ANTHROPIC_API_KEY, validated model config)
```

Unknown providers are rejected at configuration time. Model names come
from validated `LLMProviderConfig` (provider, model, temperature, maxTokens,
timeout, retry). Credentials live in environment variables only; they never
appear in configs, requests, responses, logs, API payloads or the frontend.

## Agent access

- **Authentication**: scoped agent API keys (`cf_agent_...`). The raw key
  is returned exactly once; only its SHA-256 hash is stored. Keys support
  expiry and revocation, and an OAuth-ready interface is reserved.
- **Scopes**: `production:create`, `production:read`, `production:control`,
  `artifact:read`, `quality:read`, `channel:read`. There are NO publishing
  scopes and no publishing tools: CineFlow does not publish user videos.
- **Boundaries**: agents never receive database access, shell access,
  FFmpeg commands or raw credentials. Every request is authenticated,
  scoped, validated and tenant-enforced.
- **Tools**: createProduction, getProduction, start/pause/resume/cancel/
  retryProduction, getProductionStatus, getProductionStages, getProductionArtifacts,
  getQualityReport, getRevisionStatus, approveProduction, requestRevision,
  downloadVideo, getVideoUrl, getCaptions, getThumbnail, getUsage, getChannel.
- **Versioned endpoints**: `POST /v1/productions`, `GET /v1/productions/:id`,
  `POST /v1/productions/:id/start|pause|resume|cancel|retry`,
  `GET /v1/productions/:id/status|artifacts|quality`, `GET /v1/artifacts/:id`.

## Web access

A single-page web application (Dashboard, Create Video, Production
Progress, Video Result, Download) that hides all pipeline complexity. The
user enters a topic and optional preferences, picks ChatGPT or Claude, and
sees human-friendly progress ("Researching your topic", "Rendering"...).
The UI contains no business logic: every action is a fetch to the CineFlow
API. A separate admin/developer view may expose stages and errors later;
the default user flow never shows package names, queues or engine details.

## Artifact delivery

`ArtifactStorage` (LocalStorage now, ObjectStorage later) references
artifacts by id: VIDEO, THUMBNAIL, CAPTIONS, SUBTITLES, AUDIO, PROJECT,
QUALITY_REPORT. Download URLs are signed with a server-side secret and
expire; tampered or expired tokens are rejected. Filesystem paths are never
exposed to clients.

## Security model

Both access methods authenticate. Tenant boundaries are enforced at the
store level (organization-scoped artifact keys) and re-checked in every
handler: user A can never reach user B's videos, agent A can never reach
agent B's productions, organization A can never reach organization B's
artifacts. RBAC and quotas from Phase 15 apply to web users; agent keys add
scope enforcement on top. LLM and analytics credentials stay server-side.

## No-publishing rule

Production completion yields `VIDEO_READY` with a secure artifact URL. The
agent backend has no publish operation, agent scopes contain no publish
permissions, and the web flow has no publish buttons or OAuth flows. The
user decides what happens next.

## Testing

llm adapter tests (OpenAI, Anthropic, unknown-provider rejection,
credential secrecy), artifact ownership and signed-URL tests, agent auth
and scope tests, full mocked agent end-to-end (request -> production ->
stages -> QA PASS -> secure video URL; no publishing), full web end-to-end
(ChatGPT and Claude on the same engine), tenant isolation, artifact
ownership and no-publishing verification.
