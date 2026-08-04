# CINEFLOW: Queue Architecture

> Version 1.0 · Status: Architecture Baseline · Stack: Redis 7 + BullMQ

## 1. Design Goals

| Goal | How |
|---|---|
| Durability | Every job survives worker restarts, Redis persistence enabled |
| At-least-once execution | Jobs are idempotent by design, retries safe |
| Backpressure | Per-queue concurrency, per-provider rate limits |
| Priority | Plan tier maps to job priority |
| Observability | Bull Board, Prometheus metrics, structured logs |
| Dead-lettering | Persistent failures land in a DLQ with full payload |

## 2. Queue Inventory

One queue per stage, plus infrastructure queues. Naming: `q.<name>`.

### 2.1 Stage queues (agents)

| Queue | Consumer | Notes |
|---|---|---|
| q.research | Research Agent | |
| q.script | Script Agent | |
| q.creative-direction | Creative Director | |
| q.scene-planning | Scene Planner | |
| q.visual-planning | Visual Director | |
| q.asset-collection | Asset Selector | fan-out to asset-prep |
| q.timeline-planning | Editing Director | |
| q.audio-planning | Audio Director | |
| q.motion-graphics | Motion Graphics Agent | |
| q.editing | Editing Executor | deterministic |
| q.quality-review | Quality Reviewer | |
| q.thumbnail | Thumbnail Agent | parallel lane |
| q.seo | SEO Agent | parallel lane |
| q.publish | Publisher | fan-out per platform |

### 2.2 Stage queues (executors)

| Queue | Consumer | Notes |
|---|---|---|
| q.render | Render Engine | high-memory workers |
| q.export | Export Engine | finalize, compress, deliver |

### 2.3 Infrastructure queues

| Queue | Consumer | Notes |
|---|---|---|
| q.asset-prep | Asset Prep Worker | download, transcode, cache to R2 |
| q.media-cache | Media Cache Worker | dedup registry maintenance |
| q.dlq | DLQ consumer | dead letters, surfaced in UI |
| q.webhooks | Webhook Dispatcher | outbound deliveries |

## 3. Job Naming and Payload

Job id is deterministic so duplicate enqueues collapse:

```
prod:<productionId>:<stage>:<runIndex>
```

Example: `prod:01J8K2MN01:visual-planning:2`

Job data:

```json
{
  "productionId": "prod_01J8K2MN01",
  "stage": "visual-planning",
  "runIndex": 2,
  "revision": 1,
  "input": { "envelope": "visual-planning.v1", "payload": { } },
  "budget": { "maxTokens": 40000, "maxCostUsd": 0.2 }
}
```

## 4. Orchestration Model

The orchestrator is an event-driven state machine, not a linear script.

```
job completes ──► event published ──► orchestrator resolves DAG
                                        │
                          ┌─────────────┼──────────────┐
                          ▼             ▼              ▼
                    enqueue next   request revision  mark production
                    stages         (bounded loop)    complete / failed
```

- The workflow graph lives in `configs/workflows/<content-type>.json`
- Stage completion publishes `stage.completed`
- The orchestrator evaluates dependents that are now unblocked
- Dependencies are explicit edges, so parallel lanes (thumbnail, seo) run concurrently
- Revision requests route to the responsible stage and cascade downstream stages

Workflow example, `configs/workflows/longform.v1.json`:

```json
{
  "schemaVersion": "1.0.0",
  "name": "longform.v1",
  "contentTypes": ["longform", "documentary"],
  "stages": [
    { "stage": "research", "dependsOn": [] },
    { "stage": "script", "dependsOn": ["research"] },
    { "stage": "seo", "dependsOn": ["script"] },
    { "stage": "creative-direction", "dependsOn": ["script"] },
    { "stage": "scene-planning", "dependsOn": ["creative-direction"] },
    { "stage": "visual-planning", "dependsOn": ["scene-planning"] },
    { "stage": "thumbnail", "dependsOn": ["visual-planning"] },
    { "stage": "asset-collection", "dependsOn": ["visual-planning"] },
    { "stage": "timeline-planning", "dependsOn": ["asset-collection"] },
    { "stage": "audio-planning", "dependsOn": ["timeline-planning"] },
    { "stage": "motion-graphics", "dependsOn": ["timeline-planning"] },
    { "stage": "editing", "dependsOn": ["audio-planning", "motion-graphics"] },
    { "stage": "quality-review", "dependsOn": ["editing"] },
    { "stage": "render", "dependsOn": ["quality-review"] },
    { "stage": "export", "dependsOn": ["render"] },
    { "stage": "publish", "dependsOn": ["export", "seo", "thumbnail"] }
  ],
  "revisionTargets": {
    "script": ["script"],
    "visual-planning": ["visual-planning", "asset-collection", "timeline-planning"],
    "audio-planning": ["audio-planning"]
  },
  "maxRevisions": 3
}
```

## 5. Retry and Backoff

| Policy | Value |
|---|---|
| Default max attempts | 3 for agents, 5 for executors, 8 for webhooks |
| Backoff | exponential with jitter, base 2s |
| Timeout | per-stage, set in workflow config |
| Repair retry | one in-place retry with validation errors fed back to the model |
| Stalled jobs | BullMQ stalled-checker picks up workers that died mid-job |

## 6. Rate Limiting

| Limit | Mechanism |
|---|---|
| Per provider | BullMQ rate limiter on the provider's shared queue, e.g. Pexels 200 req/h |
| Per organization | API-level limiter, Redis fixed window |
| Per production | stage budgets cap tokens and cost, checked pre and post call |
| Render pool | separate worker group with its own concurrency, never starves LLM queues |

## 7. Priorities

Job priority is derived from the org plan: free 100, pro 50, scale 10, enterprise 0 (higher number = lower priority in BullMQ). Renders and exports for interactive productions (web review) run at priority 1.

## 8. Idempotency

| Case | Mechanism |
|---|---|
| Duplicate enqueue | deterministic job id, addJob replaces identical id |
| Provider double-billing | idempotency key per provider call, stored in prompt_log |
| Retry replay | stage input_hash recorded, same input never re-executes differently |
| Webhook redelivery | delivery id in the payload, consumers dedupe |

## 9. Failure Flow

```
job fails with retryable error ──► backoff retry
job fails with permanent error ──► q.dlq ──► UI alert ──► production needs-human
revision requested ─────────────► orchestrator enqueues target stage
budget exceeded ────────────────► fail fast, production paused, human review
```

Permanent error codes come from the shared taxonomy in the agent specifications doc.

## 10. Worker Fleet

| Worker group | Consumes | Concurrency | Notes |
|---|---|---|---|
| agent-workers | all q.<agent> queues | per-queue config | same image as api |
| render-workers | q.render, q.export | low, e.g. 2 | high memory, GPU optional |
| prep-workers | q.asset-prep, q.media-cache | 8 | network and disk heavy |
| webhook-workers | q.webhooks | 4 | outbound only |

Workers register per queue with NestJS + BullMQ integration. Worker crash mid-job: job is marked stalled and retried. All stage payloads are persisted to production_stages before and after execution, so state never lives only in Redis.

## 11. Observability

| Signal | Source |
|---|---|
| Queue depth and latency | BullMQ metrics, Prometheus |
| Retry rate per queue | job events |
| Cost per production | usage_events rollup |
| DLQ growth | alert threshold |
| Worker saturation | event loop lag, concurrency gauge |

## 12. Local Development

`docker-compose.yml` runs Redis and Postgres. Bull Board mounts at `/bull-board` in the api in dev mode. Workers run with `--watch` for hot reload.
