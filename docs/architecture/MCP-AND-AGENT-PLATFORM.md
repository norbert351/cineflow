# CINEFLOW MCP and Agent Platform

Status: CINEFLOW exposes a provider-neutral Streamable HTTP MCP endpoint. Any compatible MCP client can discover and call the same authenticated tools. Multi-client interoperability and full end-to-end acceptance remain deployment verification requirements.

## 1. Architecture

External agents and the Creative Studio use one application layer:

External agent / Studio
-> REST API or MCP transport
-> authenticated CINEFLOW application services
-> research, creative, continuity, generation and production services
-> provider adapters and the canonical renderer
-> asset storage and production artifacts

MCP is a transport adapter. It must not implement provider logic, access database tables, shell out to FFmpeg or bypass the canonical render pipeline. Video jobs resolve providers through the shared `ProviderRegistry` `video-generation` capability and the `VideoGenProvider` contract, then call the provider-neutral `VideoGenerationService`.

## 2. Connection

- Endpoint: `POST https://<cineflow-host>/mcp`
- Transport: stateless Streamable HTTP JSON-RPC.
- Authentication: `Authorization: Bearer <token>`.
- A deployment master token may be configured with `CINEFLOW_MCP_TOKEN`.
- Master-token-only tools create, list and revoke scoped agent keys. The raw key is returned once at creation. Key hashes are never returned.
- Scoped agent API keys are also accepted. They are hashed and authenticated by the existing AgentApi key store.
- Static master-token deployments are bound to `CINEFLOW_MCP_ORGANIZATION_ID` and `CINEFLOW_MCP_USER_ID`.
- Scoped agent keys use the organization and key identity stored with the key.

The master token is a privileged integration credential. For multiple agents, issue separate scoped keys and give each agent only the permissions it needs.

## 3. Exposed tool groups

### Agent key administration
- `cineflow_create_agent_key` (master token only)
- `cineflow_list_agent_keys` (master token only, hashes omitted)
- `cineflow_revoke_agent_key` (master token only)

Use these tools to issue a separate least-privilege key for each connected agent. Store the returned raw key securely because it cannot be retrieved again.

### Research and creative planning
- `cineflow_research_topic`
- `cineflow_create_story_brief`
- `cineflow_generate_script`
- `cineflow_create_creative_blueprint`
- `cineflow_create_scene_plan`
- `cineflow_generate_storyboard`
- `cineflow_get_document`
- `cineflow_update_document`

Research uses the configured Firecrawl or SearXNG service. Creative documents use the configured DeepSeek service. Research source URLs are retained in the returned source records and passed into creative generation when supplied.

### Audio and sound design
- `cineflow_search_sound_effects`
- `cineflow_import_sound_effect`

Sound effects are sourced only from the locally installed, licence-accepted library. CINEFLOW does not call Freesound or depend on a commercial sound-search API. Search returns local file metadata. Import copies the selected file into the private render asset directory and returns a timeline SFX cue. The `audio:search` and `audio:import` scopes remain separate from production and generation permissions. The canonical renderer resolves cues to real audio files and fails clearly when an imported effect is missing.

### Models and generation
- `cineflow_list_available_models`
- `cineflow_estimate_generation_cost`
- `cineflow_generate_image`
- `cineflow_list_image_jobs`
- `cineflow_get_image_job`
- `cineflow_cancel_image_job`
- `cineflow_submit_video_generation`
- `cineflow_list_video_jobs`
- `cineflow_get_video_job`
- `cineflow_cancel_video_job`

Image generation uses BytePlus Seedream 5.0 Pro. Video generation uses MiniMax H3 Max Turbo through fal.ai. Image and video generation jobs use PostgreSQL-backed persistence and the shared provider-neutral generation services. Production dispatch uses the configured queue transport. Provider keys remain server-side.

### Continuity and Studio
- `cineflow_create_character`
- `cineflow_list_characters`
- `cineflow_update_character`
- `cineflow_archive_character`
- `cineflow_create_environment`
- `cineflow_list_environments`
- `cineflow_update_environment`
- `cineflow_archive_environment`
- `cineflow_get_storyboard`
- `cineflow_update_storyboard`
- `cineflow_get_timeline`
- `cineflow_update_timeline`

### Production lifecycle
- `cineflow_create_production`
- `cineflow_list_productions`
- `cineflow_get_production`
- `cineflow_get_quality_status`
- `cineflow_list_production_artifacts`
- `cineflow_get_artifact_download`
- `cineflow_start_production`
- `cineflow_pause_production`
- `cineflow_resume_production`
- `cineflow_cancel_production`
- `cineflow_retry_production`

The production tools call the same ProductionService used by REST and the Agent API.

## 4. Permission scopes

Scoped MCP keys support:
- `research:read`
- `studio:read`
- `studio:write`
- `generation:image`
- `generation:video`
- `generation:read`
- `generation:cancel`
- `audio:search`
- `audio:import`
- `production:create`
- `production:read`
- `production:control`
- `artifact:read`
- `quality:read`
- `channel:read`

Publishing remains unavailable through this MCP surface. No agent may publish merely because it can create or render a production.

## 5. Operational limits and VPS handoff

PostgreSQL persistence, tenant row-level security, queue-backed generation dispatch, retry handling, spend reservations and settlement records, migration checks, and API readiness checks are implemented in the current application. Production deployment still requires environment-specific configuration and live verification.
- The canonical timeline-to-RenderPlan adapter still needs end-to-end verification against a production-like saved timeline and renderer.
- Generated provider URLs must be ingested into CINEFLOW asset storage before they are treated as durable assets. Provider URLs can expire.
- Runtime MCP compatibility must be tested with at least two independently implemented MCP clients against a deployed instance. No client-specific integration is required.
- Production worker recovery, queue health and durable asset retrieval must be exercised under restart and failure conditions before calling deployment acceptance complete.

These are remaining verification gates. They should not be described as completed until exercised in a production-like deployment.

## 6. Security and protocol requirements

- Validate JSON-RPC method and tool arguments.
- Reject oversized request bodies.
- Authenticate before executing tools.
- Enforce tenant ownership and an explicit least-privilege scope on every scoped-agent tool call. Unknown or unmapped tools are denied by default. Agent-key administration is master-token-only.
- Use the shared `PermissionModel` for organization-role authorization. It denies access when no membership role is present. No allow-all permission callback is used.
- Keep provider credentials server-side.
- Return stable tool results and error messages.
- Never expose raw database queries, filesystem paths or shell commands. Runtime storage paths are configured through environment settings, not fixed VPS home-directory paths.
- Keep publishing disabled unless a separately reviewed publishing policy and scope are introduced.

## 7. Acceptance tests

Any compatible external MCP client with an appropriately scoped key must be able to:
1. Initialize and list tools.
2. Authenticate using a deployment token or a scoped agent key.
3. Research a topic and pass the returned source records into a brief.
4. Generate a script, creative blueprint, scene plan and storyboard.
5. Create and manage characters and environments.
6. Generate an image and poll/cancel its job.
7. Submit a text-to-video or image-to-video request and poll/cancel it.
8. Create and control a production.
9. Be denied operations outside its granted scopes.
10. Be unable to approve or reject its own production. Final production approval is reserved for a human review action.
11. Retrieve production QA status and signed artifact download URLs.
12. Be denied access to another organization's records.
13. Search for sound effects and receive only CC0 results with source and licence metadata.
14. Import a CC0 effect, place its returned cue in timeline synchronization, and render the real audio asset.

A timeline draft is not a render plan. Rendering must continue through:

`TimelinePlan -> EditPlan -> RenderPlan -> FFmpeg -> QA`

No MCP tool may introduce a second renderer.

## 8. Local sound library setup

CINEFLOW no longer depends on Freesound or a sound-effects search API. Install a library that you have personally downloaded and are licensed to use.

For the free Sonniss GDC bundle:

1. Download the bundle from https://gdc.sonniss.com/ and read https://sonniss.com/gdc-bundle-license/.
2. Extract the audio files into `assets/sfx-library`.
3. Run `pnpm sfx:setup -- --directory assets/sfx-library --accept-sonniss-license` after accepting the licence.
4. Set `CINEFLOW_SFX_LIBRARY_ORGANIZATION_ID` to the organization that holds the licence.
5. Restart the API and worker so both can access the same local folders.
6. Give the MCP agent `audio:search` and `audio:import` scopes.

The setup command writes a local licence manifest. The indexer scans WAV, MP3, OGG, FLAC, M4A, AIFF and AAC files. Optional adjacent `.json` metadata files can provide `title`, `category`, `tags` and `durationMs`. Search uses filenames, folder names and metadata. Import copies the selected sound into the render asset folder and returns a timeline cue. FFprobe reads duration when metadata does not provide it.

Important licence boundaries: the Sonniss GDC bundle licence allows royalty-free commercial use synchronized in the licensee's own projects, but prohibits standalone redistribution and AI training. Do not commit the bundle to Git, expose source files through a public download route, or share one licensee's library with another customer. The current implementation restricts the local library to one configured organization. This is suitable for a self-hosted installation or private single-organization environment. A multi-tenant hosted deployment needs separate licensed libraries and storage paths per organization before this feature can be enabled for multiple customers.
