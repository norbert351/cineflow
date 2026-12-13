# CINEFLOW Current State and Gap Analysis

Audit type: GitHub source inspection, not a VPS execution test  
Repository: norbert351/cineflow  
Branch inspected: main  
Commit inspected: 76385d2523894e1b950e4b2f820c5a9d64b60dc5  
Tree entries: 1,224  
Status: Initial source-level assessment. Verify each item against a fresh local checkout before implementation.

## 1. Existing foundations confirmed in source

| Area | Evidence | Assessment |
|---|---|---|
| Monorepo | pnpm/Turborepo, root package scripts | Exists |
| Domain packages | 100+ packages including research, script, director, scenes, camera, composition, timeline, editing, render-plan, renderer, video-qa | Broad domain foundation exists |
| Authoritative rendering | scripts/lib/authoritative-plan.mjs imports buildTimelinePlan, buildEditPlan, compileRenderPlan, renderRenderPlan and runVideoQa | Canonical Phase 1 path exists |
| Provider registry | packages/providers/src/registry.ts and factory.ts | Capability registry and env-based provider wiring exist |
| Image generation | ImageGenProvider in families.ts; FalProvider adapter | Image-generation abstraction exists, only Fal adapter was confirmed in inspected files |
| Video generation | families.ts contains no VideoGenProvider in inspected source | Missing contract and adapter family |
| Generation policy | packages/media-generation/src/index.ts | Deterministic generation decision and fixed $0.05/image estimate exist; provider-specific routing/cost metadata needs extension |
| Scene and camera planning | packages/scenes, camera, composition, storyboard and docs/15 | Domain planning exists |
| Continuity | packages/continuity/src/engine.ts | Seven-axis heuristic checks exist; character check is subject/period heuristic, not image identity validation |
| Agent API | packages/agent-api/src/agent-api.ts | Scoped agent keys and production lifecycle tools exist |
| MCP | Repository tree and targeted source search | No MCP server/package found in inspected main tree |
| REST API | docs/06 and apps/api/server.mjs/server.ts | API contracts and bootstrap sources exist; source-level mismatch needs full runtime verification |
| Durable queue | BullMQ dependency and packages/queue exist; apps/workers/engine.mjs runs pipeline | Queue primitives exist; dedicated worker integration and restart recovery need verification |
| Channel configuration | configs/channels/documentary-deep-currents.json | One committed channel config confirmed |
| Existing audit docs | docs/audit not present in main tree at inspected commit | The previously reported audit deliverables are not committed on main at this baseline |

## 2. Confirmed gaps or risks from inspected code

### G1. No MCP server
No MCP package, transport server, tool manifest or MCP integration appeared in the inspected repository tree/search. AgentApi is not MCP. Add MCP as a transport adapter over application services, not as a replacement for AgentApi or REST.

### G2. No video-generation capability contract
packages/providers/src/families.ts defines LLM, stock media, image generation, TTS, audio search, rendering and web research interfaces. No VideoGenProvider was present in the inspected file. There is no confirmed Seedance, Wan, MiniMax or Grok video adapter in the inspected provider inventory.

### G3. Existing image provider is narrow
FalProvider uses a default model of fal-ai/flux/dev. ImageGenRequest currently carries prompt, aspect ratio/dimensions and negative prompt, but no structured reference-image inputs, seed, style controls or edit operation. This is insufficient for a complete character/reference workflow.

### G4. Character continuity is not identity continuity
packages/continuity/src/engine.ts checks time, period, geography, visual density, emotion and repeated subject/camera heuristics. It does not store character identities, reference images, wardrobe versions or compare generated frames for face/identity drift.

### G5. Generation policy needs a provider-aware cost model
packages/media-generation/src/index.ts uses a fixed GENERATION_COST_PER_IMAGE_USD = 0.05. It documents why generation is needed but does not provide a verified model catalogue, video duration pricing, per-model capabilities, budget-aware provider routing or actual provider usage reconciliation.

### G6. Agent API is not a complete creative control plane
packages/agent-api exposes scoped production lifecycle and read/control operations. It does not expose granular create-character, generate-image, generate-video, edit-scene, timeline, render and asset-library tools. Its current source explicitly says there are no publishing scopes.

### G7. Existing docs contain a product-direction conflict
docs/01-product-whitepaper.md says there is no public agent API in v1 and opens it in a later phase. docs/10-development-roadmap.md places Agent Access and Web Access in a later phase. The new product decision brings agent/MCP access forward as a first-class platform surface, while retaining safe staged delivery.

### G8. API composition needs reconciliation
apps/api/server.mjs and apps/api/server.ts both compose platform services. The .mjs source includes fallback database credentials and an ephemeral signing-secret fallback. The .ts source describes WebApi mounting, but the deployed entry point and actual built/runtime wiring must be verified. Do not assume the .ts composition is active.

### G9. Worker durability needs runtime verification
apps/workers/engine.mjs contains the production pipeline runner and stage execution. The inspected API composition invokes runCineFlowPipeline directly. BullMQ package presence alone does not prove production jobs run in a separate durable worker process with safe restart recovery.

### G10. Creative Studio UI not established by the inspected evidence
The repository has web-api/web-ui packages, but the inspected tree and docs do not prove the complete BytePlus ModelArk-style interactive experience exists. Need inspect actual screens, routes and state flows before assigning exact UI completion percentages.

### G11. Rendering feature gaps
The prior Phase 1 report identified camera motion not applied to stills, transitions reduced to fades, SVG overlays not composited, and short stock clip looping limitations. Reconfirm against the current renderer code and tests before implementation.

### G12. Stillroom Stories configuration absent
Only configs/channels/documentary-deep-currents.json was present in the inspected tree. Add Stillroom Stories as configuration, not hardcoded logic.

## 3. Important strengths to preserve

- The broad domain package map already models research, scripting, creative direction, scene planning, visual planning, timeline, editing, rendering and QA.
- The renderer boundary is explicit: creative agents decide, deterministic renderer executes.
- JSON schemas and versioned contracts are already part of the architecture.
- Provider registry and normalized capabilities give a foundation for multi-provider routing.
- Asset cache, ranking, licensing and usage packages exist and should be reused.
- Agent API already has scoped keys and organization-aware backend access.
- Phase 1 authoritative rendering path must remain the only final render path.

## 4. What this audit does not prove

This source inspection did not run pnpm build, typecheck, lint, integration tests, FFmpeg tests, provider calls or a full VPS production. It does not verify live environment variables, API credentials, actual queue recovery, real provider pricing, or current external API availability. Those require a local/VPS execution audit.

## 5. Required follow-up inspection

Before implementation:
1. Clone/fetch the exact commit on the VPS and record git status.
2. Check branch and worktree state before changing files.
3. Run build, typecheck, lint and focused tests, capturing baseline.
4. Inspect apps/api runtime bootstrap, queue consumers, worker service configuration and Postgres migrations.
5. Inspect web-ui routes and current approval/revision screens.
6. Inspect renderer motion, transition, overlays and audio implementation.
7. Inspect asset storage and media-generation call sites.
8. Confirm model endpoint schemas, prices, reference support, licensing and provider job lifecycle from current official documentation.
9. Update this gap analysis with VERIFIED / PARTIAL / MISSING / BLOCKED status and file/line evidence.

## 6. Evidence rule

Do not turn an architecture document into proof that a feature works. Mark features:
- IMPLEMENTED: code path exists and tests prove it.
- PARTIAL: code exists but important integration/behavior is absent.
- DESIGNED: documented, no verified implementation.
- MISSING: no relevant implementation found after targeted inspection.
- UNVERIFIED: evidence is insufficient or runtime testing has not been done.
