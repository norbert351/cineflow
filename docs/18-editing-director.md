# CINEFLOW Editing Director Platform

Phase 10 builds the first major post-production intelligence layer. The
Editing Director transforms the approved TimelinePlan into an approved
EditPlan: a renderer-agnostic edit decision list that becomes the only source
of truth for rendering decisions.

## Principles

The Editing Director is an intelligence layer. It decides HOW the approved
production should be edited. It does not research, rewrite the script, search
for media, choose assets, redesign scenes, render, or publish. Every edit
decision must improve at least one of narrative clarity, attention, emotion,
pacing, information delivery, visual interest, or continuity. Effects are
never applied just to look edited.

## Pipeline

```
TimelinePlan
  ↓
Edit Analysis (narrative progression, scene purpose, emotion, energy, density)
  ↓
Rhythm Engine      → rhythm map + adaptive pacing directives
Transition Director → transition map
Motion Director     → motion map
Audio Interaction Planner → audio interaction map
Attention Planner   → attention map + narration sync + repetition checks
  ↓
Decisions assembled from every engine (traceable, with reason and source)
  ↓
Edit Quality Review (13 metrics, severities, HIGH/CRITICAL block approval)
  ↓
Revision Loop (targeted to affected regions, bounded by maxRevisions)
  ↓
Approved EditPlan (validated against edit-planning-output.v1)
```

## Packages

| Package | Responsibility |
|---|---|
| `packages/editing` | the Editing Director. `buildEditPlan` runs the full pipeline and revision loop; `analyzeEdit` understands the production before deciding; `planAudioInteractions` produces ducking, cue, silence, and ambient interactions without doing final audio mixing |
| `packages/edit-decisions` | the shared decision model: factory, region math, type guards. Every decision carries id, region, type, reason, priority, confidence, expected effect, dependencies, and source for traceability |
| `packages/rhythm` | measures average shot duration, variance, cut frequency, scene density, narration density, information density, visual change frequency, and emotional intensity. Detects slow sections, over-edited sections, repetitive sections, long static sequences, rapid cuts, and abrupt pacing changes. Adaptive pacing never enforces a universal duration: tension cuts faster, explanation holds longer, reveals breathe |
| `packages/transition-direction` | prefers hard cuts as the default, dissolves at chapter boundaries, and avoids repetitive non-cut patterns by alternating variants |
| `packages/motion-direction` | grounds every scheduled effect in a reason, caps effects per scene, adds ken-burns to static image holds, and breaks identical animation patterns across consecutive scenes |
| `packages/attention` | identifies drop-off risk points (long static visuals, repeated footage, weak visual change, low information density, weak transitions, narration without visual support, mismatches, premature reveals, delayed visual responses) and predicts retention. Replacement recommendations come only from the approved VisualPlan |
| `packages/edit-review` | scores narration alignment, pacing, rhythm, visual diversity, continuity, emotional alignment, transition quality, motion quality, attention risk, effect discipline, audio interaction, blueprint compliance, and timeline integrity. HIGH and CRITICAL issues always block approval |
| `packages/edit-revision` | generates targeted revisions only for affected regions. Each revision records the issue, cause, affected region, new decision, reason, and expected improvement in the revision history |

## Decision model

Supported decision types: cut, trim, hold, extend, replace, reorder,
transition, speed-change, zoom, pan, crop, reframe, motion, overlay, graphic,
caption-emphasis, audio-ducking, sfx-cue, music-change, silence, freeze-frame,
punch-in, punch-out. Decisions are structured records, not prose: a
deterministic renderer executes them without asking an LLM what an edit means.

## EditPlan contents

Timeline ID, edit version, decisions, rhythm map, transition map, motion map,
attention map, audio interaction map, revision history, quality score,
confidence, approval status, and the EditReview. The plan validates against
the registered `edit-planning-output.v1` contract.

## The seam

The editing stage output contract is now `edit-planning-output.v1`, and the
render stage input contract is `edit-planning-output.v1` too: the renderer
consumes the EditPlan directly. The old `render-manifest.v1` contract remains
registered for the renderer phase.

## Deterministic execution

AI decides. The structured EditPlan records the decision. The renderer
executes it. Nothing in the Editing Director depends on FFmpeg, Remotion,
Premiere, DaVinci Resolve, CapCut, or any specific renderer, and the
integration test asserts no renderer fingerprint ever appears in a produced
EditPlan.
