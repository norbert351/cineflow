# Durable Production and Creative Studio Implementation

Status: PostgreSQL-backed continuity profiles and image/video generation job stores are implemented on the completion branch. Image generation and production execution are dispatched to dedicated BullMQ workers. Core SaaS repositories and the durable Studio schema are present. Remaining gaps include durable Studio document/timeline storage, provider-output ingestion into CINEFLOW-owned assets, video submission ambiguity recovery, stale-job reconciliation, cross-process status events, and external MCP interoperability. CI and PostgreSQL integration tests must pass before this work is considered ready.

## Non-negotiable architecture

- PostgreSQL is the source of truth for jobs, reservations, characters, environments, Studio documents and asset links.
- BullMQ transports work. Redis queue state is not the authoritative business record.
- Provider adapters remain server-side. Credentials never enter browser payloads or MCP results.
- REST and MCP call the same application services. Neither contains provider logic.
- The existing TimelinePlan -> EditPlan -> RenderPlan -> FFmpeg -> QA route remains the only canonical render path.
- Every tenant-owned read and write is scoped by organization_id. Database transactions set app.organization_id before accessing tenant tables.
- Every mutating API accepts an idempotency key. Replaying a key returns the original job or command result.
- Generation requests reserve estimated spend before submission. Provider submission is never made when a BLOCK budget would be exceeded.
- Provider job IDs, status URLs and cancel URLs are stored server-side. Polling and recovery happen in workers, never by holding an HTTP request open.
- Publishing remains approval-gated unless an organization explicitly configures an unattended publishing policy.

## Current local implementation\n\n- `@cineflow/media-generation` exposes image and video job services with tenant scoping, idempotency, cost ceilings, polling and cancellation. The API now stores both job types in `saas.generation_jobs`, with spend reservations in `saas.usage_reservations`. Image work is sent to a dedicated BullMQ queue and processed by the worker process. Video submission still occurs in the API request path, while provider job references are persisted and polled through the shared service.\n- The API composition wires BytePlus ModelArk Seedream image generation when `BYTEPLUS_API_KEY` and `BYTEPLUS_SEEDREAM_MODEL` are configured server-side. The API checks the organization's AI-call quota and creates a database spend reservation before dispatch. Reservation settlement/release is committed with terminal generation-job transitions.\n- `@cineflow/continuity` exposes versioned character and environment profiles, project scoping, reference asset IDs, optimistic updates and archive behavior. The API now persists these profiles in the tenant-scoped PostgreSQL `saas.character_profiles` and `saas.environment_profiles` tables.\n- The Studio UI has BytePlus Seedream image generation, profile libraries, storyboard editing, timeline ordering, job status and a generated-image preview. Provider output URLs are still retained as job results. Durable ingestion into CINEFLOW-owned asset storage, checksum/metadata verification and signed artifact delivery for generated media remain open. Storyboard documents remain in-memory and timeline drafts use local files, so those drafts are not yet multi-instance durable.\n- Image job cancellation prevents late worker results from overwriting a cancelled job. The current provider generate method does not expose a provider-side abort signal, so a generation already accepted by the provider may still incur cost.\n\n## Database schema

Migration 0002 adds:
- generation_jobs, including normalized status, provider job reference, inputs, outputs, retry counters, error state and estimated/actual/reserved cost.
- usage_reservations, one reservation per organization/job, with settlement and release states.
- character_profiles and environment_profiles, with versioned canonical traits and references to approved assets.
- studio_documents, versioned script, creative brief, storyboard, shot list, timeline and edit-plan documents.
- studio_asset_links, connecting project assets to roles, scenes, characters and environments.

The application must apply the tenant session variable inside each database transaction. RLS policies are defense in depth, not a substitute for application authorization.

## Generation job lifecycle

1. Validate tenant membership, project ownership, requested capability, prompt and reference assets.
2. Resolve the configured provider/model capability and compute a conservative estimate.
3. In one database transaction, check the budget, create the job, create its reservation and store the idempotency result.
4. Enqueue a BullMQ job using the durable generation job ID as the deterministic queue ID.
5. Worker claims the job with a compare-and-set transition, submits once, stores provider job identifiers and returns.
6. Poll workers update state with compare-and-set transitions. Transient failures retry with bounded exponential backoff. Permanent failures stop.
7. On success, ingest output into the existing artifact/storage path, validate media metadata and settle the reservation with actual provider cost where available.
8. On cancellation, call the provider cancellation endpoint only when the provider supports it, then release or reconcile the reservation.
9. On worker restart, a recovery sweep re-enqueues queued/submitting/running jobs whose leases have expired. Never blindly resubmit a provider request if a provider job ID is already stored.

## Studio application surfaces

The Studio should be built as a real application over shared services, not as a disconnected mock:
- Project dashboard and recent productions.
- Script and research workspace with cited source records.
- Creative direction and storyboard canvas with editable scenes and shot cards.
- Character and environment library with immutable versions and approved reference assets.
- Image generation and editing panel, with provider/model, resolution, references, estimate and approval controls.
- Video generation panel for text-to-video, image-to-video and reference-to-video, with async job progress and retry/cancel.
- Timeline editor that reads and writes the canonical timeline plan. It must not create a second renderer.
- Asset browser with provenance, tags, usage links and version history.
- Review and approval center.
- Render, QA, export and publishing status.
- Usage page showing reserved, estimated and actual spend separately.

## API and MCP surface

Expose application-service operations, not provider endpoints:
- projects.list/get/create
- productions.create/get/start/pause/resume/cancel/retry
- generation.create/get/list/cancel
- characters.list/create/update/archive
- environments.list/create/update/archive
- studio.documents.get/save/version
- assets.list/get/link
- approvals.list/decide
- usage.getSummary

MCP tools use the same input schemas, tenant identity and permission checks as REST. MCP must not accept organization IDs as authority from an untrusted caller.

## Delivery gates

- PostgreSQL integration tests for the new generation stores, tenant RLS, concurrent idempotency, and atomic spend reservations.
- Transactional reservation and idempotency tests, including concurrent requests.
- BullMQ recovery, duplicate delivery and provider timeout tests.
- Provider contract tests using mocked HTTP responses, plus account-gated live smoke tests.
- RLS isolation tests across two organizations.
- Studio UI tests for job progress, failure, retry, cancellation and approval.
- End-to-end test from project brief through approved render artifact.
- CI build, typecheck, lint and test gates green before merge.
