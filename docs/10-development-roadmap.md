# CINEFLOW: Development Roadmap

> Version 1.0 · Status: Architecture Baseline
> Rule: each phase ships production-ready modules only. No phase starts while the previous phase's exit criteria are unmet.

## Phase 0: Architecture (this document set)

| Deliverable | Doc |
|---|---|
| Product whitepaper | 01 |
| Technical architecture | 02 |
| Folder structure | 03 |
| Database schema | 04 |
| Agent specifications | 05 |
| API specifications | 06 |
| JSON contracts | 07 |
| Queue architecture | 08 |
| Rendering architecture | 09 |
| Development roadmap | 10 (this file) |

Exit criteria: all ten documents internally consistent, contracts reviewed, repo skeleton committed.

## Phase 1: Foundation

| Module | Scope |
|---|---|
| Monorepo scaffold | pnpm workspaces, turbo, tsconfig, lint, test runner |
| packages/shared | envelope, error taxonomy, all contract Zod schemas |
| packages/config | env loader, ChannelConfig schema, workflow loader |
| packages/db | Drizzle schema, migrations, seed |
| Auth | register, login, refresh, JWT, argon2 |
| API | orgs, projects, channels CRUD |
| Queue core | BullMQ setup, queue constants, worker bootstrap |
| Orchestration core | workflow DAG loader, event bus, stage transitions |
| Storage | R2 adapter, signed URLs, media_cache |
| Web shell | Next.js app, auth pages, project and channel screens |

Exit criteria: create a project and channel through the web app, queue a dummy production through the full stage machine, both apps tested and documented.

## Phase 2: Research

| Module | Scope |
|---|---|
| Research Agent | research-output.v1 production, source collection |
| Citation system | source registry, claim-to-source mapping |
| Fact verification | cross-source confidence, controversy capture |
| Topic options | scoring and selection |

Exit criteria: a production reaches the end of the research stage with a verified, schema-valid research output, evaluation metrics recorded.

## Phase 3: Writing

| Module | Scope |
|---|---|
| Script Agent | hook structure, retention events, claim traceability |
| SEO Agent | title, description, tags, chapters (parallel lane) |
| Thumbnail planner | concept, headline, composition, AI brief |

Exit criteria: script passes traceability checks, seo and thumbnail outputs validate, first-pass rate measured.

## Phase 4: Creative Intelligence

| Module | Scope |
|---|---|
| Creative Director | emotional arc, pacing profile, constraints |
| Scene Planner | scene beats, visual objectives, duration estimates |
| Editing Director v1 | timeline generation, camera language, transitions |
| Story beat algebra | packages/timeline model |

Exit criteria: a production carries a complete scene plan and planned timeline before any asset is fetched. This is where the product starts becoming unique.

## Phase 5: Asset Intelligence

| Module | Scope |
|---|---|
| Pexels, Pixabay, Unsplash adapters | normalized search, rate limits |
| Fal AI adapter | image generation briefs |
| Asset Selector | subject-type routing, ranking, dedup |
| Asset Prep worker | download, transcode, cache |

Exit criteria: asset collection for a full production completes within budget, dedup rates measured, visual memory enforced.

## Phase 6: Editing Intelligence (hardest phase)

| Module | Scope |
|---|---|
| Editing Director v2 | full camera language engine, pacing engine |
| Audio Director | voice, music cues, ducking, loudness |
| Motion Graphics Agent | captions, lower thirds, charts, watermark |
| Transition Engine | deterministic transition library |
| Retention Engine | retention event placement, risk flags |
| Visual Continuity Engine | asset reuse registry, continuity checks |
| Editing Executor | render-manifest assembly |

Exit criteria: a draft-preview render exists with planned timeline, audio, and graphics, and passes a first quality review above threshold.

## Phase 7: Renderer

| Module | Scope |
|---|---|
| Remotion templates | documentary-16x9, short-9x16, podcast-clip |
| FFmpeg pipeline | encode presets, audio mix, loudness |
| Render workers | frame parallelism, checkpoint resume |
| Export engine | thumbnail frames, R2 delivery |

Exit criteria: 10-minute video renders end to end under 25 minutes on commodity hardware.

## Phase 8: Quality Control

| Module | Scope |
|---|---|
| Quality Reviewer | dimension scoring, verdicts |
| Revision loop | bounded, stage-targeted, cascade |
| Narration, visual, audio match agents | automated verification |
| Retention predictor | abandonment-point flags |
| Repetition detector, continuity checker | automated guards |

Exit criteria: first-pass pass rate at or above 85%, revisions demonstrably improve next pass.

## Phase 9: Publishing

| Module | Scope |
|---|---|
| YouTube publisher | upload, metadata, thumbnails, scheduling |
| TikTok, Instagram publishers | platform payloads |
| Publisher Agent | fan-out, per-platform payloads |
| Publication records | external IDs, URLs, status |

Exit criteria: one production publishes to multiple platforms from a single render.

## Phase 10: SaaS

| Module | Scope |
|---|---|
| Organizations and teams | roles, members, scopes |
| Templates | public template library |
| Marketplace | third-party agents, providers, templates |
| Public API | scoped API keys, metered usage |
| Billing | usage credits, subscriptions |
| Analytics | per-channel and per-production performance |

Exit criteria: third party ships a working agent without code changes to the core.

## Sequencing Notes

| Note | Detail |
|---|---|
| Quality gates run from Phase 3 | review scaffolding lands early so metrics exist before optimization |
| Draft renders from Phase 6 | final rendering optimization is Phase 7, but draft-preview renders are needed for review earlier |
| Provider adapters are thin | integration work is deliberately spread so no phase blocks on one provider |
| Every agent lands with its schema pair and tests | no agent ships without validation, failure taxonomy, and evaluation metrics |
