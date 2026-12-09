# CINEFLOW Platform Vision

Status: Proposed product baseline for owner review  
Branch: product/creative-studio-mcp-roadmap  
Repository baseline: 76385d2523894e1b950e4b2f820c5a9d64b60dc5

## 1. Product definition

CINEFLOW is an AI cinematic production platform with two equal ways to operate it:

1. Creative Studio: a human-facing application for creating and directing images, characters, scenes, video clips, edits and complete productions.
2. Agent Platform: a stable API and MCP interface that lets external agents and applications use the same CINEFLOW capabilities.

The product is not limited to a single built-in assistant, a single AI provider, or YouTube-only output. The initial complete workflow and first channel remain cinematic YouTube storytelling for Stillroom Stories.

## 2. Product promise

A user or connected agent can move from a brief to a finished, reviewable cinematic video. They can also use individual creative capabilities without running the complete production workflow.

Supported creation modes:
- Create an image from a prompt or references.
- Create and maintain a reusable character.
- Create and maintain an environment, prop or visual style.
- Plan a cinematic scene and storyboard.
- Generate a video clip from text, images or supported references.
- Direct camera intent, composition, lighting and motion where the selected model supports it.
- Assemble clips, narration, music, sound effects, captions and graphics.
- Render, inspect, revise, export and optionally publish an approved production.

## 3. Product surfaces

### Creative Studio
A visual application for project management, prompt and reference editing, character and environment management, image/video generation, storyboard review, timeline editing, rendering and exports.

### Agent Platform
A versioned REST API and MCP server exposing the same use cases. MCP is an adapter over CINEFLOW application services, not the internal architecture or the source of business logic.

### Automated Production
A durable workflow that coordinates research, scripting, creative direction, scene planning, asset selection, generation, audio, editing, rendering, QA and approval.

All three surfaces use the same projects, assets, jobs, permissions, usage ledger and production engine.

## 4. Architecture principles

- Preserve the existing monorepo and working domain packages.
- Preserve the authoritative TimelinePlan -> EditPlan -> RenderPlan -> FFmpeg -> QA path.
- Keep creative decisions separate from deterministic rendering.
- Use capability-based provider interfaces and configuration-driven routing.
- Use affordable models first. Escalate to a more capable model only when a scene requires it or the user explicitly chooses it.
- Reuse cached and approved assets before generating new ones.
- Make all generation jobs asynchronous, durable, observable and resumable.
- Keep asset provenance, model, model version, prompt, references, dimensions, duration, license, cost and project ownership.
- Keep external agents replaceable. CINEFLOW owns project state, assets, workflows and execution.
- Default to human approval for publishing and other consequential external actions.
- Enforce tenant isolation, scoped agent credentials, quotas and per-project budgets.

## 5. What CINEFLOW is not

- Not a thin wrapper around one model provider.
- Not a collection of unrelated model endpoints without project-level workflow and asset continuity.
- Not an MCP-only server.
- Not a second rendering engine alongside the authoritative renderer.
- Not an autonomous publisher that bypasses owner approval.
- Not a requirement that every user connect an external agent.

## 6. Initial model policy

Initial candidate set, subject to API verification and benchmark:
- Image generation: select one affordable production image model. Evaluate Seedream where an API endpoint, commercial terms and reference support are confirmed. Do not assume a "Seedream 5.5" endpoint exists in a provider catalogue without verification.
- Low-cost video draft: MiniMax H3 Lite.
- Low-cost image-to-video production candidate: Wan 3.0.
- Higher-quality escalation candidate: Seedance 2.5.
- Voice: retain the existing Voicebox integration as the low-cost default where quality and reliability pass.
- Rendering and still-image motion: FFmpeg through the existing authoritative renderer.

Model IDs, prices, features and availability must live in provider configuration/catalogue data, not hardcoded in agent prompts or scene logic. Record price snapshots with retrieval dates.

## 7. Product success criteria

A user can:
1. Create a project in the Creative Studio.
2. Create or import a character reference and reuse it across scenes.
3. Generate and compare image/video outputs with a clear cost estimate.
4. Build a storyboard and direct a scene.
5. Assemble selected assets into an editable production timeline.
6. Render and inspect a valid output.
7. Connect an external MCP-compatible agent and perform the same permitted actions.
8. Start an automated YouTube production and receive a reviewable result.
9. Resume a production after worker or VPS restart without losing completed stages.

## 8. Change control

This document defines the product direction. Implementation plans may refine sequencing and technical details, but must not remove either the Creative Studio or Agent Platform, or abandon automated cinematic YouTube production, without explicit owner approval.
