# CINEFLOW Current State and Gap Analysis

Audit type: source inspection and repository implementation review  
Repository: norbert351/cineflow  
Branch: feat/production-completion  
Audit commit: b647333993c9b3b209fa43ee41388cfd4050ea5e  
Status: implementation in progress. CI and PostgreSQL migration verification are running separately. No VPS deployment or live provider smoke test is claimed.

## 1. Current status by workstream

| # | Workstream | Status | Verified implementation | Remaining gap |
|---|---|---|---|---|
| 1 | Complete production pipeline | PARTIAL | `apps/workers/engine.mjs` runs research, scripting, scene planning, asset selection, timeline, edit, render and QA stages. The bounded revision loop checks the actual MP4. | Full provider-backed end-to-end run and restart test on a production-like environment. |
| 2 | MCP agent control | PARTIAL | `apps/api/server.ts` exposes authenticated `POST /mcp`, scoped tools and shared application services. | Independent MCP client interoperability tests, protocol edge cases and tool permission matrix tests. |
| 3 | Editing engine | PARTIAL | TimelinePlan, EditPlan, RenderPlan and FFmpeg remain the canonical render path. | Complete behavior verification for camera motion, transitions, overlays, audio mixing, aspect ratios and render caching. |
| 4 | Job recovery | PARTIAL | Production and image jobs use separate BullMQ workers. Image/video job records and spend reservations are stored in PostgreSQL. Image jobs use bounded retries for normalized transient provider failures. | Video submission ambiguity recovery, reconciliation for database/Redis outbox gaps, stale lease recovery tests and operational worker health monitoring. |
| 5 | Asset management | PARTIAL | Local, S3 and R2 storage drivers exist. Production artifacts use the tenant-scoped ArtifactStore. | A project-level asset catalog, generated-image ingestion into owned storage, checksum/metadata validation, lifecycle cleanup and durable asset linking. |
| 6 | Visual continuity | PARTIAL | Character and environment profiles are versioned and stored in PostgreSQL. Studio documents, including timeline versions, are tenant-scoped and stored in PostgreSQL. | Automated image identity/wardrobe/location drift checks and end-to-end continuity tests across generated scenes. |
| 7 | Automated QA | PARTIAL | The pipeline probes the final MP4, runs technical/content QA and supports a bounded reject-and-rerender loop. Vision QA can be enabled with `CINEFLOW_VISION_QA=1`. | Vision QA provider configuration, repeatable fixture coverage and production threshold calibration. |
| 8 | Security and operations | PARTIAL | Production requires explicit database credentials and a stable signing secret. Core and Studio tables use forced tenant RLS. Health and readiness endpoints exist. | Verify least-privilege runtime role grants, auth/session flows, rate limits across multiple API instances, secrets rotation, backup restore and alerting. |
| 9 | Deployment and publishing | PARTIAL | A tracked PostgreSQL migration runner, API/worker systemd units and a deployment runbook exist. Publishing has platform adapters and scheduling logic. | Green CI, live VPS smoke test, real provider credential tests, real publishing credentials and backup/rollback rehearsal. |

## 2. Implemented on the completion branch

- The API no longer consumes long-running production jobs. `apps/workers/production-worker.ts` owns production and image-generation queue consumption.
- Production requires Redis for queued execution. Development can still use the inline image worker path.
- `PostgresImageGenerationStore` and `PostgresVideoGenerationStore` persist job state in `saas.generation_jobs`.
- Generation cost reservations are written to `saas.usage_reservations` and settled or released with terminal job transitions.
- Character and environment profiles use tenant-scoped PostgreSQL tables.
- Studio research, script, brief, blueprint, scene plan, storyboard and timeline documents are versioned in `saas.studio_documents`.
- The production engine reads the saved timeline from PostgreSQL.
- The migration runner applies both `supabase/migrations` and `packages/control-plane/migrations`, tracks applied files and stops on failure.
- The API exposes `/healthz` and `/readyz`.
- Production runtime and migration database connections can be separated with `DATABASE_URL` and `MIGRATIONS_DATABASE_URL`.
- Sound effects use the locally installed, licence-accepted library. There is no Freesound API dependency.
- The legacy `apps/api/server.mjs` entry point delegates to the shared TypeScript API composition.

## 3. Important constraints preserved

- There is one canonical rendering pipeline. Do not add a parallel renderer.
- Higgsfield is not part of the provider architecture.
- Freesound is not used as a commercial sound-effects dependency.
- Provider credentials remain server-side.
- Local storage must use a persistent volume in production.
- Worker concurrency must stay low on the current resource-constrained VPS until real render measurements justify increasing it.

## 4. Verification still required

The source tree and code presence do not prove production readiness. The following evidence is still required:

1. CI build, typecheck, lint and test results on the final branch commit.
2. PostgreSQL migration execution twice against a clean PostgreSQL instance.
3. PostgreSQL integration tests for tenant isolation, profile/document persistence, generation idempotency and spend settlement.
4. Redis worker tests covering restart, stalled-job recovery, retry exhaustion and API/worker separation.
5. MCP tests using an independent Streamable HTTP client, not only internal tool handlers.
6. Full render tests using local fixture assets and FFmpeg, including actual video probing and QA.
7. Provider smoke tests with real credentials for image generation, video generation, LLM, research and publishing.
8. VPS deployment with `/readyz`, one real production run, one image-generation run, storage verification, logs and backup checks.

## 5. Next implementation order

1. Get the current CI run green and fix every failing test.
2. Add PostgreSQL integration tests and verify all migrations against a real Postgres service.
3. Finish generated media ingestion and project asset management.
4. Add video submission recovery and worker/database reconciliation.
5. Complete independent MCP interoperability and permissions tests.
6. Audit and test the editing engine's camera motion, transitions, overlays and audio behavior.
7. Deploy only after the VPS has enough free disk and memory, then run live smoke tests.

## 6. Evidence rule

Use these labels consistently:
- IMPLEMENTED: code path exists and automated tests prove the behavior.
- PARTIAL: code exists but important integration or behavior remains incomplete.
- DESIGNED: documented but not verified in a working code path.
- MISSING: no relevant implementation exists after targeted inspection.
- UNVERIFIED: evidence is insufficient or runtime testing has not been done.

Do not mark a workstream complete from architecture documents alone.