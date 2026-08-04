# CINEFLOW: Product Whitepaper

> Version 1.0 · Status: Architecture Baseline · Owner: Architecture Board

## 1. Executive Summary

CINEFLOW is a production-grade AI Content Production Operating System. It turns a topic, a channel personality, and a niche configuration into a finished, publishable video across any content niche. Documentary, education, finance, gaming, technology, cooking, lifestyle, history, travel, business, relationships, sports, podcasts, Shorts, and long-form are all outputs of the same engine. The pipeline contains zero niche-specific assumptions. Every production adapts through configuration, never through hardcoded logic.

CINEFLOW is not a prototype, a demo, or an MVP with shortcuts. It is a modular, scalable platform in which every stage of professional video production is owned by a single-purpose agent, all agents communicate through validated JSON contracts, AI makes decisions, and deterministic code executes them.

## 2. Problem

Professional video production is expensive, slow, and skill-bound. AI tools exist for each isolated step: scripting, text-to-speech, stock search, image generation, and editing. They are point solutions that do not interoperate. Assembling them into a coherent, repeatable pipeline requires glue code that is niche-specific, brittle, and unmaintainable.

The market lacks a system. An operating layer that owns the workflow, the state, the quality bar, and the provider abstraction, and treats a video production as a governed data pipeline rather than a sequence of one-off scripts.

## 3. Solution

CINEFLOW is that operating layer. It models video production as a directed graph of specialized agents, each with exactly one responsibility, connected by strict JSON schemas and executed by a durable, retryable job queue.

The workflow is universal. The channel configuration is the only variable.

```
User
  ↓
Project
  ↓
Channel Configuration
  ↓
Research → Script → Creative Direction → Scene Planning → Visual Planning
  ↓
Asset Collection → Timeline Planning → Audio Planning → Motion Graphics
  ↓
Video Editing → Quality Review → (Revision Loop) → Render → Export → Upload
```

The renderer is deliberately almost the last thing in the pipeline. Everything is planned before rendering. The editor never figures it out, and the renderer never makes a creative decision.

## 4. Design Principles

| # | Principle | Meaning in practice |
|---|---|---|
| 1 | Modular Architecture | Every component sits behind an interface and is replaceable without touching the rest of the pipeline |
| 2 | Single Responsibility | One agent, one job, one input schema, one output schema |
| 3 | JSON First | Agents exchange validated structured data, never free-form text |
| 4 | AI Decides, Code Executes | LLMs produce decisions, deterministic code enforces and executes them |
| 5 | Human-Level Quality | Optimize for professional production quality, not for a video existing |
| 6 | Cost Efficiency | Prefer free and low-cost providers, cache aggressively, budget every stage |
| 7 | Provider Agnostic | Multiple LLM and media providers behind adapters, swappable by configuration |

## 5. Intended Users

| Segment | What they get |
|---|---|
| Creators | Multi-niche channels produced from a dashboard, no per-niche code |
| Agencies | White-label content at scale with per-client channel configuration |
| Media teams | Configuration-driven production with review gates before render |
| Developers | An extensible platform: new agents, providers, templates, and output platforms |

## 6. Core Capabilities

1. Universal pipeline: topic to published video across any niche.
2. Role-based agent system: 13 single-purpose agents with validated JSON I/O.
3. Configuration-driven channel model: voice, pacing, visual language, watermark, brand, and platform all live in one ChannelConfig.
4. Deterministic rendering: Remotion compositions plus FFmpeg media assembly, driven entirely by a render manifest.
5. Durable orchestration: BullMQ queues with retries, dead-lettering, priorities, and resumable productions.
6. Provider abstraction: LLM (Gemini, GPT, Claude), stock (Pexels, Pixabay, Unsplash), image generation (Fal AI), TTS (Google, OpenAI, ElevenLabs), music (Pixabay, ZapSplat).
7. Quality gate: automated review scoring, bounded revision loop, and confidence gating before any render is exported.
8. Multi-platform publishing: one production engine, many destinations (YouTube, TikTok, Instagram, X, Facebook, podcast feeds).

## 7. Non-Goals (v1)

- No user-facing non-linear video editor. Remotion is the renderer, not an NLE.
- No real-time or live streaming.
- No in-product billing. Usage metering is recorded from day one, billing is a later platform layer.
- No third-party marketplace or public agent API in v1. The schema supports them from day one, they open in Phase 10.

## 8. Quality Bar

The quality bar is professional production quality, defined by measurable gates:

| Gate | Definition | Target |
|---|---|---|
| First-pass pass rate | Productions that pass quality review without revision | ≥ 85% |
| Narration accuracy | Fact claims verified against sources | 100% of claims carry source refs |
| Visual match | Quality reviewer scores visual-narration alignment | ≥ 8/10 |
| Audio match | Voice, music, and SFX align with scene emotion and pacing | ≥ 8/10 |
| Continuity | No repeated asset overuse, no scene-order violations | Zero violations |
| Retention risk | Reviewer-predicted abandonment points flagged and fixed | ≤ 1 flag per 10 min |

## 9. Cost Model

- Tiered LLM routing: cheap models for mechanical extraction, premium models for creative decisions.
- Token budgets per stage, enforced by the orchestrator.
- Free-tier-first media policy: Pexels, Pixabay, Unsplash, Google TTS before paid providers.
- Media deduplication cache so assets download once across productions.
- Per-production cost ledger in usage_events for later billing and optimization.

## 10. Business Model (Phase 10)

| Stream | Shape |
|---|---|
| Subscriptions | Per-seat plans by monthly production allowance |
| Usage credits | Rendering minutes, AI image generation, premium TTS |
| Marketplace | Revenue share on third-party templates, agents, and providers |
| Public API | Metered API access for agencies and developers |

## 11. Risks and Mitigations

| Risk | Mitigation |
|---|---|
| LLM output drift | Strict Zod validation, retry with repair prompts, dead-lettering with full audit trail |
| Provider outages | Capability-based routing with automatic failover between providers |
| Cost blowout | Stage budgets, provider tiering, cache-first media, alerting on overage |
| Quality collapse at scale | Quality Reviewer gate before render, revision loop, per-agent evaluation metrics |
| Niche lock-in | Zero niche code, everything in ChannelConfig and workflow definitions |

## 12. Success Metrics

| Metric | Target |
|---|---|
| Time from topic to render | Under 25 minutes for a 10-minute video on commodity hardware |
| First-pass quality pass rate | ≥ 85% without manual edits |
| Provider swap cost | One adapter change, zero pipeline changes |
| Portability | New niche ships as a config file, no code |
| Cost per 10-minute video | Sub-dollar at scale with free-tier-first routing |

## 13. Roadmap Summary

Phase 0 (this document set) defines the complete architecture. Phases 1 through 10 build foundation, research, writing, creative intelligence, asset intelligence, editing intelligence, rendering, quality control, publishing, and SaaS. See `10-development-roadmap.md`.
