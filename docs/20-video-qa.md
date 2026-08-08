# CINEFLOW Video Quality Assurance and Film Critic

Phase 12 evaluates the ACTUAL rendered video before publication. The planning
systems decide what should happen, the renderer executes those decisions, and
this platform verifies what actually happened in the delivered artifact.
A valid MP4 is never assumed to be a good video.

```
Rendered video
      ↓  deterministic analysis pass (ffprobe + ffmpeg filters, free)
      ↓  probe, black, frozen, scene changes, frame hashes, silence, levels
Technical QA → Visual QA → Audio QA → Narration QA → Caption QA
      ↓  Creative QA → Retention QA
Film Critic (structured criticism, never a rewrite)
      ↓  Quality Aggregator (scores, gate, revision, approval)
VideoQualityReport (decision PASS / REVISION_REQUIRED / REJECTED)
```

## Core principle

The Film Critic never trusts metadata. The EditPlan may say "scene 12 uses
asset X", the QA system measures what actually appears in the rendered pixels:
black sections, frozen frames, repeated footage, silence, clipping, scene
boundaries, caption presence, opening and ending behavior. Every issue carries
a timestamp, evidence, expected and actual behavior, confidence and a
recommended action.

## Credential rule

Phase 12 needs no credentials. All analysis is local and deterministic:
ffprobe for the container and streams, ffmpeg filters for black detection,
freeze detection, scene changes, silence and audio levels, and frame hashing
for repetition. Vision LLMs, speech-to-text and audio-analysis are provider
interfaces in `packages/video-qa/src/providers.ts` for the future. No provider
is configured by default and none is ever silently substituted: `noopQaProviders`
reports what cannot be answered instead of inventing AI analysis.

## Packages

| Package | Responsibility |
|---|---|
| `packages/video-analysis` | deterministic measurement: probe, black, frozen, scene changes, frame hashes, silence, levels, region luminance, color signatures, decode errors, technical checks |
| `packages/audio-qa` | voiceover presence, clipping, silence, levels, duration and sync against the plan |
| `packages/visual-qa` | repeated footage, frozen frames, black sections, missing visuals, aspect problems, visual density, scene coverage |
| `packages/narration-qa` | narration over black or frozen visuals, narration without visual change, overlapping narration, boundary drift |
| `packages/caption-qa` | caption coverage, timing sync, line overflow, render presence via bottom-band luminance |
| `packages/creative-qa` | opening strength, narrative progression, ending, visual variety, over-editing |
| `packages/retention-qa` | long static sequences, slow openings, dead sections, repeated visuals, scene density |
| `packages/film-critic` | structured criticism from measured facts across six perspectives, never a rewrite |
| `packages/quality-aggregation` | scores, gate decision, targeted revision plan, approval state, bounded loop, orchestration mapping |
| `packages/video-qa` | orchestrator: one analysis pass, all QA packages, critic, report (render-output QA) |

## The issue model

Every issue contains: issue id, category (technical, visual, audio, narration,
caption, creative, pacing, retention), severity (low, medium, high, critical),
start and end time, description, evidence (method + detail), expected behavior,
actual behavior, source, confidence and recommended action.

## Scores and the gate

Nine scores: technical, visual, narration alignment, audio, caption, creative,
pacing, retention potential and overall. Category scores start at 10 and lose
severity-weighted points per issue. A critical issue caps its category at 4,
so a category failure stays visible even when the aggregate is high.

The gate is derived from issues, never from the score alone:

| Condition | Decision |
|---|---|
| any CRITICAL issue | REJECTED |
| HIGH issues above the configured threshold | REVISION_REQUIRED |
| overall below the configured minimum | REVISION_REQUIRED |
| otherwise | PASS |

Thresholds are configurable in `qaConfigSchema` (maxHighIssues, minOverallScore,
maxRevisions, requireHumanApproval, analysis parameters).

## Revision engine

When revision is required the report names the affected regions (with scene
ids when known) and the upstream plan that must change. The mapping is
category-based and never touches factual source material:

| Category | Revision target |
|---|---|
| technical | renderer (re-render) |
| visual | visual-plan |
| narration | timeline-plan |
| caption | timeline-plan |
| audio, creative, pacing, retention | edit-plan |

The loop is bounded by maxRevisions and `shouldContinueRevision` makes
infinite loops impossible. Each pass records revision number, reason, target
stages, affected regions, previous and new overall score.

## Approval and orchestration

The report carries an approval state: AUTO_APPROVED, AWAITING_APPROVAL,
REVISION_REQUIRED or REJECTED. When `requireHumanApproval` is set, a passing
video is held for the operator. `toOrchestrationStatus` maps the approval onto
the existing orchestration stage statuses (Completed, AwaitingApproval,
Revising, Failed) so the render stage handler can wire the report into the
engine without any orchestration changes.

## Cost control

Deterministic local analysis runs first and free: ffprobe, ffmpeg filters and
frame hashing answer the technical, visual, audio and timing questions exactly.
AI providers, when added later, only run where deterministic analysis cannot
answer the question (semantic content matching, transcription).

## Testing

Fixtures are generated with ffmpeg lavfi at test time: good renders, black
sections, frozen frames, missing audio, clipping, repeated footage, silent
audio, corrupt files. Unit tests cover every QA package with synthetic
analysis contexts. The integration spec renders a real video through the
Phase 11 renderer and runs the full QA pipeline on the actual artifact,
asserting a PASS report, then rejects corrupt and audio-less artifacts.
