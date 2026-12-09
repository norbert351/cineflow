# CINEFLOW MCP and Agent Platform

Status: Architecture plan  
Related: docs/product/CINEFLOW-PLATFORM-VISION.md and docs/roadmap/00-CINEFLOW-MASTER-ROADMAP.md

## 1. Purpose

Expose CINEFLOW capabilities to external agents and applications through versioned REST APIs and MCP. The web application, built-in assistant and external agents must use the same application services.

MCP is a transport and tool-discovery adapter. It is not the business-logic layer, provider layer, job queue or renderer.

## 2. Architecture

External agents / web application / SDK
-> REST API or MCP adapter
-> authenticated application use cases
-> project, asset, generation, workflow and rendering services
-> durable jobs and workers
-> provider adapters and authoritative renderer
-> artifact storage and event system

MCP and REST must not call external model providers directly. They must not shell out to FFmpeg or access database tables directly.

## 3. MCP tool groups

### Projects and workflow
- create_project
- list_projects
- get_project
- create_production
- get_production
- pause_production
- resume_production
- cancel_production
- retry_stage

### Creative planning
- create_story_brief
- research_topic
- generate_script
- create_creative_blueprint
- create_scene_plan
- generate_storyboard

### Characters and assets
- create_character
- update_character_version
- add_character_reference
- list_characters
- create_environment
- add_environment_reference
- search_assets
- get_asset
- approve_asset

### Image and video generation
- estimate_generation_cost
- list_available_models
- generate_image
- edit_image
- submit_video_generation
- get_generation_job
- cancel_generation_job
- retrieve_generation_output

### Editing and rendering
- create_timeline
- update_timeline
- validate_timeline
- create_render
- get_render_status
- retrieve_render_artifact
- run_video_qa
- request_scene_revision

### Approval and publishing
- list_pending_approvals
- decide_approval
- prepare_youtube_publication
- publish_approved_video

Publishing tools must be separately scoped and disabled by default. An agent must not publish merely because it can create a production.

## 4. Long-running jobs

Video/image generation and rendering are asynchronous:
1. Validate and authorize request.
2. Enforce project budget and idempotency key.
3. Create durable job and return jobId, status and polling resource.
4. Worker submits provider request and persists provider job ID.
5. Poll or receive provider webhook, persist every state transition.
6. Download and validate output.
7. Store artifact and usage event.
8. Notify subscribers and expose result retrieval.

Never hold an MCP request open for the full generation/render duration.

## 5. Authentication and security

- Scoped agent keys or OAuth client credentials.
- Hash keys at rest; return raw key only once.
- Organization/project/asset ownership checks on every call.
- Scopes for project read/write, image generation, video generation, render, approval and publish.
- Per-key and per-tenant rate limits.
- Per-project and per-agent spend caps.
- Audit actor identity, requested operation, model, cost and outcome.
- Signed artifact URLs with short expiry.
- No direct database, shell, raw provider credential or arbitrary filesystem tools.
- Approval and publishing scopes require explicit owner enablement.

## 6. MCP resources and prompts

Resources may expose read-only project summaries, character sheets, asset metadata, production status, approved plans and QA reports. Prompts may provide guided workflows such as create a character, build a storyboard or produce a YouTube documentary.

Do not expose secrets or unrestricted file-system paths as resources.

## 7. Compatibility and versioning

- Version tool names/contracts or namespace them by major version.
- Keep schemas strict and validate all input.
- Return stable error codes and retryability.
- Preserve REST as the canonical application API.
- Test MCP and REST adapters against the same application-service contract suite.

## 8. Initial acceptance criteria

An external MCP client can:
1. Authenticate with a scoped key.
2. Create or select a project.
3. Request an image generation and receive a job ID.
4. Poll and retrieve the generated asset.
5. Create a storyboard using stored character references.
6. Submit an image-to-video job and retrieve its output.
7. Request a render using the canonical RenderPlan path.
8. Read QA status and artifact metadata.
9. Be denied access to another tenant's project and to publishing when the required scope is absent.
