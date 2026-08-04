# CINEFLOW

AI Content Production Operating System. One production engine, any content niche, every output platform.

## Architecture Documents

| Doc | Content |
|---|---|
| 01 | Product whitepaper |
| 02 | Technical architecture |
| 03 | Folder structure |
| 04 | Database schema |
| 05 | Agent specifications (13 agents) |
| 06 | API specifications |
| 07 | JSON contracts |
| 08 | Queue architecture |
| 09 | Rendering architecture |
| 10 | Development roadmap |

## Core Rules

- The rendering layer never makes creative decisions
- The creative agents never perform rendering
- Agents communicate only through validated JSON contracts
- The workflow is universal, the channel config is the only variable

## Repository Map

| Path | Holds |
|---|---|
| apps/ | web (Next.js), api (NestJS), workers (BullMQ fleet) |
| packages/ | shared contracts, config, ai router, agent runtime, orchestration, timeline, media, integrations, rendering |
| agents/ | 13 concrete agent implementations |
| integrations/ | concrete provider adapters |
| configs/ | channels, editing, prompts, schemas, workflows, templates |
| docs/ | this architecture set |

## Getting Started (Phase 1)

```bash
pnpm install
docker compose up -d          # redis + postgres + minio
cp .env.example .env
pnpm --filter api dev
pnpm --filter web dev
```

See `docs/10-development-roadmap.md` for the build order.
