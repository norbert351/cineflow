# CINEFLOW

AI cinematic production platform. One production core, a human-facing Creative Studio, an agent-accessible API/MCP platform, and automated video production.

## Current Product Direction

The current product vision and implementation plan are documented here:

- [Platform vision](docs/product/CINEFLOW-PLATFORM-VISION.md)
- [Master roadmap](docs/roadmap/00-CINEFLOW-MASTER-ROADMAP.md)
- [Current-state and gap analysis](docs/roadmap/01-CURRENT-STATE-AND-GAP-ANALYSIS.md)
- [Affordable-first model strategy](docs/architecture/MODEL-STRATEGY.md)
- [MCP and external agent platform](docs/architecture/MCP-AND-AGENT-PLATFORM.md)

These documents extend the original architecture. The existing docs/10-development-roadmap.md remains the historical implementation baseline; the master roadmap above governs the new product direction and sequencing. Changes to product scope require explicit owner approval.

## Architecture Documents

| Doc | Content |
|---|---|
| 01 | Product whitepaper |
| 02 | Technical architecture |
| 03 | Folder structure |
| 04 | Database schema |
| 05 | Agent specifications |
| 06 | API specifications |
| 07 | JSON contracts |
| 08 | Queue architecture |
| 09 | Rendering architecture |
| 10 | Historical development roadmap |
| 11–24 | Provider, research, creative, rendering, publishing and platform specifications |

## Core Rules

- The rendering layer never makes creative decisions.
- Creative agents never perform rendering.
- Agents communicate through validated, versioned contracts.
- The workflow is universal and channel-specific behavior belongs in configuration.
- The web app, REST API and MCP use the same application services.
- Providers are selected by capability, quality, cost and policy, not hardcoded into creative stages.
- Production jobs are durable, resumable and budget-limited.
- Human approval is required for publishing by default.

## Repository Map

| Path | Holds |
|---|---|
| apps/ | API and worker entry points |
| packages/ | domain contracts, providers, orchestration, media, timeline, editing, rendering and platform services |
| configs/ | channel and workflow configuration |
| scripts/ | production stages and authoritative render orchestration |
| docs/ | architecture, product decisions, gap analysis and roadmap |

## Development

Use the current package scripts and environment setup documented in .env.example and the relevant package documentation. The roadmap's phase gates must be satisfied before advancing implementation.


## Creative Studio development

The first Creative Studio interface is served by the TypeScript web/API composition:

```bash
pnpm install
pnpm build
pnpm studio:dev
```

Open `http://localhost:8080`. Configure `BYTEPLUS_API_KEY` and your deployed `BYTEPLUS_SEEDREAM_MODEL` endpoint ID to enable Seedream 5.0 Pro image generation. Configure `FAL_KEY` for MiniMax H3 Max Turbo video generation. To enable local sound-effect search, download a licensed library such as the Sonniss GDC bundle, review its licence, extract it into `assets/sfx-library`, then run `pnpm sfx:setup -- --directory assets/sfx-library --accept-sonniss-license`. Set `CINEFLOW_SFX_LIBRARY_ORGANIZATION_ID` to the organization licensed to use that library. Sound files stay local and may only be used synchronized in your own projects. Do not redistribute the source files or use them for AI training. Keep all provider keys server-side.

Continuity profiles and image/video generation job records are stored in PostgreSQL. Production rendering and image generation run in the dedicated BullMQ worker process. Start the API and worker separately:

```bash
pnpm studio:dev
pnpm worker:production
```

The worker requires the same PostgreSQL and Redis settings as the API. Configure provider credentials on the worker host as well. Studio document drafts and timeline editing still have local/file-backed persistence, and generated provider media is not yet ingested into CINEFLOW-owned artifact storage. The existing TimelinePlan → EditPlan → RenderPlan → FFmpeg → QA path remains the only canonical renderer.
