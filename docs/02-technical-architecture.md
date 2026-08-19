# CINEFLOW: Technical Architecture

> Version 1.0 · Status: Architecture Baseline · Owner: Architecture Board

## 1. Overview

CINEFLOW is a pnpm-workspaces monorepo of independently deployable services and shared packages, written in TypeScript throughout. The system is a document pipeline: every stage consumes a validated JSON input, makes one decision, and emits a validated JSON output. The orchestration layer persists every artifact, so a production can pause, resume, retry, and be audited at any point.

Two hard boundaries define the system:

- The rendering layer never makes creative decisions.
- The creative agents never perform rendering.

## 2. High-Level Component Diagram

```
                          USER
                            │
                            ▼
                ┌───────────────────────┐
                │   Web App (Next.js)    │
                │  Project / Channel UI  │
                └───────────┬───────────┘
                            │ REST / SSE
                ┌───────────▼───────────┐
                │  API (NestJS)          │
                │  Auth · Validation     │
                │  Project State         │
                └───────────┬───────────┘
                            │ enqueue
                ┌───────────▼───────────┐
                │  Redis (BullMQ)        │
                │  Stage queues · Events │
                └───────────┬───────────┘
                            │ consume
    ┌───────────────────────▼───────────────────────┐
    │            Worker Fleet (NestJS)               │
    │                                                │
    │   Orchestrator (workflow engine, event bus)    │
    │   Agent runners: research · script · creative  │
    │     · scene · visual · asset · editing · audio │
    │     · motion · thumbnail · seo · review · pub  │
    │   Executors: editing · render · export         │
    └───────────────────────┬───────────────────────┘
                            │
    ┌───────────────────────▼───────────────────────┐
    │            Tool Router (integrations)          │
    │  LLM: gpt · claude                              │
    │  Stock: pexels · pixabay · unsplash            │
    │  Image: fal · TTS: google · openai · eleven    │
    │  Music: pixabay · zapsplat                     │
    │  Render: remotion · ffmpeg · Storage: r2       │
    └───────────────────────┬───────────────────────┘
                            │
    ┌───────────────────────▼───────────────────────┐
    │  PostgreSQL (Drizzle)   Object storage (R2/S3) │
    └────────────────────────────────────────────────┘
```

## 3. Intelligence Layer

The heart of the platform is the LLM layer in `packages/llm` with provider adapters in `packages/providers`.

```
                 LLM layer
                      │
        ┌─────────────┴─────────────┐
        ▼                           ▼
    OpenAI (GPT)                Anthropic (Claude)
                      │
                      ▼
            Structured JSON Output
```

Providers register by key presence: `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or both. No router switch exists. Every agent output is forced into structured JSON. Never paragraphs. The layer:

| Concern | Behavior |
|---|---|
| Capability routing | Agents request a capability and tier, not a vendor |
| Tiering | `fast` for extraction, `premium` for creative decisions |
| Structured output | JSON schema enforcement, repair retry on malformed output |
| Failover | Provider health check, automatic fallback per policy |
| Accounting | Tokens, latency, and cost recorded per agent run |
| Budgets | Per-stage token and cost caps enforced before and after the call |

## 4. Tool Layer

The Tool Router in `packages/integrations` exposes every external capability through a typed adapter interface. Concrete adapters live in `integrations/`.

| Capability | Adapters |
|---|---|
| Stock video and images | Pexels, Pixabay, Unsplash |
| AI images | Fal AI |
| Voice | Google TTS, OpenAI TTS, ElevenLabs |
| Music | Pixabay Music, ZapSplat |
| Sound effects | Pixabay, ZapSplat |
| Rendering | Remotion, FFmpeg |
| Storage | Cloudflare R2, S3-compatible |
| Publishing | YouTube, TikTok, Instagram, X, Facebook |
| LLM | OpenAI (GPT), Anthropic (Claude) |

All adapters normalize responses to CINEFLOW domain types. A provider swap touches exactly one adapter.

## 5. Module Boundaries

| Layer | Responsibility | Cannot do |
|---|---|---|
| API | Define projects, validate input, enqueue work, report state | Run provider calls |
| Orchestrator | Sequence stages, build payloads, record transitions, run revision loop | Decide creative content |
| Agents | Make one creative or analytical decision via LLM plus validation | Run side effects |
| Executors | Deterministically assemble, render, and export media | Make creative decisions |
| Integrations | Interface external services, normalize to domain types | Hold pipeline logic |
| Workers | Execute queued jobs, retry, report | Store business rules |

## 6. Clean Architecture

Each deployable uses NestJS dependency injection. Domains are split into four layers:

- domain: pure entities, value objects, and interfaces. No I/O, no framework.
- application: use cases and orchestration, depends only on domain.
- infrastructure: adapters for DB, Redis, providers, and storage, implements domain interfaces.
- presentation: controllers, DTOs, validation.

The core stays framework-agnostic and fully testable.

## 7. Provider Abstraction

Every external capability has a domain interface and a registry.

```ts
interface LlmProvider {
  readonly id: string;
  chat(messages: ChatMessage[], opts: LlmOptions): Promise<ChatResponse>;
  complete(prompt: string, opts: CompletionOptions): Promise<CompletionResponse>;
  isAvailable(): Promise<boolean>;
}

interface StockProvider {
  readonly id: string;
  searchVideos(query: StockQuery): Promise<StockResult[]>;
  searchImages(query: StockQuery): Promise<StockResult[]>;
}

interface TtsProvider {
  readonly id: string;
  synthesize(text: string, voice: VoiceSpec): Promise<AudioArtifact>;
}
```

Concrete providers register themselves:

```ts
providerRegistry.register('gpt', new OpenAiProvider(cfg));
providerRegistry.register('claude', new AnthropicProvider(cfg));
providerRegistry.register('pexels', new PexelsProvider(cfg));
```

The orchestrator resolves providers by capability and cost or failure policy. A failing provider fails over without pipeline changes.

## 8. JSON Contracts as the Contract Boundary

Every agent defines a Zod schema for input and output in `packages/shared/src/contracts`. These schemas are the single source of truth, shared between API routes, the orchestrator, the agent runtime, and the quality reviewer. Payloads are validated on every write. Every payload carries a `schemaVersion` so historical runs stay interpretable after contract changes.

## 9. State Management

| Store | Holds |
|---|---|
| PostgreSQL | Relational project, channel, production, stage, asset, render, publication state |
| Object storage (R2) | Binary media artifacts and rendered outputs |
| Redis | Transient queue state, locks, rate-limit tokens, event bus |

Production lifecycle: `draft → queued → running → review → completed | failed | cancelled`, with `paused` and `needs-human` as supported end states.

Auditability: every stage produces an immutable production_stage record with input and output schema versions, provider, model, latency, tokens, cost, and result.

## 10. Failure Handling

| Failure class | Reaction |
|---|---|
| Schema validation failure | Repair retry against the model, then dead-letter with full payload |
| Provider timeout | Retry with exponential backoff plus jitter |
| Provider outage | Failover to the next configured provider for that capability |
| Revision request | Bounded loop back to the responsible stage, not a production failure |
| Budget exceeded | Stage fails fast with a budget code, production pauses for human review |
| Persistent failure | Dead-letter queue, surfaced in the UI, production marked needs-human |

## 11. Security

| Concern | Control |
|---|---|
| API auth | JWT access tokens plus refresh tokens, argon2 password hashing |
| Machine access | Scoped API keys with prefix and hash storage |
| Worker isolation | Redis and Postgres on private network, workers not exposed |
| Provider secrets | Environment or vault injected, never in the database |
| PII | Channel and creator data not passed to providers unless required by the stage |
| Storage | Signed upload and download URLs for R2/S3 |
| Publishing | OAuth flows per platform, credentials stored encrypted, scoped per channel |

## 12. Observability

| Capability | Implementation |
|---|---|
| Logging | Structured JSON via pino, correlated by productionId and jobId |
| Metrics | Prometheus: queue depth, job duration, retry rate, cost per production |
| Tracing | OpenTelemetry across API, orchestrator, worker, provider |
| Dashboards | Bull Board for queue inspection, Grafana for metrics |
| Alerts | Budget overage, DLQ growth, first-pass rate regression |

## 13. Deployment Topology

| Service | Deployment |
|---|---|
| web | Static Next.js build, Vercel or any CDN |
| api | HTTP service, horizontally scalable, Docker |
| workers | Queue consumers, horizontally scalable, same image as api |
| Postgres | Managed or docker-compose for local |
| Redis | Managed or docker-compose for local |
| Storage | Cloudflare R2 or S3-compatible |

Rendering workers scale independently from LLM workers so a render-heavy week does not stall the pipeline.
