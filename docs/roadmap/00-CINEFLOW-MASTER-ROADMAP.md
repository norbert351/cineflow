# CINEFLOW Master Roadmap

Status: Planning baseline, implementation not yet authorized by this document  
Baseline commit: 76385d2523894e1b950e4b2f820c5a9d64b60dc5  
Product definition: docs/product/CINEFLOW-PLATFORM-VISION.md  
Gap assessment: docs/roadmap/01-CURRENT-STATE-AND-GAP-ANALYSIS.md  
Model policy: docs/architecture/MODEL-STRATEGY.md  
Agent interface: docs/architecture/MCP-AND-AGENT-PLATFORM.md

## 1. North star

Build one CINEFLOW platform with three connected surfaces:
- Creative Studio for direct human creation.
- REST API + MCP for external agents and applications.
- Automated Production for topic-to-video workflows.

These are interfaces to one shared production core. Do not build three separate systems.

## 2. Non-negotiable architecture

1. Existing monorepo and domain packages remain the foundation.
2. Authoritative TimelinePlan -> EditPlan -> RenderPlan -> FFmpeg -> QA remains the only final rendering path.
3. Agents produce validated structured decisions. Deterministic services execute side effects.
4. Providers implement capability contracts. The model router chooses a provider using capability, cost, quality, references, latency, health and user policy.
5. PostgreSQL owns durable project, asset, workflow, approval and usage state. Redis/BullMQ owns queue execution and coordination. Object storage owns media bytes.
6. API and MCP call application services. They must never call providers or the renderer directly.
7. All external agent access is tenant-scoped, least-privilege and auditable.
8. Publishing remains approval-gated by default.
9. Generation is budgeted, cached and asynchronous.
10. No duplicate provider, orchestration or render implementation.

## 3. Delivery phases

### Phase 0: Repository truth and architecture baseline
- Preserve this roadmap and linked product decisions in the repository.
- Complete a source-level inventory of existing packages, services, contracts, database tables, provider adapters, worker wiring, web UI and tests.
- Reconcile old docs with the current code. Mark superseded claims instead of silently leaving contradictions.
- Establish a repeatable test/build baseline from the VPS or CI.
- Produce a feature-to-code map and an implementation issue list.

Exit gate: every roadmap item is mapped to existing code, a verified gap, or an explicit deferral. No feature is declared missing solely because it is absent from one file.

### Phase 1: P0 operational reliability and security
- Dedicated BullMQ worker process and durable job recovery.
- One FFmpeg render at a time on the current VPS.
- Persist stage checkpoints, idempotency keys, retries and cancellation semantics.
- Remove hardcoded DB/signing-secret fallbacks and fail closed on missing production secrets.
- API body limits, authentication, rate limits, tenant isolation and audit events.
- Temporary-file quotas, cleanup policies and disk monitoring.
- Repair WebApi/AgentApi bootstrap and approval/revision wiring.
- Repair real YouTube resumable upload and OAuth refresh only if publishing remains in the approved product scope.
- Keep all paid model calls mocked in tests.

Exit gate: kill/restart the worker during a test production and prove it resumes safely; security tests pass; no job remains silently RUNNING; resource limits are enforced.

### Phase 2: Model gateway and affordable generation
- Add explicit ImageGenProvider and VideoGenProvider contracts with capability metadata.
- Support text-to-image, image editing where available, text-to-video, image-to-video and reference-to-video as distinct capabilities.
- Implement the first affordable image and video adapters only after API, pricing and commercial terms are verified.
- Candidate video models: MiniMax H3 Lite for inexpensive drafts, Wan 3.0 for low-cost image-to-video, Seedance 2.5 as selective escalation.
- Evaluate Seedream as an image model only after confirming the exact provider endpoint and supported reference/edit features.
- Persist model ID/version, generation settings, source asset IDs, provider job IDs, status, output metadata and cost.
- Add per-project budgets, max duration, max retries and user-selected model overrides.
- Support asynchronous submit, poll/webhook, retrieve, cancel when supported, timeout and provider outage recovery.
- Preserve provider independence. Do not couple ScenePlan, VisualPlan or RenderPlan to a vendor.

Exit gate: mocked provider tests pass; one real, manually approved low-cost benchmark passes; output is stored and reused through the existing AssetStore; cost ledger reconciles to provider usage.

### Phase 3: Character, environment and asset continuity
- Define durable Character, CharacterVersion, CharacterReferenceAsset, Environment, EnvironmentVersion and Prop/reference models.
- Add reference sheets and approved canonical assets.
- Propagate references into supported image/video generation requests.
- Add scene-level continuity metadata: identity, wardrobe, age/period, location, lighting, props and visual style.
- Upgrade continuity checks from simple adjacent-scene heuristics to reference-aware validation.
- Keep original approved references immutable; revisions create new versions.
- Add asset search, tagging, lineage, reuse and licensing controls.

Exit gate: the same recurring character can be generated in multiple scenes with reference lineage recorded, and QA flags material identity/wardrobe drift for review.

### Phase 4: Cinematic direction and generation studio
- Extend ScenePlan/VisualPlan with explicit shot size, angle, lens intent, composition, lighting, subject blocking, camera motion, action and duration.
- Add a scene editor and storyboard review experience.
- Add image/video generation panels with prompt, reference, model, resolution, duration and cost controls.
- Add generation comparison, selection, retry and revision history.
- Implement FFmpeg still-image motion and supported transitions/overlays through the canonical RenderPlan.
- Add editable timeline and preview using existing plans and renderer contracts. Do not create a competing renderer.

Exit gate: a user can create a character, generate a scene, revise it, place it on a timeline and render a valid output without using the automated long-form workflow.

### Phase 5: MCP and public agent platform
- Define stable, versioned application use cases first.
- Expose REST endpoints and MCP tools over the same services.
- Provide scoped agent credentials and granular permissions.
- Add asynchronous job handles, status retrieval, event subscriptions/webhooks and artifact retrieval.
- Include project, character, image, video, storyboard, timeline, render, QA and usage tools.
- Add MCP resource templates for project status, asset metadata, character references and production plans where useful.
- Add idempotency, tenant isolation, rate limits, budget enforcement and audit logging.
- Keep approval and publish scopes separate. Publishing must require an explicit capability and approval policy.

Exit gate: at least two independent MCP clients can create a project, generate an asset, poll a job, retrieve output and render through the same core without direct provider access.

### Phase 6: Automated production and YouTube workflow
- Connect ResearchReport -> ScriptReport -> CreativeBlueprint -> ScenePlan -> VisualPlan -> TimelinePlan -> EditPlan -> RenderPlan.
- Replace runtime shortcuts with the validated domain packages where gaps are confirmed.
- Generate narration, visuals, music/SFX and captions.
- Run QA against the actual rendered artifact.
- Add scene-targeted revision and resumable stage execution.
- Prepare YouTube metadata and upload through verified resumable upload.
- Require approval before publishing by default.

Exit gate: a complete 8-10 minute test production can be resumed, reviewed, rendered, QA-approved and uploaded as private/unlisted according to configured approval policy. No production publish without approval.

### Phase 7: Analytics, repurposing and learning
- YouTube analytics ingestion with sample-size-aware recommendations.
- Shorts and social adaptations derived from approved source production.
- Content memory to reduce repetitive topics, hooks and assets.
- Evidence-based channel learning. Analytics never silently rewrites approved production plans.

Exit gate: analytics are linked to published artifacts and recommendations include evidence, confidence and expiry.

### Phase 8: SaaS hardening and ecosystem
- Tenant plans, quotas, billing and usage credits.
- Team workspaces and collaboration.
- Public developer documentation and SDKs.
- Provider/model catalogue management.
- Template/workflow sharing and marketplace only after core reliability and demand are demonstrated.

Exit gate: independent tenant isolation, billing reconciliation, security review and operational support readiness.

## 4. Parallel work policy

While Phase 1 is underway, later phases may be researched, designed and tested in isolated branches. Do not connect experimental provider calls to production workflows before the relevant phase gate passes.

## 5. Explicit deferrals

- Large catalogue of expensive models.
- Self-hosting large image/video generation models on the 3.6 GiB VPS.
- Unrestricted autonomous publishing.
- Marketplace, billing and public template economy before core product validation.
- Replacing FFmpeg with a second render engine.
- Building every social platform integration before YouTube workflow is reliable.

## 6. Definition of done for every phase

Every phase must include:
- Source files and module map.
- Typed contracts and migrations where required.
- Unit and integration tests.
- Security and tenant-isolation checks.
- Cost and resource impact.
- Documentation and operational runbook.
- Acceptance evidence, not just a claim of completion.
- Explicit unresolved risks and owner decision points.

No phase advances because code exists. It advances only when its exit gate is demonstrated.
