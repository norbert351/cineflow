# CINEFLOW: Monorepo Folder Structure

> Version 1.0 · Status: Architecture Baseline

## 1. Repository Layout

CINEFLOW is a pnpm workspaces monorepo with Turborepo build orchestration. The layout follows the platform contract: reusable libraries in `packages`, concrete agent implementations in `agents`, concrete provider adapters in `integrations`, and runtime configuration in `configs`.

```
cineflow/
├── package.json                  # pnpm workspace root
├── pnpm-workspace.yaml
├── turbo.json                    # build orchestration
├── tsconfig.base.json
├── .env.example
├── docker-compose.yml            # redis + postgres + minio for local dev
├── README.md
│
├── docs/                         # architecture documents (this set)
│   ├── 01-product-whitepaper.md
│   ├── 02-technical-architecture.md
│   ├── 03-folder-structure.md        (this file)
│   ├── 04-database-schema.md
│   ├── 05-agent-specifications.md
│   ├── 06-api-specifications.md
│   ├── 07-json-contracts.md
│   ├── 08-queue-architecture.md
│   ├── 09-rendering-architecture.md
│   └── 10-development-roadmap.md
│
├── apps/                         # independently deployable services
│   ├── web/                      # Next.js + TailwindCSS operator dashboard
│   ├── api/                      # NestJS REST API + SSE event stream
│   └── workers/                  # NestJS BullMQ worker fleet (agents + executors)
│
├── packages/                     # reusable libraries, no deployables
│   ├── shared/                   # Zod contracts, domain types, envelope, error codes
│   ├── config/                   # env loader, ChannelConfig, workflow config loader
│   ├── llm/                      # LLM layer: OpenAI + Anthropic adapters, structured output
│   ├── providers/                # provider registry: LLM, stock media, TTS, music, SFX
│   ├── orchestration/            # workflow engine: DAG, event bus, revision loop
│   ├── timeline/                 # timeline model, scene beats, render manifest builder
│   ├── media/                    # asset ranking, dedup, licensing checks
│   ├── integrations/             # adapter interfaces + Tool Router registry
│   └── rendering/                # Remotion template registry, FFmpeg pipeline, presets
│
├── agents/                       # concrete agent implementations, one dir each
│   ├── research/
│   ├── script/
│   ├── creative-director/
│   ├── scene-planner/
│   ├── visual-director/
│   ├── asset-selector/
│   ├── editing-director/
│   ├── audio-director/
│   ├── motion-graphics/
│   ├── thumbnail/
│   ├── seo/
│   ├── quality-review/
│   └── publisher/
│
├── integrations/                 # concrete provider adapters
│   ├── pexels/                   # stock video + images
│   ├── pixabay/                  # stock video + images + music
│   ├── unsplash/                 # stock images
│   ├── fal/                      # AI image generation
│   ├── google-tts/
│   ├── openai-tts/
│   ├── elevenlabs/
│   ├── pixabay-music/
│   ├── zapsplat/                 # music + sound effects
│   ├── remotion/                 # composition render adapter
│   ├── ffmpeg/                   # encode, transcode, concat adapter
│   ├── r2/                       # Cloudflare R2 / S3-compatible storage
│   ├── youtube/                  # upload + metadata + thumbnails
│   ├── tiktok/
│   └── instagram/
│
├── configs/                      # runtime configuration, versioned
│   ├── channels/                 # per-niche channel configs (finance.json, ...)
│   ├── editing/                  # editing presets, transition library, pacing rules
│   ├── prompts/                  # versioned prompt templates per agent
│   ├── schemas/                  # JSON Schema mirrors of the Zod contracts
│   ├── workflows/                # DAG definitions per content type
│   └── templates/                # Remotion composition configs
│
├── tools/
│   ├── seed/                     # seed demo channels, projects, and configs
│   └── generate-agent/           # scaffold a new agent from the convention
│
└── infra/
    └── docker/                   # api, workers, web Dockerfiles + compose
```

## 2. Agent Folder Convention

Every agent lives under `agents/<name>/` and follows the same shape so agents are uniform and scaffoldable:

```
agents/visual-director/
├── visual-director.agent.ts        # entry, consumes the stage job
├── visual-director.service.ts      # business logic, LLM calls, provider use
├── visual-director.schema.ts       # Zod I/O (mirrors packages/shared contracts)
├── visual-director.prompts.ts      # prompt templates, versioned
├── visual-director.guard.ts        # validation and retry policy for this agent
├── visual-director.spec.ts         # unit tests
└── visual-director.integration.spec.ts
```

## 3. Integration Folder Convention

```
integrations/pexels/
├── pexels.provider.ts              # implements StockProvider interface
├── pexels.config.ts                # adapter config schema
├── pexels.types.ts                 # normalized domain types
├── pexels.spec.ts
└── index.ts                        # registers into providerRegistry
```

## 4. Package Dependency Rules

| Rule | Detail |
|---|---|
| apps → packages | Apps depend on packages only |
| Foundation packages | shared, config, agents, orchestration, timeline are foundation: no dependency on apps or on concrete integrations |
| providers → contracts | Integrations depend on shared contracts and the Tool Router, never on agents |
| web isolation | apps/web never imports integrations or agents (no provider calls in the browser bundle) |
| single direction | packages never import from apps, agents, or integrations |

## 5. Configuration Loading Order

1. `packages/config` loads and validates environment with Zod. Unknown or malformed env fails fast at boot.
2. Dotenv per environment: `.env`, `.env.local`, `.env.production`.
3. ChannelConfig, workflow definitions, editing presets, and prompt templates load from `configs/` and validate against their schemas at startup.
4. Secrets are injected via environment or vault, never committed.

## 6. Deployment Topology

| Service | Target |
|---|---|
| api | HTTP service, Docker, horizontal scaling |
| workers | Queue consumers, same image, horizontal scaling, separate render pool |
| web | Static Next.js build on Vercel or any CDN |
| Postgres, Redis, R2 | Managed, or docker-compose + MinIO for local dev |

## 7. Content Isolation Rule

Every production renders into its own workspace directory keyed by productionId. Brand-specific assets, logos, and watermarks come only from the channel config of that production. Nothing crosses production boundaries, which keeps the platform safe for white-label agency work.
