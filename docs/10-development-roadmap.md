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

## Phase 2: Workflow Engine (committed)

| Module | Scope |
|---|---|
| packages/queue | queue names, contract lockstep, BullMQ helpers |
| packages/orchestration | 12 status state machine, revision modes, workflow snapshots |
| Stage contracts | output schemas registered, mirror rule tested |

Exit criteria: a production flows through the full stage machine with valid
contracts at every hop. Committed as `f8c378a`.

## Phase 3: Provider Platform (committed)

| Module | Scope |
|---|---|
| packages/providers | LLM, stock media, image gen, voice, music, render, storage providers |
| packages/tools | 15 provider-agnostic tools with multi-provider fallback |
| packages/media | download manager, ffprobe probing, quality scoring |
| packages/storage | local, S3, R2 drivers |
| packages/cache | memory and redis cache with 7 namespaces |

Exit criteria: every provider returns the normalized response contract,
tests mock every provider, zero internet. Committed as `a5d224c`.

## Phase 4: Research Intelligence (committed)

| Module | Scope |
|---|---|
| packages/topics | TopicSpec to ResearchPlan, 8 passes |
| packages/search | provider-agnostic search |
| packages/citations | extraction and citation tracking |
| packages/knowledge | entity graph, relationships, timeline |
| packages/fact-check | claim verdicts, conflicts recorded |
| packages/ranking | 7-signal source rank, 8 quality metrics |
| packages/research | orchestrator, ResearchReport |

Exit criteria: a production reaches a validated ResearchReport that every
downstream agent consumes. Committed as `fc566fa`. See docs/12.

## Phase 5: Script Intelligence (committed)

| Module | Scope |
|---|---|
| packages/style | 11 canonical styles, configurable |
| packages/personas | channel derived personas |
| packages/story | story beats with research anchors |
| packages/narrative | emotional curve, pacing, information flow |
| packages/hooks | 8 hook types, scoring, selection |
| packages/chapters | chapter plans with facts, visuals, durations |
| packages/review | 10-metric evaluator, issue detection, revision loop |
| packages/script | orchestrator, approved ScriptReport |

Exit criteria: script passes traceability checks, review gates and the
revision loop bound by the channel quality gate, first-pass rate measured.
Committed as `33da700`. See docs/13.

## Phase 6: Creative Director (committed)

| Module | Scope |
|---|---|
| packages/director | orchestrator, CreativeBlueprint |
| packages/emotion | emotion, energy, intensity, viewer expectation per chapter |
| packages/pacing | pacing mode, energy, density per chapter |
| packages/retention | drop-off prediction, risk flags |
| packages/timeline | pre-scene durations, visual density, music intensity |
| packages/creative-review | 7-metric evaluator, weak chapter prediction |
| packages/revision | bounded revision loop, weakest dimension targeting |

Exit criteria: a production reaches a validated CreativeBlueprint that every
visual stage consumes. Committed as `6e95323`. See docs/14.

## Phase 7: Scene Planning (this phase)

| Module | Scope |
|---|---|
| packages/scenes | narration to visual beats, orchestrator, ScenePlan |
| packages/camera | 17 camera languages, intent only |
| packages/transitions | 11 transition styles, story driven |
| packages/composition | placement, depth, hierarchy per scene |
| packages/timing | duration from narration rhythm and attention |
| packages/continuity | 7-axis violation detection |
| packages/storyboard | structured storyboard per scene |
| packages/scene-review | 9-metric evaluator, targeted revision |

Exit criteria: a ScenePlan validates against the stage contract and every
downstream visual system consumes it without redesigning scene structure.
See docs/15.

## Phase 8: Visual Intelligence (this phase)

| Module | Scope |
|---|---|
| packages/visual | Visual Director: per-scene visual reasoning, camera intent, style, motion, queries |
| packages/assets | Asset Selector: search tree, assembly, review loop, VisualPlan |
| packages/media-ranking | ten-axis scoring, exact and near dedupe |
| packages/media-generation | AI generation policy, prompts, cost estimates |
| packages/licensing | license validation and commercial gate |
| packages/shot-selection | selected assets, alternatives, fallbacks, coverage |
| packages/visual-review | 10-metric evaluation, targeted revision |
| packages/media-cache | cache-first search over the media namespace |

Exit criteria: every scene has a validated visual strategy, every asset has
a quality score, every AI generation has a documented justification, no
downstream package chooses media independently, and the VisualPlan is the
single source of truth for the Timeline Builder and the Editing Director.
See docs/16.

## Phase 9: Timeline Builder Platform

| Package | Scope |
|---|---|
| `packages/timeline` | frame accuracy (drop-frame/non-drop-frame SMPTE timecode, VFR awareness, aspect ratios, resolutions), TimelinePlan model, validated serialization, structural validation, `buildTimelinePlan` builder with bounded revision loop |
| `packages/sequencing` | clip and scene order, transition boundaries, gap handling, hold and freeze frames, pre-roll and post-roll, timeline anchors |
| `packages/synchronization` | narration sentence to exact timeline ranges, music, sound effects, silence, transition synchronization |
| `packages/layers` | standard layer stack with start, end, priority, visibility, opacity, blend mode, track, dependencies |
| `packages/cues` | map, chart, lower-third, callout, label, diagram, infographic, progress, timeline-marker cues plus graphics plan |
| `packages/captions` | caption timing, grouping, line breaks, highlight words, animation hints, safe zones |
| `packages/effects-plan` | zoom, pan, blur, glow, vignette, camera shake, speed ramp, Ken Burns, parallax, mask, motion blur schedules |
| `packages/timeline-review` | conflict detection, nine-metric quality review, region-targeted revision loop |

Exit criteria: the TimelinePlan is the only source of truth for the Editing
Director, every narration sentence maps to an exact timeline range, no later
phase constructs its own timeline, and the plan becomes immutable after
approval. See docs/17.

## Phase 10: Editing Director Platform

| Package | Scope |
|---|---|
| `packages/editing` | the Editing Director: edit analysis, audio interaction planner, pipeline, revision loop, `buildEditPlan` produces the approved EditPlan |
| `packages/edit-decisions` | decision model primitives: factory, region math, type guards, traceability |
| `packages/rhythm` | shot/cut/scene/narration/information/visual-change metrics, issue detection (slow, over-edited, repetitive, static, rapid, abrupt), adaptive pacing |
| `packages/transition-direction` | story-serving transitions, hard cuts as default, chapter-boundary dissolves, pattern variety |
| `packages/motion-direction` | grounded subtle motion, ken-burns on holds, effect discipline, no repeated patterns |
| `packages/attention` | drop-off risk detection, narration synchronization checks, visual repetition, alternatives from the approved VisualPlan only |
| `packages/edit-review` | 13-metric EditReview, LOW/MEDIUM/HIGH/CRITICAL severities, HIGH and CRITICAL block approval |
| `packages/edit-revision` | region-targeted revision loop, cause/region/new decision/reason/improvement history |

Exit criteria: the EditPlan validates, every decision is traceable to an input or
creative requirement, no renderer-specific logic or asset searching exists, the
EditPlan is deterministic enough for a renderer to execute without an LLM, high
and critical review issues prevent approval, and revisions target affected
regions only. The renderer input contract is now `edit-planning-output.v1`.
See docs/18.

## Phase 11: Deterministic Rendering Engine

| Package | Scope |
|---|---|
| `packages/render-plan` | EditPlan → RenderPlan compiler, canonical hashing |
| `packages/renderer` | pipeline, render job state machine, progress, stage handler |
| `packages/ffmpeg` | safe FFmpeg adapter (argv, progress, structured errors) |
| `packages/remotion` | composition codegen from RenderPlan, bundling, rendering |
| `packages/media-processing` | trim/scale/crop/frames/audio/convert + cache |
| `packages/audio-renderer` | mix, ducking, fades, silence, normalization |
| `packages/caption-renderer` | ASS generation from the approved caption plan |
| `packages/graphics-renderer` | drawtext + SVG overlays from approved graphics |
| `packages/render-validation` | ffprobe checks, black/corrupt frames, checksums |

The renderer executes only: missing assets fail the render, every render is
validated, artifacts are reproducible (hash-recorded), and both FFmpeg and
Remotion produce real fixture videos in CI. See `docs/19-rendering-engine.md`.

## Phase 12: Video Quality Assurance and Film Critic

| Package | Scope |
|---|---|
| `packages/video-analysis` | deterministic measurement: probe, black, frozen, scene changes, frame hashes, silence, levels |
| `packages/audio-qa` | voiceover presence, clipping, silence, levels, duration, sync |
| `packages/visual-qa` | repeated footage, frozen frames, black sections, aspect, density, coverage |
| `packages/narration-qa` | narration over black or frozen, visual support, boundary drift |
| `packages/caption-qa` | coverage, timing sync, overflow, render presence |
| `packages/creative-qa` | opening, progression, ending, variety, over-editing |
| `packages/retention-qa` | static sequences, slow openings, dead sections, density |
| `packages/film-critic` | structured criticism from measured facts, never a rewrite |
| `packages/quality-aggregation` | scores, gate, targeted revision, approval, bounded loop |
| `packages/video-qa` | orchestrator: analysis pass, QA packages, critic, report |

The QA system inspects the actual rendered artifact with free local
determinism and produces a VideoQualityReport with a PASS, REVISION_REQUIRED
or REJECTED decision. Any critical issue rejects, high issues above the
threshold force a targeted revision, and the loop is bounded. Vision and
speech providers are interfaces only, no credentials required. See
`docs/20-video-qa.md`.

## Phase 13: Publishing and Distribution

| Package | Scope |
|---|---|
| `packages/platforms` | provider interface: upload, status, verify, publish, cancel, credentials |
| `packages/youtube` | YouTube adapter (injected HTTP client, real calls, no creds in code) |
| `packages/metadata` | metadata validation + grounded title/description/chapter generation |
| `packages/upload` | upload lifecycle, retry policy, idempotency, verify-before-retry |
| `packages/scheduling` | timezone-aware scheduling |
| `packages/publication` | publication state machine + provider verification |
| `packages/publishing-qa` | pre-publication gate: quality, approval, files, credentials |
| `packages/analytics` | analytics foundation: publication identity records |
| `packages/publishing` | package builder, orchestrator, queue job payloads, stage output |

The platform turns an APPROVED video into a validated PublishingPackage,
then gates it (quality report PASS, approval policy, readable video, valid
metadata, configured credentials), uploads with verify-before-retry
idempotency, and only marks a video PUBLISHED after provider verification.
Human approval is a first-class state (AUTO_PUBLISH / REQUIRES_APPROVAL).
See `docs/21-publishing.md`.

Exit criteria: one approved render publishes to a platform through a verified,
recorded artifact; TikTok and Instagram adapters reuse the same provider
interface.

## Phase 14: Analytics and Continuous Learning

| Package | Scope |
|---|---|
| `packages/metrics` | metric ids, derived metrics, time windows, window compatibility, stats, outliers |
| `packages/performance` | immutable PerformanceSnapshot store, rolling channel baseline, experiments |
| `packages/analytics` | data quality assessment, collection jobs with retry/backoff/incremental sync |
| `packages/analytics-providers` | AnalyticsProvider interface, YouTube adapter (injected HTTP, no creds), mock/unconfigured providers |
| `packages/retention-analysis` | retention curve events mapped to chapters/scenes/beats, evidence levels |
| `packages/ctr-analysis` | CTR quadrant patterns as hypotheses, never CTR alone |
| `packages/topic-analysis` | topic/subtopic outcomes with sample-size discipline |
| `packages/content-analysis` | feature-performance correlations, never causation |
| `packages/learning` | LearningSignals + ChannelLearningProfile, channel isolation |
| `packages/recommendations` | recommendation engine with evidence, confidence, impact, risk, expiry |

The platform observes published content, measures outcomes and explains
patterns without rewriting production decisions. Raw analytics data never
mutates plans directly: downstream stages consume structured
LearningSignals and the ChannelLearningProfile, which are channel-specific
by default. Confidence and sample size are tracked on every signal and
recommendation; small samples never produce strong conclusions.
See `docs/22-analytics.md`.

Exit criteria: a published artifact flows through provider collection to
snapshots, retention/CTR/topic/content analyses, learning signals, a
channel learning profile and evidence-backed recommendations, all tested
with the full mocked integration flow.

## Phase 16: Agent Access and Web Access

| Package | Scope |
|---|---|
| `packages/llm` | LLMProvider abstraction; OpenAI and Anthropic adapters only |
| `packages/artifacts` | artifact storage, ownership, signed expiring URLs |
| `packages/agent-api` | scoped agent keys, typed tools, /v1 endpoints, no publishing |
| `packages/web-api` | web routes + node:http server mounting agent and web APIs |
| `packages/web-ui` | static SPA: create, progress, result, download |

## Phase 15: SaaS Control Plane and Multi-Channel Platform

| Package | Scope |
|---|---|
| `packages/identity` | users, sessions, account status |
| `packages/organizations` | organizations, memberships, centralized RBAC |
| `packages/channels` | tenant-scoped multi-channel management |
| `packages/projects` | production projects per channel |
| `packages/production-runs` | first-class runs, 14-status machine, CAS concurrency |
| `packages/approvals` | approval center with decision trail |
| `packages/credentials` | credential refs, provider abstraction, no stored secrets |
| `packages/usage` | immutable usage events, cost model, quotas |
| `packages/audit` | immutable audit log |
| `packages/notifications` | provider-independent notifications |
| `packages/control-plane` | authenticated, tenant-enforced typed API |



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
| Draft renders from Phase 6 | final rendering optimization is Phase 9, but draft-preview renders are needed for review earlier |
| Provider adapters are thin | integration work is deliberately spread so no phase blocks on one provider |
| Every agent lands with its schema pair and tests | no agent ships without validation, failure taxonomy, and evaluation metrics |
