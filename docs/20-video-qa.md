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

## Editorial vs technical scene changes

FFmpeg's scdet events are NOT editorial scenes. The planned timeline is the
source of truth: `detectEditorialSceneChanges` classifies each raw event as a
confirmed editorial boundary (within tolerance of a planned boundary) or a
technical frame change (fades, crossfades, motion, compression noise,
brightness shifts). The report carries `sceneChangeStats`
(plannedScenes, editorialBoundaries, technicalFrameChanges, missingBoundaries)
and the creative QA reasons from the plan first, using raw detections only as
supporting evidence.

## Asset reuse

Repeated footage is classified per occurrence into intentional continuity
(same or adjacent scenes) and lazy reuse (non-adjacent regions) in
`report.reuse.repeatedAssets`, so a deliberate motif is never conflated with
an asset-reuse shortcut.

## Artifact delivery (VIDEO_READY means a real video)

The web/agent delivery layer only reports a finished video when ALL of these
hold: the production run status is VIDEO_READY (the QA gate PASSED), a VIDEO
artifact is registered, and `validateArtifactBytes` (ffprobe + full decode)
passes on the stored bytes: non-zero size, valid container, video stream,
audio stream when required, valid resolution, valid duration, valid codecs,
duration consistent with the plan, decodes cleanly. The artifact record stores
its sha256 and validation checks; the signed download URL
(`/v1/artifacts/{org}/{id}/download?expires&token`) serves the actual bytes
with `video/mp4`, and the downloaded bytes are re-validated and hash-compared
in the acceptance test (`packages/web-api/src/acceptance.spec.ts`). A
thumbnail, a manifest or a revision-required production is never reported as
the final video.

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
actual behavior, source, confidence, recommended action, and where
deterministically diagnosable: root cause, expected improvement and the
affected scene ids. Nothing is reported without evidence.

## The gate model (production validation fix)

The report is two-dimensional:

- TECHNICAL_VALIDITY answers "does the MP4 work": no critical issues, no
  excess HIGH issues in the technical category, and the TECHNICAL gate passes.
- VIEWER_QUALITY answers "is this actually a good video": every quality gate
  (CONTENT, NARRATION, VISUAL, AUDIO, CREATIVE, RETENTION, FINAL) passes.

Each gate has a configured minimum (qaConfigSchema `gate*Min`, defaults 5 for
the quality gates, 6 for TECHNICAL and FINAL) and carries its score, threshold,
pass/fail and the blocking issue ids. A zero score in a required category
(visual/audio/creative/retention) blocks approval unconditionally.

Decisions:

| technicalValidity | viewerQuality | decision | approval |
|---|---|---|---|
| FAIL | FAIL | REJECTED (critical issues) or REVISION_REQUIRED (defects) | REJECTED / REVISION_REQUIRED |
| PASS | FAIL | TECHNICALLY_VALID | REVISION_REQUIRED (held, never approved) |
| PASS | PASS | PASS | AUTO_APPROVED (or AWAITING_APPROVAL) |

A technically valid render with failing quality is TECHNICALLY_VALID and is
NEVER reported as ready. VIDEO_READY requires PASS + a validated artifact.

## Scores

Nine scores: technical, visual, narration alignment, audio, caption, creative,
pacing, retention potential and overall. Category scores start at 10 and lose
severity-weighted points per issue. A critical issue caps its category at 4,
so a category failure stays visible even when the aggregate is high.

## Revision

When revision is required the report names the affected regions (with scene
ids when known), the responsible upstream plans, and the reasons. Actionable
issues are high/critical issues plus non-low issues in the categories of the
failing gates, so an aggregate-only quality failure still names its targets.
The mapping is category-based and never touches factual source material:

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
