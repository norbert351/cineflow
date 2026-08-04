# CINEFLOW: Database Schema

> Version 1.0 · Status: Architecture Baseline · Target: PostgreSQL 16 + Drizzle ORM

## 1. Conventions

| Convention | Value |
|---|---|
| Primary keys | `uuid` with `gen_random_uuid()` default for all domain entities |
| Timestamps | `timestamptz`, columns `created_at` and `updated_at` |
| Soft delete | `deleted_at timestamptz null` where applicable |
| JSON | `jsonb` for all validated contract payloads |
| Enums | `text` with CHECK constraints, avoids PG enum migration pain |
| Migrations | Drizzle Kit, forward-only, stored in `packages/db/migrations` |
| Naming | snake_case tables and columns, plural table names |

## 2. Entity Relationship Summary

```
users 1─* organizations *─* projects 1─* channels
                                    │
                                    └─* productions 1─* production_stages
                                                      ├─* prompt_log
                                                      ├─* scenes
                                                      ├─* timeline_items
                                                      ├─* assets
                                                      ├─* renders
                                                      ├─* publications
                                                      └─* revisions
organizations 1─* api_keys
organizations 1─* usage_events
organizations 1─* webhook_endpoints 1─* webhook_deliveries
assets ──(content_hash)──► media_cache (global dedup)
```

## 3. Identity and Access

### 3.1 users

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| email | text unique nn | |
| password_hash | text nn | argon2 |
| name | text | |
| avatar_url | text | |
| status | text nn default 'active' | active, disabled |
| created_at, updated_at | timestamptz | |

### 3.2 organizations

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| name | text nn | |
| slug | text unique nn | |
| plan | text nn default 'free' | free, pro, scale, enterprise |
| settings | jsonb nn default '{}' | org-level defaults |
| created_at, updated_at | timestamptz | |

### 3.3 organization_members

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| organization_id | uuid fk nn | |
| user_id | uuid fk nn | |
| role | text nn default 'member' | owner, admin, member, viewer |
| created_at | timestamptz | |
| unique(organization_id, user_id) | | |

### 3.4 api_keys

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| organization_id | uuid fk nn | |
| name | text nn | |
| prefix | text nn | first 8 chars for display |
| key_hash | text unique nn | sha256 of the full key |
| scopes | jsonb nn default '[]' | e.g. ["productions:read", "productions:write"] |
| last_used_at | timestamptz | |
| expires_at | timestamptz | |
| revoked_at | timestamptz | |
| created_at | timestamptz | |

## 4. Content Model

### 4.1 projects

A production request: make videos about a subject for a channel.

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| organization_id | uuid fk nn | |
| name | text nn | |
| slug | text nn | |
| status | text nn default 'active' | active, archived |
| settings | jsonb nn default '{}' | default brief, budget hints |
| created_at, updated_at | timestamptz | |
| unique(organization_id, slug) | | |

### 4.2 channels

The channel configuration is the only variable between niches.

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| project_id | uuid fk nn | |
| name | text nn | |
| platform | text nn default 'youtube' | youtube, tiktok, instagram, podcast |
| niche | text nn | documentary, finance, gaming, cooking, travel, ... |
| config | jsonb nn | full ChannelConfig, see contracts doc |
| credentials_ref | text | encrypted ref to platform OAuth credentials |
| is_active | boolean nn default true | |
| created_at, updated_at | timestamptz | |

### 4.3 productions

One concrete execution of a project through the pipeline.

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| project_id | uuid fk nn | |
| channel_id | uuid fk nn | |
| title | text nn | |
| content_type | text nn | longform, short, documentary, podcast_clip |
| workflow_ref | text nn | workflow definition name, e.g. longform.v1 |
| status | text nn default 'draft' | draft, queued, running, review, paused, completed, failed, cancelled, needs-human |
| current_stage | text | active pipeline stage |
| revision_round | int nn default 0 | |
| config_snapshot | jsonb nn | ChannelConfig captured at start, immutable per production |
| output_definition | jsonb nn | platform, aspect, resolution, duration target |
| budget | jsonb | per-stage token and cost budget |
| error | jsonb | last failure detail, code plus message |
| started_at, completed_at | timestamptz | |
| created_at, updated_at | timestamptz | |
| index(project_id, status) | | |

## 5. Pipeline State

### 5.1 production_stages

Immutable audit record of one stage execution.

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| production_id | uuid fk nn | |
| stage | text nn | canonical stage name, see queue doc |
| run_index | int nn default 0 | 0-based re-runs of the same stage |
| status | text nn | queued, running, succeeded, failed, skipped, revision |
| input | jsonb | validated stage input payload |
| output | jsonb | validated stage output payload |
| input_version | text | schema version of input |
| output_version | text | schema version of output |
| provider_id | text | provider adapter used |
| model | text | model name |
| latency_ms | int | |
| token_in, token_out | int | |
| cost_usd | numeric(12,6) | |
| error | jsonb | code plus message on failure |
| started_at, completed_at | timestamptz | |
| created_at | timestamptz | |
| index(production_id, stage, run_index) | | |

### 5.2 prompt_log

Every provider prompt and response for cost, audit, and reproducibility.

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| stage_id | uuid fk nn | production_stages.id |
| provider_id | text nn | |
| model | text nn | |
| role | text nn | system, user, assistant, tool |
| input | jsonb | prompt or messages |
| output | jsonb | parsed model output |
| raw_output | text | full raw text for debugging |
| token_in, token_out | int | |
| cost_usd | numeric(12,6) | |
| latency_ms | int | |
| created_at | timestamptz | |
| index(stage_id) | | |

### 5.3 revisions

A review-cycle decision that sends control back to an earlier stage.

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| production_id | uuid fk nn | |
| from_stage | text nn | stage that requested the revision |
| to_stage | text nn | stage to re-run |
| code | text nn | machine-readable revision code |
| reason | text nn | diagnosis, audit only |
| review_score | jsonb | dimension scores at revision time |
| created_at | timestamptz | |
| index(production_id) | | |

## 6. Media Model

### 6.1 assets

Every media artifact a production selects or generates.

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| production_id | uuid fk nn | |
| kind | text nn | stock_video, stock_image, ai_image, music, sfx, voiceover, graphic, thumbnail |
| provider | text nn | pexels, pixabay, unsplash, fal, google-tts, ... |
| provider_id | text | provider-side id |
| source_url | text | original remote URL |
| thumbnail_url | text | |
| width, height | int | pixels |
| duration_ms | int | for video and audio |
| license | text nn | free, standard, enhanced |
| cost_usd | numeric(12,6) default 0 | |
| content_hash | text | sha256 for dedup |
| object_key | text | R2 key once cached |
| status | text nn default 'pending' | pending, cached, downloading, failed |
| metadata | jsonb | provider-specific extras |
| created_at | timestamptz | |
| index(production_id, kind) | | |

### 6.2 media_cache

Global dedup across productions. Assets download once, referenced many times.

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| content_hash | text unique nn | sha256 of content |
| kind | text nn | |
| provider | text nn | |
| object_key | text nn | R2 key |
| mime_type | text | |
| size_bytes | bigint | |
| created_at | timestamptz | |

## 7. Creative Model

### 7.1 scenes

Scene beats produced by the Scene Planner, refined downstream.

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| production_id | uuid fk nn | |
| scene_index | int nn | order in the production |
| narration_ref | text | reference into the script |
| title | text | scene label |
| emotion | text | emotion target |
| visual_goal | text | what the viewer should understand |
| duration_ms | int | planned duration |
| transition_in, transition_out | text | transition names |
| status | text nn default 'planned' | planned, approved, superseded |
| created_at, updated_at | timestamptz | |
| index(production_id, scene_index) | | |

### 7.2 timeline_items

The resolved timeline consumed by the editing executor.

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| production_id | uuid fk nn | |
| scene_id | uuid fk | |
| kind | text nn | video, image, audio, music, sfx, voiceover, caption, graphic, transition |
| layer | int nn default 0 | stacking order |
| start_ms | int nn | |
| duration_ms | int nn | |
| asset_id | uuid fk | assets.id |
| config | jsonb | motion, opacity, text, style, keyframes |
| created_at, updated_at | timestamptz | |
| index(production_id, start_ms) | | |

## 8. Output Model

### 8.1 renders

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| production_id | uuid fk nn | |
| status | text nn default 'queued' | queued, preparing, rendering, encoding, exporting, completed, failed |
| preset_ref | text | render preset, see rendering doc |
| width, height | int | |
| fps | numeric(5,2) | |
| progress | numeric(5,2) default 0 | 0-100 |
| object_key | text | final file in R2 |
| size_bytes | bigint | |
| duration_ms | int | |
| cost_usd | numeric(12,6) | |
| error | jsonb | |
| started_at, completed_at | timestamptz | |
| created_at | timestamptz | |
| index(production_id, status) | | |

### 8.2 publications

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| production_id | uuid fk nn | |
| render_id | uuid fk nn | |
| platform | text nn | youtube, tiktok, instagram, x, facebook |
| status | text nn default 'queued' | queued, uploading, published, failed, scheduled |
| external_id | text | platform video id |
| external_url | text | |
| payload | jsonb | platform payload from the Publisher agent |
| scheduled_for | timestamptz | |
| published_at | timestamptz | |
| error | jsonb | |
| created_at, updated_at | timestamptz | |
| index(production_id, platform) | | |

## 9. Billing and Events

### 9.1 usage_events

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| organization_id | uuid fk nn | |
| production_id | uuid fk | |
| category | text nn | llm_tokens, stock_asset, ai_image, tts_seconds, render_minutes, storage_bytes |
| quantity | numeric | |
| unit | text nn | token, item, second, minute, byte |
| cost_usd | numeric(12,6) | |
| created_at | timestamptz | |
| index(organization_id, created_at) | | |

### 9.2 webhook_endpoints

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| organization_id | uuid fk nn | |
| url | text nn | |
| secret | text nn | HMAC signing secret |
| events | jsonb nn | subscribed event names |
| is_active | boolean nn default true | |
| created_at, updated_at | timestamptz | |

### 9.3 webhook_deliveries

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| endpoint_id | uuid fk nn | |
| event | text nn | |
| payload | jsonb nn | |
| status | text nn | pending, delivered, failed |
| attempts | int nn default 0 | |
| next_retry_at | timestamptz | |
| last_error | text | |
| created_at | timestamptz | |
| index(endpoint_id, status) | | |

## 10. Indexes and Partitioning

| Index | Purpose |
|---|---|
| production_stages(production_id, stage, run_index) | pipeline progress queries |
| prompt_log(stage_id) | audit lookups |
| assets(production_id, kind) | asset registry reads |
| timeline_items(production_id, start_ms) | render manifest assembly |
| usage_events(organization_id, created_at) | billing rollups |
| media_cache(content_hash) | dedup lookups |

For very large installs, `production_stages` and `prompt_log` are the candidates for time-based partitioning by `created_at`. Out of scope for v1.

## 11. Migration Strategy

- Drizzle Kit generates SQL migrations, forward-only, applied at deploy time via `db:migrate`.
- Every JSON payload carries `schemaVersion`. Historical runs stay interpretable after contract changes.
- Contracts are validated by Zod on every read and write, so schema drift fails loudly, never silently.
